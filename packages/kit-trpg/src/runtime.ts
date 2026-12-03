import { Kernel, type Reducer, type WorldState } from "@aigm/engine";
import {
  TRPG_RESOURCE,
  type TrpgAttribute,
  type TrpgCharacter,
  type TrpgRoll,
  type TrpgSessionSnapshot,
  type TrpgState,
} from "./types";

const MAX_HISTORY = 20;
const ATTRIBUTES: readonly TrpgAttribute[] = ["body", "mind", "charm"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getTrpgState(world: WorldState): TrpgState {
  const value = world.resources[TRPG_RESOURCE];
  if (!isRecord(value) || typeof value["status"] !== "string") {
    throw new Error(`world is missing the "${TRPG_RESOURCE}" resource`);
  }
  return value as unknown as TrpgState;
}

export function createDefaultCharacter(name = "여행자"): TrpgCharacter {
  return {
    name,
    body: 2,
    mind: 3,
    charm: 1,
    hp: 12,
    maxHp: 12,
    inventory: ["횃불", "밧줄"],
    xp: 0,
  };
}

export function createTrpgState(): TrpgState {
  return {
    status: "idle",
    scene: "프롤로그",
    character: createDefaultCharacter(),
    lastRoll: null,
    history: [],
    log: [],
  };
}

export function createTrpgResources(session?: TrpgSessionSnapshot): Record<string, unknown> {
  return {
    [TRPG_RESOURCE]: session ? structuredClone(session) : createTrpgState(),
  };
}

export function resolveRoll(
  attribute: TrpgAttribute,
  label: string,
  die: number,
  modifier: number,
  dc: number,
): TrpgRoll {
  const critical = die === 20 ? "success" : die === 1 ? "failure" : null;
  const success =
    critical === "success" ? true : critical === "failure" ? false : die + modifier >= dc;
  return {
    attribute,
    label,
    die,
    modifier,
    total: die + modifier,
    dc,
    success,
    critical,
  };
}

function appendLog(state: TrpgState, line: string): void {
  state.log.push(line);
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

export function createTrpgReducers(): Record<string, Reducer> {
  return {
    "trpg.start": (payload, ctx) => {
      const state = getTrpgState(ctx.world);
      const data = (payload ?? {}) as { name?: string };
      const next = createTrpgState();
      next.status = "playing";
      next.character = createDefaultCharacter(data.name?.trim() || "여행자");
      next.log = [`모험 시작 — ${next.character.name}`];
      Object.assign(state, next);
      ctx.emit("trpg.started", { name: state.character.name });
    },

    "trpg.rollCheck": (payload, ctx) => {
      const state = getTrpgState(ctx.world);
      if (state.status !== "playing") return;
      const data = (payload ?? {}) as {
        attribute?: TrpgAttribute;
        dc?: number;
        label?: string;
      };
      const attribute = data.attribute;
      if (!attribute || !ATTRIBUTES.includes(attribute)) return;
      const dc = Math.min(30, Math.max(1, Math.round(data.dc ?? 12)));
      const modifier = state.character[attribute];
      const die = ctx.rng.int(1, 21);
      const roll = resolveRoll(
        attribute,
        data.label?.trim() || `${attribute} 판정`,
        die,
        modifier,
        dc,
      );

      state.lastRoll = roll;
      state.history.push(roll);
      if (state.history.length > MAX_HISTORY) state.history.shift();
      appendLog(
        state,
        `${roll.label}: d20(${roll.die}) + ${roll.modifier} = ${roll.total} vs DC ${roll.dc} — ${roll.success ? "성공" : "실패"}${roll.critical ? " (크리티컬)" : ""}`,
      );
      ctx.emit("trpg.rolled", { roll });
    },

    "trpg.adjustHp": (payload, ctx) => {
      const state = getTrpgState(ctx.world);
      const amount = (payload as { amount?: number } | undefined)?.amount;
      if (typeof amount !== "number") return;
      state.character.hp = Math.min(
        state.character.maxHp,
        Math.max(0, state.character.hp + Math.round(amount)),
      );
      appendLog(state, `HP ${amount >= 0 ? "+" : ""}${amount} → ${state.character.hp}`);
    },

    "trpg.addItem": (payload, ctx) => {
      const state = getTrpgState(ctx.world);
      const item = (payload as { item?: string } | undefined)?.item?.trim();
      if (!item) return;
      state.character.inventory.push(item);
      appendLog(state, `아이템 획득: ${item}`);
    },

    "trpg.removeItem": (payload, ctx) => {
      const state = getTrpgState(ctx.world);
      const item = (payload as { item?: string } | undefined)?.item;
      if (!item) return;
      state.character.inventory = state.character.inventory.filter((entry) => entry !== item);
      appendLog(state, `아이템 사용/버림: ${item}`);
    },

    "trpg.setScene": (payload, ctx) => {
      const state = getTrpgState(ctx.world);
      const scene = (payload as { scene?: string } | undefined)?.scene?.trim();
      if (!scene) return;
      state.scene = scene;
      appendLog(state, `장면: ${scene}`);
    },

    "trpg.awardXp": (payload, ctx) => {
      const state = getTrpgState(ctx.world);
      const amount = (payload as { amount?: number } | undefined)?.amount;
      if (typeof amount !== "number" || amount === 0) return;
      state.character.xp = Math.max(0, state.character.xp + Math.round(amount));
      appendLog(state, `XP ${amount >= 0 ? "+" : ""}${amount} → ${state.character.xp}`);
    },

    "trpg.restart": (_payload, ctx) => {
      const state = getTrpgState(ctx.world);
      Object.assign(state, createTrpgState());
      state.status = "playing";
      state.log = ["새 모험 시작"];
      ctx.emit("trpg.started", { name: state.character.name });
    },
  };
}

export interface TrpgRuntime {
  kernel: Kernel;
  reducers: Record<string, Reducer>;
}

export function createTrpgRuntime(
  options: { seed?: number; session?: TrpgSessionSnapshot } = {},
): TrpgRuntime {
  const reducers = createTrpgReducers();
  const kernel = Kernel.create({
    seed: options.seed ?? 1,
    resources: createTrpgResources(options.session),
    reducers,
  });
  return { kernel, reducers };
}
