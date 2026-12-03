import { Kernel, type Reducer, type WorldState } from "@aigm/engine";
import {
  RPG_RESOURCE,
  type RpgEnemy,
  type RpgItem,
  type RpgPlayer,
  type RpgSessionSnapshot,
  type RpgState,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getRpgState(world: WorldState): RpgState {
  const value = world.resources[RPG_RESOURCE];
  if (!isRecord(value) || typeof value["status"] !== "string") {
    throw new Error(`world is missing the "${RPG_RESOURCE}" resource`);
  }
  return value as unknown as RpgState;
}

export function createPlayer(): RpgPlayer {
  return {
    level: 1,
    xp: 0,
    xpNext: 20,
    hp: 30,
    maxHp: 30,
    mp: 10,
    maxMp: 10,
    attack: 7,
    defense: 2,
  };
}

export function createEnemy(): RpgEnemy {
  return {
    id: "slime",
    name: "슬라임",
    hp: 24,
    maxHp: 24,
    attack: 5,
    defense: 1,
    xp: 12,
  };
}

export function createInventory(): RpgItem[] {
  return [
    { id: "potion-1", name: "회복 물약", heal: 8 },
    { id: "potion-2", name: "회복 물약", heal: 8 },
  ];
}

export function createRpgState(): RpgState {
  return {
    status: "idle",
    turn: 0,
    player: createPlayer(),
    enemy: createEnemy(),
    inventory: createInventory(),
    log: [],
  };
}

export function createRpgResources(session?: RpgSessionSnapshot): Record<string, unknown> {
  if (session) {
    return { [RPG_RESOURCE]: structuredClone(session) };
  }
  return { [RPG_RESOURCE]: createRpgState() };
}

function appendLog(state: RpgState, line: string): void {
  state.log.push(line);
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

function enemyTurn(state: RpgState, rng: { int: (min: number, max: number) => number }): void {
  if (state.enemy.hp <= 0 || state.player.hp <= 0) return;
  const damage = Math.max(1, state.enemy.attack - state.player.defense + rng.int(0, 3));
  state.player.hp = Math.max(0, state.player.hp - damage);
  appendLog(state, `${state.enemy.name}의 반격: ${damage} 피해 (HP ${state.player.hp})`);
  if (state.player.hp <= 0) {
    state.status = "defeat";
    appendLog(state, "패배…");
  }
}

function checkVictory(state: RpgState): void {
  if (state.enemy.hp > 0) return;
  state.status = "victory";
  state.player.xp += state.enemy.xp;
  appendLog(state, `${state.enemy.name} 처치! XP +${state.enemy.xp}`);

  while (state.player.xp >= state.player.xpNext) {
    state.player.xp -= state.player.xpNext;
    state.player.level += 1;
    state.player.xpNext = state.player.level * 20;
    state.player.maxHp += 8;
    state.player.hp = state.player.maxHp;
    state.player.maxMp += 4;
    state.player.mp = state.player.maxMp;
    state.player.attack += 2;
    state.player.defense += 1;
    appendLog(state, `레벨 업! Lv.${state.player.level}`);
  }
}

function playerAttack(
  state: RpgState,
  rng: { int: (min: number, max: number) => number },
  multiplier: number,
  label: string,
): void {
  const damage = Math.max(
    1,
    state.player.attack * multiplier - state.enemy.defense + rng.int(0, 4),
  );
  state.enemy.hp = Math.max(0, state.enemy.hp - damage);
  appendLog(state, `${label}: ${damage} 피해 (적 HP ${state.enemy.hp})`);
  state.turn += 1;
  checkVictory(state);
  if (state.status === "battle") enemyTurn(state, rng);
}

export function createRpgReducers(): Record<string, Reducer> {
  return {
    "rpg.start": (_payload, ctx) => {
      const state = getRpgState(ctx.world);
      Object.assign(state, createRpgState());
      state.status = "battle";
      state.turn = 1;
      state.log = [`${state.enemy.name}와의 전투 시작`];
      ctx.emit("rpg.started", { enemy: state.enemy.id });
    },

    "rpg.restart": (_payload, ctx) => {
      const state = getRpgState(ctx.world);
      Object.assign(state, createRpgState());
      state.status = "battle";
      state.turn = 1;
      state.log = [`${state.enemy.name}와의 전투 시작`];
      ctx.emit("rpg.started", { enemy: state.enemy.id });
    },

    "rpg.attack": (_payload, ctx) => {
      const state = getRpgState(ctx.world);
      if (state.status !== "battle") return;
      playerAttack(state, ctx.rng, 1, "공격");
      ctx.emit("rpg.acted", { action: "attack", status: state.status });
    },

    "rpg.useSkill": (_payload, ctx) => {
      const state = getRpgState(ctx.world);
      if (state.status !== "battle") return;
      if (state.player.mp < 3) {
        appendLog(state, "MP가 부족합니다.");
        ctx.emit("rpg.invalid", { reason: "mp" });
        return;
      }
      state.player.mp -= 3;
      playerAttack(state, ctx.rng, 2, "강타");
      ctx.emit("rpg.acted", { action: "skill", status: state.status });
    },

    "rpg.useItem": (payload, ctx) => {
      const state = getRpgState(ctx.world);
      if (state.status !== "battle") return;
      const index = (payload as { index?: number } | undefined)?.index;
      if (typeof index !== "number") return;
      const item = state.inventory[index];
      if (!item) return;
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + item.heal);
      state.inventory.splice(index, 1);
      appendLog(state, `${item.name} 사용: HP +${item.heal} (HP ${state.player.hp})`);
      state.turn += 1;
      enemyTurn(state, ctx.rng);
      ctx.emit("rpg.acted", { action: "item", status: state.status });
    },
  };
}

export interface RpgRuntime {
  kernel: Kernel;
  reducers: Record<string, Reducer>;
}

export function createRpgRuntime(
  options: { seed?: number; session?: RpgSessionSnapshot } = {},
): RpgRuntime {
  const reducers = createRpgReducers();
  const kernel = Kernel.create({
    seed: options.seed ?? 1,
    resources: createRpgResources(options.session),
    reducers,
  });
  return { kernel, reducers };
}
