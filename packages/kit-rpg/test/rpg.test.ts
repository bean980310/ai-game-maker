import { verifyReplay } from "@aigm/engine";
import { describe, expect, it } from "vitest";
import {
  createRpgRuntime,
  getRpgState,
  selectRpgView,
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
