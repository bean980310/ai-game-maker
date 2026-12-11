import { RPG_TIER_ORDER, type RpgDifficulty } from "./enemy";
import { createRpgRuntime, createRpgState, getRpgState } from "./runtime";
import type { RpgEnemy, RpgPlayer, RpgSessionSnapshot } from "./types";

export interface DifficultyRange {
  min: number;
  max: number;
}

export type DifficultyTargets = Record<RpgDifficulty, DifficultyRange>;

export const DEFAULT_DIFFICULTY_TARGETS: DifficultyTargets = {
  easy: { min: 80, max: 100 },
  normal: { min: 50, max: 80 },
  hard: { min: 20, max: 50 },
  boss: { min: 0, max: 20 },
};

function clampPercent(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, value));
}

/** Clamps authored target bands so min <= max and both stay within 0..100. */
export function normalizeDifficultyTargets(
  value?: Partial<Record<RpgDifficulty, Partial<DifficultyRange>>> | null,
): DifficultyTargets {
  const out = {} as DifficultyTargets;
  for (const tier of RPG_TIER_ORDER) {
    const fallback = DEFAULT_DIFFICULTY_TARGETS[tier];
    const raw = value?.[tier];
    const min = clampPercent(raw?.min, fallback.min);
    const max = clampPercent(raw?.max, fallback.max);
    out[tier] = { min: Math.min(min, max), max: Math.max(min, max) };
  }
  return out;
}

export interface RpgSimulationOptions {
  games?: number;
  seed?: number;
  enemy?: Partial<RpgEnemy>;
  player?: Partial<RpgPlayer>;
  maxActions?: number;
}

export interface RpgSimulationResult {
  games: number;
  wins: number;
  losses: number;
  timeouts: number;
  averageTurns: number;
  averageHpPercent: number;
  skillsUsed: number;
  itemsUsed: number;
}

function simulateOne(seed: number, session: RpgSessionSnapshot, maxActions: number) {
  const runtime = createRpgRuntime({ seed, session });
  let actions = 0;
  while (actions < maxActions) {
    const state = getRpgState(runtime.kernel.state);
    if (state.status !== "battle") break;
    const lowHp = state.player.hp <= state.player.maxHp * 0.4;
    const canUseItem = lowHp && state.inventory.length > 0;
    if (canUseItem) {
      runtime.kernel.enqueue({ type: "rpg.useItem", payload: { index: 0 } });
    } else if (state.player.mp >= 3) {
      runtime.kernel.enqueue({ type: "rpg.useSkill" });
    } else {
      runtime.kernel.enqueue({ type: "rpg.attack" });
    }
    runtime.kernel.step();
    actions += 1;
  }

  const state = getRpgState(runtime.kernel.state);
  let skills = 0;
  let items = 0;
  for (const record of runtime.kernel.eventLog) {
    if (record.event.type !== "rpg.acted") continue;
    const payload = record.event.payload;
    if (typeof payload !== "object" || payload === null) continue;
    const action = (payload as { action?: unknown }).action;
    if (action === "skill") skills += 1;
    if (action === "item") items += 1;
  }
  return {
    status: state.status,
    turn: state.turn,
    hp: state.player.hp,
    maxHp: state.player.maxHp,
    skills,
    items,
  };
}

/** Greedy player AI against the configured enemy, deterministically seeded. */
export function simulateRpgBattles(options: RpgSimulationOptions = {}): RpgSimulationResult {
  const games = Math.max(1, Math.min(500, Math.round(options.games ?? 100)));
  const baseSeed = options.seed ?? 1;
  const maxActions = Math.max(5, Math.min(10_000, options.maxActions ?? 500));
  const base = createRpgState();
  const session: RpgSessionSnapshot = {
    status: "battle",
    turn: 1,
    player: { ...base.player, ...options.player },
    enemy: { ...base.enemy, ...options.enemy },
    inventory: base.inventory,
    log: [],
  };

  let wins = 0;
  let losses = 0;
  let timeouts = 0;
  let totalTurns = 0;
  let hpPercentSum = 0;
  let skillsUsed = 0;
  let itemsUsed = 0;

  for (let index = 0; index < games; index += 1) {
    const result = simulateOne(baseSeed + index, session, maxActions);
    totalTurns += result.turn;
    skillsUsed += result.skills;
    itemsUsed += result.items;
    if (result.status === "victory") {
      wins += 1;
      hpPercentSum += result.maxHp > 0 ? result.hp / result.maxHp : 0;
    } else if (result.status === "defeat") {
      losses += 1;
    } else {
      timeouts += 1;
    }
  }

  return {
    games,
    wins,
    losses,
    timeouts,
    averageTurns: Number((totalTurns / games).toFixed(1)),
    averageHpPercent: wins > 0 ? Number(((hpPercentSum / wins) * 100).toFixed(1)) : 0,
    skillsUsed,
    itemsUsed,
  };
}

