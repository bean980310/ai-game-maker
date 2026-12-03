import type {
  RpgEnemy,
  RpgItem,
  RpgPlayer,
  RpgSessionSnapshot,
  RpgStatus,
  RpgView,
} from "./types";

export const RPG_SESSION_COMPONENT = "rpg.session";

export interface RpgSessionSource {
  id: string;
  name: string;
  components?: Record<string, unknown>;
}

const STATUSES: readonly RpgStatus[] = ["idle", "battle", "victory", "defeat"];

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

function normalizePlayer(value: unknown): RpgPlayer {
  const data = isRecord(value) ? value : {};
  const maxHp = boundedInt(data["maxHp"], 1, 9999, 30);
  const maxMp = boundedInt(data["maxMp"], 0, 9999, 10);
  return {
    level: boundedInt(data["level"], 1, 99, 1),
    xp: boundedInt(data["xp"], 0, 1_000_000, 0),
    xpNext: boundedInt(data["xpNext"], 1, 1_000_000, 20),
    hp: boundedInt(data["hp"], 0, maxHp, maxHp),
    maxHp,
    mp: boundedInt(data["mp"], 0, maxMp, maxMp),
    maxMp,
    attack: boundedInt(data["attack"], 0, 999, 7),
    defense: boundedInt(data["defense"], 0, 999, 2),
  };
}

function normalizeEnemy(value: unknown): RpgEnemy {
  const data = isRecord(value) ? value : {};
  const maxHp = boundedInt(data["maxHp"], 1, 9999, 20);
  return {
    id: shortText(data["id"], 60, "enemy") || "enemy",
    name: shortText(data["name"], 80, "적") || "적",
    hp: boundedInt(data["hp"], 0, maxHp, maxHp),
    maxHp,
    attack: boundedInt(data["attack"], 0, 999, 4),
    defense: boundedInt(data["defense"], 0, 999, 1),
    xp: boundedInt(data["xp"], 0, 1_000_000, 10),
  };
}

function normalizeItem(value: unknown): RpgItem | null {
  if (!isRecord(value)) return null;
  const id = shortText(value["id"], 60);
  const name = shortText(value["name"], 80);
  if (!id || !name) return null;
  return { id, name, heal: boundedInt(value["heal"], 0, 999, 0) };
}

export function normalizeRpgSession(value: unknown): RpgSessionSnapshot | null {
  if (!isRecord(value)) return null;
  const status = value["status"];
  return {
    status: STATUSES.includes(status as RpgStatus) ? (status as RpgStatus) : "battle",
    turn: boundedInt(value["turn"], 1, 9999, 1),
    player: normalizePlayer(value["player"]),
    enemy: normalizeEnemy(value["enemy"]),
    inventory: Array.isArray(value["inventory"])
      ? value["inventory"]
          .map(normalizeItem)
          .filter((item): item is RpgItem => item !== null)
          .slice(0, 20)
      : [],
    log: Array.isArray(value["log"])
      ? value["log"]
          .filter((line): line is string => typeof line === "string")
          .map((line) => line.slice(0, 200))
          .slice(-40)
      : [],
  };
}

export function readRpgSession(source: RpgSessionSource): RpgSessionSnapshot | null {
  return normalizeRpgSession(source.components?.[RPG_SESSION_COMPONENT]);
}

export function snapshotRpgView(view: RpgView): RpgSessionSnapshot {
  return structuredClone({
    status: view.status,
    turn: view.turn,
    player: view.player,
    enemy: view.enemy,
    inventory: view.inventory,
    log: view.log,
  });
}
