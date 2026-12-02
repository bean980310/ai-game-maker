import { hashState } from "./hash";
import { Rng } from "./rng";
import type {
  CommandRecord,
  Entity,
  EventRecord,
  GameCommand,
  GameEvent,
  KernelSnapshot,
  QueuedCommand,
  Reducer,
  StepResult,
  System,
  WorldState,
} from "./types";

export class UnknownCommandError extends Error {
  constructor(readonly commandType: string) {
    super(`no reducer registered for command "${commandType}"`);
    this.name = "UnknownCommandError";
  }
}

export interface KernelOptions {
  /** Deterministic seed. Defaults to 1; always pass it explicitly in games. */
  seed?: number;
  entities?: Entity[];
  resources?: Record<string, unknown>;
  reducers?: Record<string, Reducer>;
  systems?: System[];
  /** Safety valve against runaway system loops. */
  maxCommandsPerTick?: number;
}

const DEFAULT_SEED = 1;
const DEFAULT_COMMAND_BUDGET = 1000;

/**
 * Deterministic, headless game kernel.
 *
 * One `step()` advances the clock by one tick:
 *   1. apply commands that were queued before the step (source: external)
 *   2. run systems once, in registration order
 *   3. apply commands the systems queued (source: system)
 *
 * Reducers mutate the world directly; systems emit intent as commands. The
 * same external command log replayed onto the same initial snapshot must
 * produce the same world hash.
 */
export class Kernel {
  private readonly reducers: Map<string, Reducer>;
  private readonly systems: System[];
  private readonly maxCommandsPerTick: number;
  private queue: QueuedCommand[] = [];
  private commands: CommandRecord[] = [];
  private events: EventRecord[] = [];
  private seq = 0;

  private constructor(
    private readonly world: WorldState,
    options: KernelOptions,
  ) {
    this.reducers = new Map(Object.entries(options.reducers ?? {}));
    this.systems = [...(options.systems ?? [])];
    this.maxCommandsPerTick = options.maxCommandsPerTick ?? DEFAULT_COMMAND_BUDGET;
  }

  static create(options: KernelOptions = {}): Kernel {
    const seed = (options.seed ?? DEFAULT_SEED) >>> 0;
    const entities: Record<string, Entity> = {};
    for (const entity of options.entities ?? []) {
      entities[entity.id] = structuredClone(entity);
    }
    const world: WorldState = {
      tick: 0,
      entities,
      resources: structuredClone(options.resources ?? {}),
      rng: { seed, state: seed },
      status: "running",
    };
    return new Kernel(world, options);
  }

  static fromSnapshot(snapshot: KernelSnapshot, options: KernelOptions = {}): Kernel {
    if (snapshot.formatVersion !== 1) {
      throw new Error(`unsupported kernel snapshot format v${snapshot.formatVersion}`);
    }
    const copy = structuredClone(snapshot);
    const kernel = new Kernel(copy.world, options);
    kernel.queue = copy.queue;
    kernel.commands = copy.commands;
    kernel.events = copy.events;
    kernel.seq = copy.seq;
    return kernel;
  }

  get state(): Readonly<WorldState> {
    return this.world;
  }

  get tick(): number {
    return this.world.tick;
  }

  get commandLog(): readonly CommandRecord[] {
    return this.commands;
  }

  get eventLog(): readonly EventRecord[] {
    return this.events;
  }

  /** Queue a command that will apply at the start of the next step. */
  enqueue(command: GameCommand): void {
    this.assertReducer(command.type);
    this.queue.push({ command: structuredClone(command), source: "external" });
  }

