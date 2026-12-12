import type { TcgView } from "./types";

/** Component key used by recorded match entities. */
export const TCG_MATCH_COMPONENT = "tcg.match";

export interface TcgReplayCommand {
  tick: number;
  type: string;
  payload?: unknown;
}

export interface TcgMatchSummary {
  winner: string | null;
  turns: number;
  playerHp: number;
  opponentHp: number;
  at: number;
  deck: string[];
  mode: string;
  seed: number;
  playerDeck: string[];
  opponentDeck: string[];
  autoOpponent: boolean;
  commands: TcgReplayCommand[];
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

function stringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string").slice(0, limit);
}

function normalizeCommands(value: unknown): TcgReplayCommand[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): TcgReplayCommand[] => {
      if (!isRecord(entry) || typeof entry["type"] !== "string") return [];
      return [
        {
          tick: boundedInt(entry["tick"], 0, 999_999, 0),
          type: entry["type"].slice(0, 80),
          payload: entry["payload"],
        },
      ];
    })
    .slice(0, 5000);
}

export function normalizeTcgMatchSummary(value: unknown): TcgMatchSummary | null {
  if (!isRecord(value)) return null;
  const winner = shortText(value["winner"], 60);
  const deck = stringList(value["deck"], 60);
  return {
    winner: winner || null,
    turns: boundedInt(value["turns"], 0, 9999, 0),
    playerHp: boundedInt(value["playerHp"], 0, 9999, 0),
    opponentHp: boundedInt(value["opponentHp"], 0, 9999, 0),
    at: boundedInt(value["at"], 0, Number.MAX_SAFE_INTEGER, 0),
    deck,
    mode: shortText(value["mode"], 40, "vs-ai") || "vs-ai",
    seed: boundedInt(value["seed"], 0, 4_294_967_295, 1),
    playerDeck: stringList(value["playerDeck"], 60),
    opponentDeck: stringList(value["opponentDeck"], 60),
    autoOpponent: value["autoOpponent"] !== false,
    commands: normalizeCommands(value["commands"]),
  };
}

export function readTcgMatch(source: TcgMatchSource): TcgMatchSummary | null {
  return normalizeTcgMatchSummary(source.components?.[TCG_MATCH_COMPONENT]);
}

export const TCG_MATCH_FORMAT = "aigm-tcg-match";
export const TCG_MATCH_VERSION = 1;

export interface TcgMatchDocument {
  format: typeof TCG_MATCH_FORMAT;
  version: number;
  name: string;
  summary: TcgMatchSummary;
}

export function createTcgMatchDocument(
  name: string,
  summary: TcgMatchSummary,
): TcgMatchDocument {
  return {
    format: TCG_MATCH_FORMAT,
    version: TCG_MATCH_VERSION,
    name: name.trim().slice(0, 80) || "TCG 매치",
    summary,
  };
}

export function parseTcgMatchDocument(raw: unknown): TcgMatchDocument | null {
  if (!isRecord(raw)) return null;
  if (raw["format"] !== TCG_MATCH_FORMAT || raw["version"] !== TCG_MATCH_VERSION) {
    return null;
  }
  const name = shortText(raw["name"], 80);
  if (!name) return null;
  const summary = normalizeTcgMatchSummary(raw["summary"]);
  if (!summary) return null;
  return { format: TCG_MATCH_FORMAT, version: TCG_MATCH_VERSION, name, summary };
}

export interface TcgMatchOptions {
  seed?: number;
  opponentDeck?: readonly string[];
  autoOpponent?: boolean;
  commands?: readonly TcgReplayCommand[];
}

/** Builds a compact, render-safe record from a finished match view. */
export function createTcgMatchSummary(
  view: TcgView,
  deck: readonly string[],
  at = Date.now(),
  mode = "vs-ai",
  options: TcgMatchOptions = {},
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
    seed: Math.max(0, Math.round(options.seed ?? 1)),
    playerDeck: deck.slice(0, 60),
    opponentDeck: (options.opponentDeck ?? deck).slice(0, 60),
    autoOpponent: options.autoOpponent ?? true,
    commands: (options.commands ?? []).slice(0, 5000).map((command) => ({ ...command })),
  };
}
