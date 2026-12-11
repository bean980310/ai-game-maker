import { verifyReplay } from "@aigm/engine";
import { describe, expect, it } from "vitest";
import {
  createRpgRuntime,
  getRpgState,
  difficultyFit,
  enemyPower,
  enemyTierRank,
  normalizeDifficulty,
  normalizeDifficultyTargets,
  normalizeRpgEnemy,
  normalizeRpgSession,
  readRpgEnemyDefinition,
  readRpgEnemy,
  readRpgSession,
  selectRpgView,
  simulateEnemySet,
  simulateRpgBattles,
  suggestDifficulty,
  suggestStatAdjustment,
  snapshotRpgView,
  tierForWinRate,
  type RpgRuntime,
} from "../src";

function started(seed = 4): RpgRuntime {
  const runtime = createRpgRuntime({ seed });
  runtime.kernel.enqueue({ type: "rpg.start" });
  runtime.kernel.step();
  return runtime;
}

function dispatch(runtime: RpgRuntime, type: string, payload?: unknown) {
  runtime.kernel.enqueue({ type, payload });
  runtime.kernel.step();
}

describe("kit-rpg", () => {
  it("starts a battle with player, enemy and items", () => {
    const runtime = started();
    const view = selectRpgView(runtime.kernel.state);
    expect(view.status).toBe("battle");
    expect(view.turn).toBe(1);
    expect(view.player.level).toBe(1);
    expect(view.enemy.name).toBe("슬라임");
    expect(view.inventory).toHaveLength(2);
  });

  it("attacks and takes a counterattack", () => {
    const runtime = started();
    const before = getRpgState(runtime.kernel.state);
    const enemyHp = before.enemy.hp;
    const playerHp = before.player.hp;

    dispatch(runtime, "rpg.attack");

    const state = getRpgState(runtime.kernel.state);
    expect(state.enemy.hp).toBeLessThan(enemyHp);
    expect(state.player.hp).toBeLessThan(playerHp);
    expect(state.turn).toBe(2);
  });

  it("uses a skill and spends mp", () => {
    const runtime = started();
    const before = getRpgState(runtime.kernel.state);
    const enemyHp = before.enemy.hp;

    dispatch(runtime, "rpg.useSkill");

    const state = getRpgState(runtime.kernel.state);
    expect(state.player.mp).toBe(7);
    expect(state.enemy.hp).toBeLessThan(enemyHp);
  });

  it("heals with an item and consumes it", () => {
    const runtime = started();
    const state = getRpgState(runtime.kernel.state);
    state.player.hp = 10;

    dispatch(runtime, "rpg.useItem", { index: 0 });

    expect(state.player.hp).toBeGreaterThan(10);
    expect(state.inventory).toHaveLength(1);
  });

  it("grants xp, levels up and ends the battle on victory", () => {
    const runtime = started();
    const state = getRpgState(runtime.kernel.state);
    state.enemy.hp = 1;
    state.player.xp = 19;
    state.player.xpNext = 20;

    dispatch(runtime, "rpg.attack");

    expect(state.status).toBe("victory");
    expect(state.player.level).toBe(2);
    expect(state.player.xp).toBe(11);
    expect(state.player.xpNext).toBe(40);
    expect(state.player.maxHp).toBe(38);
    expect(state.player.attack).toBe(9);
  });

  it("ends in defeat when the player runs out of hp", () => {
    const runtime = started();
    const state = getRpgState(runtime.kernel.state);
    state.player.hp = 1;
    state.enemy.attack = 99;
    state.enemy.hp = 99;

    dispatch(runtime, "rpg.attack");

    expect(state.player.hp).toBe(0);
    expect(state.status).toBe("defeat");
  });

  it("is deterministic and replays", () => {
    const first = started(8);
    const second = started(8);
    dispatch(first, "rpg.attack");
    dispatch(second, "rpg.attack");
    expect(first.kernel.hash()).toBe(second.kernel.hash());

    const runtime = createRpgRuntime({ seed: 8 });
    const initial = runtime.kernel.snapshot();
    runtime.kernel.enqueue({ type: "rpg.start" });
    runtime.kernel.step();
    dispatch(runtime, "rpg.attack");
    dispatch(runtime, "rpg.useSkill");
    dispatch(runtime, "rpg.useItem", { index: 0 });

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

describe("rpg session snapshots", () => {
  it("normalizes hostile session data", () => {
    const session = normalizeRpgSession({
      status: "paused",
      turn: 99999,
      player: { level: 0, hp: 999, maxHp: 10, mp: -3, maxMp: 5, xp: -1 },
      enemy: { id: "", name: "", hp: 999, maxHp: 1 },
      inventory: [{ id: "potion", name: "물약", heal: 999 }, { id: "x" }, 7],
      log: ["한 줄", 3],
    });
    expect(session).not.toBeNull();
    expect(session?.status).toBe("battle");
    expect(session?.turn).toBe(9999);
    expect(session?.player.level).toBe(1);
    expect(session?.player.hp).toBe(10);
    expect(session?.player.mp).toBe(0);
    expect(session?.enemy.id).toBe("enemy");
    expect(session?.enemy.hp).toBe(1);
    expect(session?.inventory).toEqual([{ id: "potion", name: "물약", heal: 999 }]);
    expect(session?.log).toEqual(["한 줄"]);
  });

  it("round-trips a battle into a new runtime", () => {
    const runtime = started(21);
    dispatch(runtime, "rpg.attack");
    const view = selectRpgView(runtime.kernel.state);
    const snapshot = snapshotRpgView(view);

    const restored = createRpgRuntime({ seed: 77, session: snapshot });
    const state = getRpgState(restored.kernel.state);
    expect(state.status).toBe(view.status);
    expect(state.turn).toBe(view.turn);
    expect(state.player.hp).toBe(view.player.hp);
    expect(state.enemy.hp).toBe(view.enemy.hp);
    expect(state.log).toEqual(view.log);
  });

  it("reads sessions from entities", () => {
    const session = readRpgSession({
      id: "session-1",
      name: "저장",
      components: { "rpg.session": { turn: 3, player: { level: 2 } } },
    });
    expect(session?.turn).toBe(3);
    expect(session?.player.level).toBe(2);
    expect(readRpgSession({ id: "x", name: "x" })).toBeNull();
  });
});

describe("rpg battle simulation", () => {
  it("is deterministic and accounts for every battle", () => {
    const first = simulateRpgBattles({ games: 20, seed: 3 });
    const second = simulateRpgBattles({ games: 20, seed: 3 });
    expect(first).toEqual(second);
    expect(first.games).toBe(20);
    expect(first.wins + first.losses + first.timeouts).toBe(20);
    expect(first.averageTurns).toBeGreaterThan(0);
  });

  it("wins against a trivial enemy and loses to an overwhelming one", () => {
    const easy = simulateRpgBattles({
      games: 5,
      seed: 1,
      enemy: { hp: 1, maxHp: 1, attack: 0, defense: 0, xp: 1 },
    });
    expect(easy.wins).toBe(5);

    const hard = simulateRpgBattles({
      games: 5,
      seed: 1,
      enemy: { hp: 9999, maxHp: 9999, attack: 999, defense: 999, xp: 1 },
    });
    expect(hard.losses).toBe(5);
  });
});

describe("rpg enemy definitions", () => {
  it("normalizes hostile enemy data", () => {
    const enemy = normalizeRpgEnemy(
      { name: "  골렘  ", hp: 999, maxHp: 0, attack: -5, defense: 999, xp: -1 },
      "enemy-1",
    );
    expect(enemy.maxHp).toBe(1);
    expect(enemy.hp).toBe(1);
    expect(enemy.attack).toBe(0);
    expect(enemy.defense).toBe(999);
    expect(enemy.xp).toBe(0);
    expect(enemy.name).toBe("골렘");
  });

  it("reads enemy entities", () => {
    const enemy = readRpgEnemy({
      id: "enemy-1",
      name: "고블린",
      components: { "rpg.enemy": { maxHp: 30, hp: 12, attack: 7 } },
    });
    expect(enemy?.name).toBe("고블린");
    expect(enemy?.hp).toBe(12);
    expect(readRpgEnemy({ id: "x", name: "x" })).toBeNull();
  });
});

describe("rpg enemy definitions", () => {
  it("normalizes difficulty values", () => {
    expect(normalizeDifficulty("boss")).toBe("boss");
    expect(normalizeDifficulty("nope")).toBe("normal");
  });

  it("reads tier and group", () => {
    const enemy = readRpgEnemyDefinition({
      id: "enemy-2",
      name: "동굴 거미",
      components: {
        "rpg.enemy": {
          maxHp: 16,
          hp: 16,
          attack: 4,
          defense: 0,
          xp: 8,
          tier: "hard",
          group: "동굴",
        },
      },
    });
    expect(enemy?.tier).toBe("hard");
    expect(enemy?.group).toBe("동굴");
    expect(enemy?.name).toBe("동굴 거미");
  });
});

describe("enemy set simulation", () => {
  it("summarizes each enemy independently", () => {
    const reports = simulateEnemySet(
      [
        {
          id: "easy",
          name: "슬라임",
          hp: 1,
          maxHp: 1,
          attack: 0,
          defense: 0,
          xp: 1,
          group: "숲",
          tier: "easy",
        },
        {
          id: "hard",
          name: "용",
          hp: 9999,
          maxHp: 9999,
          attack: 999,
          defense: 999,
          xp: 999,
          group: "동굴",
          tier: "boss",
        },
      ],
      { games: 4, seed: 5 },
    );
    expect(reports).toHaveLength(2);
    expect(reports[0]?.result.wins).toBe(4);
    expect(reports[0]?.enemy.group).toBe("숲");
    expect(reports[1]?.result.losses).toBe(4);
    expect(reports[1]?.enemy.tier).toBe("boss");
  });
});

describe("enemy difficulty curve helpers", () => {
  it("orders tiers", () => {
    expect(enemyTierRank("easy")).toBeLessThan(enemyTierRank("boss"));
    expect(enemyTierRank("unknown")).toBe(1);
  });

  it("scores stronger enemies higher", () => {
    const easy = enemyPower({
      id: "a",
      name: "약함",
      hp: 5,
      maxHp: 5,
      attack: 1,
      defense: 0,
      xp: 1,
    });
    const boss = enemyPower({
      id: "b",
      name: "강함",
      hp: 200,
      maxHp: 200,
      attack: 30,
      defense: 20,
      xp: 100,
    });
    expect(boss).toBeGreaterThan(easy);
  });
});

describe("difficulty suggestion", () => {
  it("suggests easy for a trivial enemy and boss for an overwhelming one", () => {
    const easy = suggestDifficulty(
      {
        id: "easy",
        name: "슬라임",
        hp: 1,
        maxHp: 1,
        attack: 0,
        defense: 0,
        xp: 1,
      },
      { games: 10, seed: 1 },
    );
    expect(easy.tier).toBe("easy");
    expect(easy.winRate).toBe(100);
    expect(easy.wins).toBe(10);
    expect(easy.reason).toContain("easy");

    const boss = suggestDifficulty(
      {
        id: "boss",
        name: "용",
        hp: 9999,
        maxHp: 9999,
        attack: 999,
        defense: 999,
        xp: 999,
      },
      { games: 10, seed: 1 },
    );
    expect(boss.tier).toBe("boss");
    expect(boss.winRate).toBe(0);
    expect(boss.losses).toBe(10);
  });
});

describe("stat adjustment suggestions", () => {
  it("scales stats toward the desired tier", () => {
    const enemy = {
      id: "e",
      name: "적",
      hp: 20,
      maxHp: 20,
      attack: 5,
      defense: 1,
      xp: 10,
    };
    const up = suggestStatAdjustment(enemy, "easy", "boss");
    expect(up.maxHp).toBeGreaterThan(20);
    expect(up.attack).toBeGreaterThan(5);
    const down = suggestStatAdjustment(enemy, "boss", "easy");
    expect(down.maxHp).toBeLessThan(20);
    expect(down.hp).toBe(down.maxHp);
  });
});

describe("difficulty fit", () => {
  it("compares win rates with tier bands", () => {
    expect(difficultyFit("easy", 90).status).toBe("ok");
    expect(difficultyFit("easy", 60).status).toBe("too-hard");
    expect(difficultyFit("boss", 40).status).toBe("too-easy");
    expect(difficultyFit("normal", 60)).toMatchObject({
      min: 50,
      max: 80,
      status: "ok",
    });
  });

  it("honors custom target bands and clamps invalid ranges", () => {
    const targets = normalizeDifficultyTargets({
      easy: { min: 90, max: 100 },
      normal: { min: 60, max: 90 },
      hard: { min: 30, max: 60 },
      boss: { min: 0, max: 30 },
    });
    expect(difficultyFit("normal", 70, targets).status).toBe("ok");
    expect(difficultyFit("normal", 95, targets).status).toBe("too-easy");
    expect(difficultyFit("normal", 40, targets).status).toBe("too-hard");
    expect(tierForWinRate(95, targets)).toBe("easy");
    expect(tierForWinRate(70, targets)).toBe("normal");

    const clamped = normalizeDifficultyTargets({
      easy: { min: 120, max: -5 },
    });
    expect(clamped.easy).toEqual({ min: 0, max: 100 });
    expect(clamped.normal).toEqual({ min: 50, max: 80 });
  });
});