export interface RpgEnemyBatchEntry extends RpgEnemy {
  tier?: string;
  group?: string;
}

export interface RpgEnemyBatchResult {
  enemy: RpgEnemyBatchEntry;
  result: RpgSimulationResult;
}

/** Runs the same greedy simulation for each enemy, with per-enemy seeds. */
export function simulateEnemySet(
  enemies: readonly RpgEnemyBatchEntry[],
  options: { games?: number; seed?: number } = {},
): RpgEnemyBatchResult[] {
  return enemies.map((enemy, index) => ({
    enemy,
    result: simulateRpgBattles({
      games: options.games ?? 100,
      seed: (options.seed ?? 1) + index * 7919,
      enemy,
    }),
  }));
}

export interface DifficultySuggestion {
  tier: RpgDifficulty;
  winRate: number;
  games: number;
  wins: number;
  losses: number;
  averageTurns: number;
  averageHpPercent: number;
  reason: string;
}

/** Picks the tier whose target band contains the win rate, else the nearest band. */
export function tierForWinRate(
  winRatePercent: number,
  targets: DifficultyTargets = DEFAULT_DIFFICULTY_TARGETS,
): RpgDifficulty {
  const normalized = normalizeDifficultyTargets(targets);
  for (const tier of RPG_TIER_ORDER) {
    const { min, max } = normalized[tier];
    if (winRatePercent >= min && winRatePercent <= max) return tier;
  }
  let best: RpgDifficulty = "normal";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const tier of RPG_TIER_ORDER) {
    const { min, max } = normalized[tier];
    const distance = Math.abs(winRatePercent - (min + max) / 2);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = tier;
    }
  }
  return best;
}

/** Suggests a tier from a short greedy simulation against the player. */
export function suggestDifficulty(
  enemy: RpgEnemy,
  options: { games?: number; seed?: number; targets?: DifficultyTargets } = {},
): DifficultySuggestion {
  const games = Math.max(10, Math.min(200, Math.round(options.games ?? 40)));
  const result = simulateRpgBattles({
    games,
    seed: options.seed ?? 1,
    enemy,
  });
  const winRate = result.wins / result.games;
  const targets = normalizeDifficultyTargets(options.targets);
  const tier = tierForWinRate(winRate * 100, targets);
  const band = targets[tier];
  return {
    tier,
    winRate: Number((winRate * 100).toFixed(1)),
    games: result.games,
    wins: result.wins,
    losses: result.losses,
    averageTurns: result.averageTurns,
    averageHpPercent: result.averageHpPercent,
    reason: `${result.games}판 중 ${result.wins}승 (승률 ${(winRate * 100).toFixed(1)}%). 목표 구간 ${tier} ${band.min}–${band.max}%에 맞춰 ${tier}을 추천합니다.`,
  };
}

const TIER_FACTORS: Record<RpgDifficulty, number> = {
  easy: 0.6,
  normal: 1,
  hard: 1.7,
  boss: 2.8,
};

export interface StatAdjustment {
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  xp: number;
  reason: string;
}

/** Scales an enemy from its authored tier toward the suggested tier. */
export function suggestStatAdjustment(
  enemy: RpgEnemy,
  currentTier: RpgDifficulty,
  desiredTier: RpgDifficulty,
): StatAdjustment {
  const ratio = TIER_FACTORS[desiredTier] / TIER_FACTORS[currentTier];
  const maxHp = Math.max(1, Math.round(enemy.maxHp * ratio));
  return {
    hp: maxHp,
    maxHp,
    attack: Math.max(0, Math.round(enemy.attack * ratio)),
    defense: Math.max(0, Math.round(enemy.defense * ratio)),
    xp: Math.max(1, Math.round(enemy.xp * ratio)),
    reason: `${currentTier} → ${desiredTier} 배율 ${ratio.toFixed(2)}x`,
  };
}

export type DifficultyFitStatus = "ok" | "too-easy" | "too-hard";

export interface DifficultyFit {
  min: number;
  max: number;
  status: DifficultyFitStatus;
}

/** Compares a simulated win rate with the authored tier's target band. */
export function difficultyFit(
  tier: RpgDifficulty,
  winRatePercent: number,
  targets: DifficultyTargets = DEFAULT_DIFFICULTY_TARGETS,
): DifficultyFit {
  const normalized = normalizeDifficultyTargets(targets);
  const { min, max } = normalized[tier] ?? normalized.normal;
  const status: DifficultyFitStatus =
    winRatePercent > max ? "too-easy" : winRatePercent < min ? "too-hard" : "ok";
  return { min, max, status };
}
