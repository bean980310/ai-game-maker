import { describe, expect, it } from "vitest";
import {
  Kernel,
  Rng,
  UnknownCommandError,
  fnv1a64,
  hashState,
  replay,
  stableStringify,
  verifyReplay,
  type CommandContext,
  type Reducer,
  type System,
} from "../src";

function setup() {
  const reducers: Record<string, Reducer> = {
    "counter.add": (payload, ctx: CommandContext) => {
      const amount = (payload as { amount: number }).amount;
      const count = ((ctx.world.resources["count"] as number | undefined) ?? 0) + amount;
      ctx.world.resources["count"] = count;
      ctx.world.resources["roll"] = ctx.rng.int(0, 1_000_000);
      ctx.emit("counter.changed", { count });
    },
    "game.end": (_payload, ctx) => {
      ctx.world.status = "ended";
    },
  };
  const systems: System[] = [
    (events, ctx) => {
      if (ctx.tick % 2 === 0) {
        ctx.enqueue({ type: "counter.add", payload: { amount: 1 } });
      }
      if (ctx.tick === 3) {
        ctx.emit("checkpoint", { events: events.length });
      }
    },
  ];
  return { reducers, systems };
}

describe("Rng", () => {
  it("produces a stable mulberry32 sequence", () => {
    const rng = Rng.fromSeed(42);
    const values = Array.from({ length: 5 }, () => rng.nextUint32());
    expect(values).toEqual([2581720956, 1925393290, 3661312704, 2876485805, 750819978]);
  });

  it("resumes from a serialized state", () => {
    const rng = Rng.fromSeed(7);
    rng.nextUint32();
    rng.nextUint32();
    const resumed = Rng.fromState(rng.snapshot());
    expect(resumed.nextUint32()).toBe(rng.nextUint32());
  });

  it("keeps int ranges in bounds", () => {
    const rng = Rng.fromSeed(1);
    for (let index = 0; index < 500; index += 1) {
      const value = rng.int(-5, 5);
      expect(value).toBeGreaterThanOrEqual(-5);
      expect(value).toBeLessThan(5);
    }
  });
});

describe("hash", () => {
  it("is insensitive to object key order", () => {
    const a = { alpha: 1, beta: { gamma: 2, delta: [3, 4] } };
    const b = { beta: { delta: [3, 4], gamma: 2 }, alpha: 1 };
    expect(stableStringify(a)).toBe(stableStringify(b));
    expect(hashState(a)).toBe(hashState(b));
  });

  it("produces 16 hex chars", () => {
    expect(fnv1a64("ai-game-maker")).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("Kernel", () => {
  it("is deterministic for the same seed and inputs", () => {
    const first = Kernel.create({ seed: 7, ...setup() });
    const second = Kernel.create({ seed: 7, ...setup() });

    for (const kernel of [first, second]) {
      kernel.enqueue({ type: "counter.add", payload: { amount: 5 } });
      kernel.run(6);
    }

    expect(first.hash()).toBe(second.hash());
    expect(first.commandLog.length).toBe(second.commandLog.length);
    expect(first.eventLog.length).toBe(second.eventLog.length);
    expect(first.state.resources["count"]).toBe(second.state.resources["count"]);
  });

  it("logs system-sourced commands and replays them from systems", () => {
    const kernel = Kernel.create({ seed: 11, ...setup() });
    const initial = kernel.snapshot();
    kernel.run(5);

    const systemCommands = kernel.commandLog.filter((record) => record.source === "system");
    expect(systemCommands.length).toBeGreaterThan(0);

    const replayed = replay(
      { snapshot: initial, commands: kernel.commandLog, endTick: kernel.tick },
      setup(),
    );
    expect(replayed.hash()).toBe(kernel.hash());
  });

  it("replays from a mid-run snapshot", () => {
    const kernel = Kernel.create({ seed: 13, ...setup() });
    kernel.run(3);
    const mid = kernel.snapshot();
    kernel.run(3);

    const replayed = replay(
      { snapshot: mid, commands: kernel.commandLog, endTick: kernel.tick },
      setup(),
    );
    expect(replayed.tick).toBe(6);
    expect(replayed.hash()).toBe(kernel.hash());
  });

  it("resumes exactly from a snapshot", () => {
    const uninterrupted = Kernel.create({ seed: 3, ...setup() });
    uninterrupted.run(6);

    const resumed = Kernel.create({ seed: 3, ...setup() });
    resumed.run(3);
    const snapshot = resumed.snapshot();
    const restored = Kernel.fromSnapshot(snapshot, setup());
    restored.run(3);

    expect(restored.hash()).toBe(uninterrupted.hash());
    expect(restored.tick).toBe(6);
  });

  it("verifies replay and detects tampering", () => {
    const kernel = Kernel.create({ seed: 21, ...setup() });
    const initial = kernel.snapshot();
    kernel.enqueue({ type: "counter.add", payload: { amount: 4 } });
    kernel.run(6);

    expect(
      verifyReplay(
        { snapshot: initial, commands: kernel.commandLog, endTick: kernel.tick },
        kernel.hash(),
        setup(),
      ),
    ).toEqual({
      ok: true,
      actual: kernel.hash(),
    });

    const tampered = kernel.commandLog.map((record) =>
      record.source === "external" && record.command.type === "counter.add"
        ? { ...record, command: { ...record.command, payload: { amount: 99 } } }
        : record,
    );
    expect(
      verifyReplay(
        { snapshot: initial, commands: tampered, endTick: kernel.tick },
        kernel.hash(),
        setup(),
      ).ok,
    ).toBe(false);
  });

  it("stops advancing after the world ends", () => {
    const kernel = Kernel.create({ seed: 2, ...setup() });
    kernel.enqueue({ type: "game.end" });
    kernel.step();
    expect(kernel.tick).toBe(1);
    expect(kernel.state.status).toBe("ended");
    kernel.step();
    expect(kernel.tick).toBe(1);
  });

  it("rejects unknown commands", () => {
    const kernel = Kernel.create({ seed: 2, ...setup() });
    expect(() => kernel.enqueue({ type: "nope" })).toThrow(UnknownCommandError);
  });

  it("enforces the per-tick command budget", () => {
    const reducers: Record<string, Reducer> = { "loop.tick": () => {} };
    const runaway: System = (_events, ctx) => {
      for (let index = 0; index < 5; index += 1) {
        ctx.enqueue({ type: "loop.tick" });
      }
    };
    const kernel = Kernel.create({
      seed: 1,
      reducers,
      systems: [runaway],
      maxCommandsPerTick: 3,
    });
    expect(() => kernel.step()).toThrow(/command budget exceeded/);
  });
});
