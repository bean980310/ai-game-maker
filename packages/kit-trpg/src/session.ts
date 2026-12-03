import type {
  TrpgAttribute,
  TrpgCharacter,
  TrpgRoll,
  TrpgSessionSnapshot,
  TrpgStatus,
  TrpgView,
} from "./types";

export const TRPG_SESSION_COMPONENT = "trpg.session";

export interface TrpgSessionSource {
  id: string;
  name: string;
  components?: Record<string, unknown>;
}

const ATTRIBUTES: readonly TrpgAttribute[] = ["body", "mind", "charm"];
const STATUSES: readonly TrpgStatus[] = ["idle", "playing", "ended"];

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

function normalizeCharacter(value: unknown): TrpgCharacter {
  const data = isRecord(value) ? value : {};
  const maxHp = boundedInt(data["maxHp"], 1, 100, 12);
  return {
    name: shortText(data["name"], 60, "여행자") || "여행자",
    body: boundedInt(data["body"], 0, 10, 2),
    mind: boundedInt(data["mind"], 0, 10, 3),
    charm: boundedInt(data["charm"], 0, 10, 1),
    hp: boundedInt(data["hp"], 0, maxHp, maxHp),
    maxHp,
    inventory: Array.isArray(data["inventory"])
      ? data["inventory"]
          .filter((entry): entry is string => typeof entry === "string")
          .map((entry) => entry.trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 20)
      : [],
    xp: boundedInt(data["xp"], 0, 1_000_000, 0),
  };
}

function normalizeRoll(value: unknown): TrpgRoll | null {
  if (!isRecord(value)) return null;
  const attribute = value["attribute"];
  if (typeof attribute !== "string" || !ATTRIBUTES.includes(attribute as TrpgAttribute)) {
    return null;
  }
  const critical = value["critical"];
  return {
    attribute: attribute as TrpgAttribute,
    label: shortText(value["label"], 80, "판정") || "판정",
    die: boundedInt(value["die"], 1, 20, 1),
    modifier: boundedInt(value["modifier"], -20, 20, 0),
    total: boundedInt(value["total"], -40, 60, 0),
    dc: boundedInt(value["dc"], 1, 30, 12),
    success: value["success"] === true,
    critical: critical === "success" || critical === "failure" ? critical : null,
  };
}

/** Coerces persisted session data into a safe snapshot. */
export function normalizeTrpgSession(value: unknown): TrpgSessionSnapshot | null {
  if (!isRecord(value)) return null;
  const status = value["status"];
  return {
    status: STATUSES.includes(status as TrpgStatus) ? (status as TrpgStatus) : "playing",
    scene: shortText(value["scene"], 120, "프롤로그") || "프롤로그",
    character: normalizeCharacter(value["character"]),
    lastRoll: normalizeRoll(value["lastRoll"]),
    history: Array.isArray(value["history"])
      ? value["history"]
          .map(normalizeRoll)
          .filter((roll): roll is TrpgRoll => roll !== null)
          .slice(-20)
      : [],
    log: Array.isArray(value["log"])
      ? value["log"]
          .filter((line): line is string => typeof line === "string")
          .map((line) => line.slice(0, 200))
          .slice(-40)
      : [],
  };
}

export function readTrpgSession(source: TrpgSessionSource): TrpgSessionSnapshot | null {
  return normalizeTrpgSession(source.components?.[TRPG_SESSION_COMPONENT]);
}

export function snapshotTrpgView(view: TrpgView): TrpgSessionSnapshot {
  return structuredClone({
    status: view.status,
    scene: view.scene,
    character: view.character,
    lastRoll: view.lastRoll,
    history: view.history,
    log: view.log,
  });
}
