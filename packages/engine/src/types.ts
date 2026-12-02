import type { Rng, RngState } from "./rng";

export interface Entity {
  id: string;
  kind: string;
  name: string;
  tags: string[];
  components: Record<string, unknown>;
}

export type WorldStatus = "running" | "ended";

/** The complete, serializable simulation state. */
export interface WorldState {
  tick: number;
  entities: Record<string, Entity>;
  resources: Record<string, unknown>;
  rng: RngState;
  status: WorldStatus;
}

export interface GameCommand {
  type: string;
  payload?: unknown;
}

export interface GameEvent {
  type: string;
  payload?: unknown;
}

export type CommandSource = "external" | "system";
export type EventOrigin = "command" | "system";

export interface CommandRecord {
  seq: number;
  tick: number;
  source: CommandSource;
  command: GameCommand;
}

export interface EventRecord {
  seq: number;
  tick: number;
  origin: EventOrigin;
  event: GameEvent;
}

export interface QueuedCommand {
  command: GameCommand;
  source: CommandSource;
}

/**
 * `formatVersion` guards the snapshot shape itself (separate from the project
 * schema version). Bump it only for breaking kernel snapshot changes.
 */
export interface KernelSnapshot {
  formatVersion: 1;
  world: WorldState;
  queue: QueuedCommand[];
  commands: CommandRecord[];
  events: EventRecord[];
  seq: number;
}

export interface CommandContext {
  readonly world: WorldState;
  readonly rng: Rng;
  /** Emit an event attributed to the command that is currently applying. */
  emit(type: string, payload?: unknown): void;
}

export type Reducer = (payload: unknown, ctx: CommandContext) => void;

export interface SystemContext {
  readonly world: WorldState;
  readonly rng: Rng;
  readonly tick: number;
  /** Queued as a system-sourced command; applied after all systems run. */
  enqueue(command: GameCommand): void;
  /** Emit an event attributed to the system pass. */
  emit(type: string, payload?: unknown): void;
}

/**
 * Systems are pure with respect to intent: they read the world and emit
 * commands/events. They run once per tick, in registration order.
 */
export type System = (events: readonly GameEvent[], ctx: SystemContext) => void;

export interface StepResult {
  tick: number;
  commands: CommandRecord[];
  events: EventRecord[];
}
