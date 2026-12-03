import { verifyReplay } from "@aigm/engine";
import { describe, expect, it } from "vitest";
import {
  createTrpgRuntime,
  getTrpgState,
  normalizeTrpgSession,
  readTrpgNpc,
  readTrpgScene,
  readTrpgSession,
  snapshotTrpgView,
  resolveRoll,
  selectTrpgView,
  type TrpgRuntime,
} from "../src";

function started(seed = 5): TrpgRuntime {
  const runtime = createTrpgRuntime({ seed });
  runtime.kernel.enqueue({ type: "trpg.start", payload: { name: "테스터" } });
  runtime.kernel.step();
  return runtime;
}

function dispatch(runtime: TrpgRuntime, type: string, payload?: unknown) {
  runtime.kernel.enqueue({ type, payload });
  runtime.kernel.step();
}

describe("kit-trpg", () => {
  it("starts a session with a default sheet", () => {
    const runtime = started();
    const view = selectTrpgView(runtime.kernel.state);
    expect(view.status).toBe("playing");
    expect(view.character.name).toBe("테스터");
    expect(view.character.hp).toBe(12);
    expect(view.character.inventory).toContain("횃불");
    expect(view.scene).toBe("프롤로그");
  });

  it("resolves critical rolls", () => {
    expect(resolveRoll("body", "test", 20, 0, 30).success).toBe(true);
    expect(resolveRoll("body", "test", 20, 0, 30).critical).toBe("success");
    expect(resolveRoll("body", "test", 1, 10, 1).success).toBe(false);
    expect(resolveRoll("body", "test", 1, 10, 1).critical).toBe("failure");
    expect(resolveRoll("mind", "test", 10, 3, 12).success).toBe(true);
    expect(resolveRoll("mind", "test", 10, 3, 14).success).toBe(false);
  });

  it("applies attribute modifiers and records history", () => {
    const runtime = started();
    dispatch(runtime, "trpg.rollCheck", {
      attribute: "mind",
      dc: 1,
      label: "지식 판정",
    });
    dispatch(runtime, "trpg.rollCheck", {
      attribute: "body",
      dc: 99,
      label: "힘 판정",
    });

    const state = getTrpgState(runtime.kernel.state);
    expect(state.history).toHaveLength(2);
    expect(state.lastRoll?.success).toBe(false);
    expect(state.lastRoll?.modifier).toBe(state.character.body);
    expect(state.log.some((line) => line.includes("지식 판정"))).toBe(true);
  });

  it("clamps hp and manages inventory", () => {
    const runtime = started();
    dispatch(runtime, "trpg.adjustHp", { amount: -99 });
    expect(getTrpgState(runtime.kernel.state).character.hp).toBe(0);
    dispatch(runtime, "trpg.adjustHp", { amount: 99 });
    expect(getTrpgState(runtime.kernel.state).character.hp).toBe(12);

    dispatch(runtime, "trpg.addItem", { item: "은반지" });
    expect(getTrpgState(runtime.kernel.state).character.inventory).toContain("은반지");
    dispatch(runtime, "trpg.removeItem", { item: "은반지" });
    expect(getTrpgState(runtime.kernel.state).character.inventory).not.toContain("은반지");
  });

  it("updates scene and xp", () => {
    const runtime = started();
    dispatch(runtime, "trpg.setScene", { scene: "고대 유적" });
    dispatch(runtime, "trpg.awardXp", { amount: 15 });
    const state = getTrpgState(runtime.kernel.state);
    expect(state.scene).toBe("고대 유적");
    expect(state.character.xp).toBe(15);
  });

  it("is deterministic and replays", () => {
    const first = started(11);
    const second = started(11);
    dispatch(first, "trpg.rollCheck", { attribute: "mind", dc: 12 });
    dispatch(second, "trpg.rollCheck", { attribute: "mind", dc: 12 });
    expect(first.kernel.hash()).toBe(second.kernel.hash());

    const runtime = createTrpgRuntime({ seed: 11 });
    const initial = runtime.kernel.snapshot();
    runtime.kernel.enqueue({ type: "trpg.start", payload: { name: "테스터" } });
    runtime.kernel.step();
    dispatch(runtime, "trpg.rollCheck", { attribute: "charm", dc: 10 });
    dispatch(runtime, "trpg.adjustHp", { amount: -2 });

    const verification = verifyReplay(
      {
        snapshot: initial,
        commands: runtime.kernel.commandLog,
        endTick: runtime.kernel.tick,
      },
      runtime.kernel.hash(),
      { reducers: runtime.reducers },
    );
    expect(verification.ok).toBe(true);
  });
});

