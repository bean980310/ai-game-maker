import type { TcgView } from "./types";

/** Component key used by recorded match entities. */
export const TCG_MATCH_COMPONENT = "tcg.match";

export interface TcgMatchSummary {
  winner: string | null;
  turns: number;
  playerHp: number;
  opponentHp: number;
  at: number;
  deck: string[];
  mode: string;
}

export interface TcgMatchSource {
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

export function readTcgMatch(source: TcgMatchSource): TcgMatchSummary | null {
  const raw = source.components?.[TCG_MATCH_COMPONENT];
  if (!isRecord(raw)) return null;
  const winner = shortText(raw["winner"], 60);
  const deck = Array.isArray(raw["deck"])
    ? raw["deck"].filter((entry): entry is string => typeof entry === "string").slice(0, 60)
    : [];
  return {
    winner: winner || null,
    turns: boundedInt(raw["turns"], 0, 9999, 0),
    playerHp: boundedInt(raw["playerHp"], 0, 9999, 0),
    opponentHp: boundedInt(raw["opponentHp"], 0, 9999, 0),
    at: boundedInt(raw["at"], 0, Number.MAX_SAFE_INTEGER, 0),
    deck,
    mode: shortText(raw["mode"], 40, "vs-ai") || "vs-ai",
  };
}

/** Builds a compact, render-safe record from a finished match view. */
export function createTcgMatchSummary(
  view: TcgView,
  deck: readonly string[],
  at = Date.now(),
  mode = "vs-ai",
): TcgMatchSummary {
  const player = view.players.find((entry) => entry.id === "p1");
  const opponent = view.players.find((entry) => entry.id !== "p1");
  return {
    winner: view.winner,
    turns: Math.max(0, Math.round(view.turn)),
    playerHp: Math.max(0, Math.round(player?.hp ?? 0)),
    opponentHp: Math.max(0, Math.round(opponent?.hp ?? 0)),
    at,
    deck: deck.slice(0, 60),
    mode,
  };
}
