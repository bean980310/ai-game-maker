import type { RpgEnemy } from "./types";

export const RPG_ENEMY_COMPONENT = "rpg.enemy";

export type RpgDifficulty = "easy" | "normal" | "hard" | "boss";

const DIFFICULTIES: readonly RpgDifficulty[] = ["easy", "normal", "hard", "boss"];

export interface RpgEnemyDefinition extends RpgEnemy {
  tier: RpgDifficulty;
  group: string;
}

export interface RpgEnemySource {
  id: string;
  name: string;
  components?: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function shortText(value: unknown, max: number, fallback = ""): string {
  return typeof value === "string" ? value.trim().slice(0, max) : fallback;
}

export function normalizeRpgEnemy(
  value: unknown,
  fallbackId = "enemy",
  fallbackName = "적",
): RpgEnemy {
  const data = isRecord(value) ? value : {};
  const maxHp = boundedInt(data["maxHp"], 1, 9999, 20);
  return {
    id: shortText(data["id"], 60, fallbackId) || fallbackId,
    name: shortText(data["name"], 80, fallbackName) || fallbackName,
    hp: boundedInt(data["hp"], 0, maxHp, maxHp),
    maxHp,
    attack: boundedInt(data["attack"], 0, 999, 5),
    defense: boundedInt(data["defense"], 0, 999, 1),
    xp: boundedInt(data["xp"], 0, 1_000_000, 10),
  };
}

export function readRpgEnemy(source: RpgEnemySource): RpgEnemy | null {
  const raw = source.components?.[RPG_ENEMY_COMPONENT];
  if (!isRecord(raw)) return null;
  return normalizeRpgEnemy(
    { ...raw, id: source.id, name: source.name },
    source.id,
    source.name || "적",
  );
}

export function normalizeDifficulty(value: unknown): RpgDifficulty {
  return DIFFICULTIES.includes(value as RpgDifficulty) ? (value as RpgDifficulty) : "normal";
}

export function readRpgEnemyDefinition(source: RpgEnemySource): RpgEnemyDefinition | null {
  const enemy = readRpgEnemy(source);
  if (!enemy) return null;
  const raw = source.components?.[RPG_ENEMY_COMPONENT];
  const data = isRecord(raw) ? raw : {};
  return {
    ...enemy,
    tier: normalizeDifficulty(data["tier"]),
    group: shortText(data["group"], 40),
  };
}

export const RPG_TIER_ORDER: readonly RpgDifficulty[] = ["easy", "normal", "hard", "boss"];

export function enemyTierRank(tier: RpgDifficulty | string | undefined): number {
  const index = RPG_TIER_ORDER.indexOf(tier as RpgDifficulty);
  return index >= 0 ? index : 1;
}

/** Rough power score for ordering enemies on the difficulty curve. */
export function enemyPower(enemy: RpgEnemy): number {
  const offense = Math.max(1, enemy.attack) + 1;
  const bulk = Math.max(1, enemy.maxHp) + Math.max(0, enemy.defense) * 4;
  return Math.round((offense * bulk) / 10);
}