describe("trpg campaign helpers", () => {
  it("reads scenes with clamped text", () => {
    const scene = readTrpgScene({
      id: "scene-1",
      name: "  폐허  ",
      components: { "trpg.scene": { summary: "  무너진 탑  " } },
    });
    expect(scene).toEqual({
      id: "scene-1",
      name: "폐허",
      summary: "무너진 탑",
    });
  });

  it("reads npcs and falls back safely", () => {
    const npc = readTrpgNpc({
      id: "npc-1",
      name: "",
      components: { "trpg.npc": { role: "상인", notes: "비밀을 판다" } },
    });
    expect(npc.name).toBe("npc-1");
    expect(npc.role).toBe("상인");
    expect(npc.notes).toBe("비밀을 판다");

    const empty = readTrpgNpc({ id: "npc-2", name: "경비" });
    expect(empty.role).toBe("");
    expect(empty.notes).toBe("");
  });
});

describe("trpg session snapshots", () => {
  it("normalizes hostile session data", () => {
    const session = normalizeTrpgSession({
      status: "paused",
      scene: "  동굴  ",
      character: {
        name: "  린  ",
        body: 99,
        mind: -2,
        charm: 4,
        hp: 999,
        maxHp: 10,
        inventory: ["횃불", 3, "  밧줄  "],
        xp: -5,
      },
      lastRoll: { attribute: "luck", label: "x" },
      history: [{ attribute: "mind", die: 20, success: true }],
      log: ["한 줄", 42],
    });
    expect(session).not.toBeNull();
    expect(session?.status).toBe("playing");
    expect(session?.scene).toBe("동굴");
    expect(session?.character.body).toBe(10);
    expect(session?.character.mind).toBe(0);
    expect(session?.character.hp).toBe(10);
    expect(session?.character.inventory).toEqual(["횃불", "밧줄"]);
    expect(session?.lastRoll).toBeNull();
    expect(session?.history).toHaveLength(1);
    expect(session?.log).toEqual(["한 줄"]);
  });

  it("round-trips a started session into a new runtime", () => {
    const runtime = started(11);
    dispatch(runtime, "trpg.setScene", { scene: "폐허" });
    dispatch(runtime, "trpg.rollCheck", { attribute: "mind", dc: 5, label: "관찰" });
    const view = selectTrpgView(runtime.kernel.state);
    const snapshot = snapshotTrpgView(view);

    const restored = createTrpgRuntime({ seed: 99, session: snapshot });
    const state = getTrpgState(restored.kernel.state);
    expect(state.status).toBe("playing");
    expect(state.scene).toBe("폐허");
    expect(state.character.name).toBe(view.character.name);
    expect(state.history).toHaveLength(1);
    expect(state.log).toEqual(view.log);
  });

  it("reads sessions from entities", () => {
    const session = readTrpgSession({
      id: "session-1",
      name: "저장",
      components: {
        "trpg.session": { scene: "숲", character: { name: "린" } },
      },
    });
    expect(session?.scene).toBe("숲");
    expect(session?.character.name).toBe("린");
    expect(readTrpgSession({ id: "x", name: "x" })).toBeNull();
  });
});