  step(): StepResult {
    if (this.world.status === "ended") {
      return { tick: this.world.tick, commands: [], events: [] };
    }

    this.world.tick += 1;
    const tick = this.world.tick;
    const commandRecords: CommandRecord[] = [];
    const eventRecords: EventRecord[] = [];
    const rng = new Rng(this.world.rng);
    let applied = 0;

    const emit = (event: GameEvent, origin: EventRecord["origin"]): void => {
      const record: EventRecord = {
        seq: ++this.seq,
        tick,
        origin,
        event,
      };
      this.events.push(record);
      eventRecords.push(record);
    };

    const applyQueue = (): void => {
      while (this.queue.length > 0) {
        applied += 1;
        if (applied > this.maxCommandsPerTick) {
          throw new Error(
            `command budget exceeded at tick ${tick} (${this.maxCommandsPerTick} commands)`,
          );
        }
        const entry = this.queue.shift();
        if (!entry) break;
        const reducer = this.reducers.get(entry.command.type);
        if (!reducer) {
          throw new UnknownCommandError(entry.command.type);
        }
        const record: CommandRecord = {
          seq: ++this.seq,
          tick,
          source: entry.source,
          command: entry.command,
        };
        this.commands.push(record);
        commandRecords.push(record);
        reducer(entry.command.payload, {
          world: this.world,
          rng,
          emit: (type, payload) => emit({ type, payload }, "command"),
        });
      }
    };

    applyQueue();

    for (const system of this.systems) {
      const visibleEvents = eventRecords.map((record) => record.event);
      system(visibleEvents, {
        world: this.world,
        rng,
        tick,
        enqueue: (command) => {
          this.assertReducer(command.type);
          this.queue.push({ command: structuredClone(command), source: "system" });
        },
        emit: (type, payload) => emit({ type, payload }, "system"),
      });
    }

    applyQueue();

    return { tick, commands: commandRecords, events: eventRecords };
  }

  /** Advances `count` ticks. */
  run(count: number): void {
    for (let index = 0; index < count; index += 1) {
      this.step();
    }
  }

  snapshot(): KernelSnapshot {
    return structuredClone({
      formatVersion: 1 as const,
      world: this.world,
      queue: this.queue,
      commands: this.commands,
      events: this.events,
      seq: this.seq,
    });
  }

  /** Stable hash of the world state only (logs are excluded). */
  hash(): string {
    return hashState(this.world);
  }

  private assertReducer(commandType: string): void {
    if (!this.reducers.has(commandType)) {
      throw new UnknownCommandError(commandType);
    }
  }
}

export interface ReplayInput {
  /** Snapshot taken before the first replayed tick. */
  snapshot: KernelSnapshot;
  /** Full command log recorded for the run (external + system entries). */
  commands: readonly CommandRecord[];
  /** Absolute tick the original run finished on. */
  endTick: number;
}

export interface ReplayVerification {
  ok: boolean;
  actual: string;
}

/**
 * Re-applies external commands from `input.commands` onto `input.snapshot` and
 * advances to `input.endTick`. System-sourced commands are re-derived by the
 * systems, never replayed from the log.
 */
export function replay(input: ReplayInput, options: KernelOptions = {}): Kernel {
  const kernel = Kernel.fromSnapshot(input.snapshot, options);
  const startTick = kernel.tick;
  if (input.endTick < startTick) {
    throw new Error(
      `replay endTick ${input.endTick} is before snapshot tick ${startTick}`,
    );
  }

  const external = input.commands
    .filter((record) => record.source === "external" && record.tick > startTick)
    .sort((a, b) => a.seq - b.seq);

  for (const record of external) {
    if (record.tick > input.endTick) {
      throw new Error(
        `external command at tick ${record.tick} is after replay endTick ${input.endTick}`,
      );
    }
  }

  let index = 0;
  for (let tick = startTick + 1; tick <= input.endTick; tick += 1) {
    while (index < external.length && external[index]?.tick === tick) {
      const record = external[index];
      if (!record) break;
      kernel.enqueue(record.command);
      index += 1;
    }
    kernel.step();
  }
  return kernel;
}

export function verifyReplay(
  input: ReplayInput,
  expectedHash: string,
  options: KernelOptions = {},
): ReplayVerification {
  const actual = replay(input, options).hash();
  return { ok: actual === expectedHash, actual };
}
