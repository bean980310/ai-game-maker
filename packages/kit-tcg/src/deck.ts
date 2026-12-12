import type { CardDefinition } from "./types";

/** Component key used by deck preset entities. */
export const TCG_DECK_COMPONENT = "tcg.deck";

export interface TcgDeckSource {
  id: string;
  name: string;
  components?: Record<string, unknown>;
}

export interface TcgDeckPreset {
  id: string;
  name: string;
  cards: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a deck preset entity, preserving duplicate cards and clamping size. */
export function readDeckPreset(source: TcgDeckSource): TcgDeckPreset | null {
  const raw = source.components?.[TCG_DECK_COMPONENT];
  if (!isRecord(raw)) return null;
  const cards = Array.isArray(raw["cards"])
    ? raw["cards"]
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .slice(0, 60)
    : [];
  if (cards.length === 0) return null;
  return {
    id: source.id,
    name: source.name.trim().slice(0, 80) || source.id,
    cards,
  };
}

export interface DeckStats {
  cards: number;
  unique: number;
  averageCost: number;
  manaCurve: Record<string, number>;
  totalAttack: number;
  totalHealth: number;
  averageAttack: number;
  averageHealth: number;
  missing: string[];
}

function curveKey(cost: number): string {
  return cost >= 7 ? "7+" : String(Math.max(0, Math.round(cost)));
}

/** Summarizes a deck for the deck editor and balance checks. */
export function analyzeDeck(
  definitions: Record<string, CardDefinition>,
  deck: readonly string[],
): DeckStats {
  const manaCurve: Record<string, number> = {};
  const missing: string[] = [];
  let totalCost = 0;
  let totalAttack = 0;
  let totalHealth = 0;
  let cards = 0;

  for (const id of deck) {
    const definition = definitions[id];
    if (!definition) {
      missing.push(id);
      continue;
    }
    cards += 1;
    totalCost += definition.cost;
    totalAttack += definition.attack;
    totalHealth += definition.health;
    const key = curveKey(definition.cost);
    manaCurve[key] = (manaCurve[key] ?? 0) + 1;
  }

  return {
    cards,
    unique: new Set(deck.filter((id) => definitions[id] !== undefined)).size,
    averageCost: cards > 0 ? Number((totalCost / cards).toFixed(2)) : 0,
    manaCurve,
    totalAttack,
    totalHealth,
    averageAttack: cards > 0 ? Number((totalAttack / cards).toFixed(1)) : 0,
    averageHealth: cards > 0 ? Number((totalHealth / cards).toFixed(1)) : 0,
    missing: [...new Set(missing)],
  };
}

export interface DeckComparisonRow {
  id: string;
  name: string;
  left: number;
  right: number;
  delta: number;
}

export interface DeckComparison {
  left: DeckStats;
  right: DeckStats;
  rows: DeckComparisonRow[];
}

function count(deck: readonly string[], id: string): number {
  return deck.reduce((total, entry) => total + (entry === id ? 1 : 0), 0);
}

/** Compares two deck lists (including duplicate counts) by card id. */
export function compareDecks(
  definitions: Record<string, CardDefinition>,
  left: readonly string[],
  right: readonly string[],
): DeckComparison {
  const ids = new Set([...left, ...right].filter((id) => definitions[id] !== undefined));
  const rows = [...ids]
    .map((id) => {
      const leftCount = count(left, id);
      const rightCount = count(right, id);
      return {
        id,
        name: definitions[id]?.name ?? id,
        left: leftCount,
        right: rightCount,
        delta: rightCount - leftCount,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    left: analyzeDeck(definitions, left),
    right: analyzeDeck(definitions, right),
    rows,
  };
}

export const DECK_PRESET_FORMAT = "aigm-deck-preset";
export const DECK_PRESET_VERSION = 1;

export interface DeckPresetDocument {
  format: typeof DECK_PRESET_FORMAT;
  version: number;
  name: string;
  cards: string[];
}

export function createDeckPresetDocument(
  name: string,
  cards: readonly string[],
): DeckPresetDocument {
  return {
    format: DECK_PRESET_FORMAT,
    version: DECK_PRESET_VERSION,
    name: name.trim().slice(0, 80) || "덱 프리셋",
    cards: cards.filter((card) => typeof card === "string" && card.trim()).slice(0, 60),
  };
}

export function parseDeckPresetDocument(raw: unknown): DeckPresetDocument | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  if (data["format"] !== DECK_PRESET_FORMAT) return null;
  if (data["version"] !== DECK_PRESET_VERSION) return null;
  if (typeof data["name"] !== "string" || !data["name"].trim()) return null;
  if (!Array.isArray(data["cards"])) return null;
  const cards = data["cards"]
    .filter((card): card is string => typeof card === "string")
    .map((card) => card.trim())
    .filter(Boolean)
    .slice(0, 60);
  if (cards.length === 0) return null;
  return {
    format: DECK_PRESET_FORMAT,
    version: DECK_PRESET_VERSION,
    name: data["name"].trim().slice(0, 80),
    cards,
  };
}

export const DECK_BUNDLE_FORMAT = "aigm-deck-presets";
export const DECK_BUNDLE_VERSION = 1;

export interface DeckPresetBundle {
  format: typeof DECK_BUNDLE_FORMAT;
  version: number;
  presets: { name: string; cards: string[] }[];
}

function normalizeCards(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const cards = value
    .filter((card): card is string => typeof card === "string")
    .map((card) => card.trim())
    .filter(Boolean)
    .slice(0, 60);
  return cards.length > 0 ? cards : null;
}

export function createDeckPresetBundle(
  presets: readonly { name: string; cards: readonly string[] }[],
): DeckPresetBundle {
  return {
    format: DECK_BUNDLE_FORMAT,
    version: DECK_BUNDLE_VERSION,
    presets: presets
      .map((preset) => ({
        name: preset.name.trim().slice(0, 80) || "덱 프리셋",
        cards: preset.cards
          .filter((card) => typeof card === "string" && card.trim())
          .slice(0, 60),
      }))
      .filter((preset) => preset.cards.length > 0)
      .slice(0, 50),
  };
}

export function parseDeckPresetBundle(raw: unknown): DeckPresetBundle | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  if (data["format"] !== DECK_BUNDLE_FORMAT) return null;
  if (data["version"] !== DECK_BUNDLE_VERSION) return null;
  if (!Array.isArray(data["presets"])) return null;
  const presets: { name: string; cards: string[] }[] = [];
  for (const entry of data["presets"]) {
    if (typeof entry !== "object" || entry === null) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item["name"] !== "string" || !item["name"].trim()) continue;
    const cards = normalizeCards(item["cards"]);
    if (!cards) continue;
    presets.push({ name: item["name"].trim().slice(0, 80), cards });
    if (presets.length >= 50) break;
  }
  if (presets.length === 0) return null;
  return { format: DECK_BUNDLE_FORMAT, version: DECK_BUNDLE_VERSION, presets };
}

export function uniqueDeckPresetName(name: string, taken: readonly string[]): string {
  const trimmed = name.trim() || "덱 프리셋";
  if (!taken.includes(trimmed)) return trimmed;
  let index = 2;
  while (taken.includes(`${trimmed} (${index})`)) index += 1;
  return `${trimmed} (${index})`;
}

export interface DeckValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  min: number;
  max: number;
  maxCopies: number;
}

export function validateDeck(
  definitions: Record<string, CardDefinition>,
  deck: readonly string[],
  options: { min?: number; max?: number; maxCopies?: number } = {},
): DeckValidation {
  const min = options.min ?? 10;
  const max = options.max ?? 30;
  const maxCopies = options.maxCopies ?? 4;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (deck.length < min) errors.push(`덱은 최소 ${min}장이어야 합니다.`);
  if (deck.length > max) errors.push(`덱은 최대 ${max}장까지 가능합니다.`);

  const counts = new Map<string, number>();
  for (const id of deck) {
    if (!definitions[id]) {
      errors.push(`알 수 없는 카드: ${id}`);
      continue;
    }
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const [id, count] of counts) {
    if (count > maxCopies) {
      errors.push(
        `${definitions[id]?.name ?? id}은(는) 최대 ${maxCopies}장까지 넣을 수 있습니다.`,
      );
    }
  }

  const spells = deck.filter((id) => definitions[id]?.kind === "spell").length;
  if (spells === 0) warnings.push("주문 카드가 없습니다.");
  if (spells > 12) warnings.push("주문 카드 비중이 높습니다.");

  return { ok: errors.length === 0, errors, warnings, min, max, maxCopies };
}

export const SIDEBOARD_MAX = 15;

export interface SideboardValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  max: number;
  maxCopies: number;
}

/** Validates a sideboard, including the combined copy limit with the deck. */
export function validateSideboard(
  definitions: Record<string, CardDefinition>,
  sideboard: readonly string[],
  options: { max?: number; maxCopies?: number; deck?: readonly string[] } = {},
): SideboardValidation {
  const max = options.max ?? SIDEBOARD_MAX;
  const maxCopies = options.maxCopies ?? 4;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (sideboard.length > max) {
    errors.push(`사이드보드는 최대 ${max}장까지 가능합니다.`);
  }

  const deckCounts = new Map<string, number>();
  for (const id of options.deck ?? []) {
    deckCounts.set(id, (deckCounts.get(id) ?? 0) + 1);
  }
  const sideCounts = new Map<string, number>();
  for (const id of sideboard) {
    if (!definitions[id]) {
      errors.push(`알 수 없는 카드: ${id}`);
      continue;
    }
    sideCounts.set(id, (sideCounts.get(id) ?? 0) + 1);
  }
  for (const [id, count] of sideCounts) {
    const total = count + (deckCounts.get(id) ?? 0);
    if (total > maxCopies) {
      errors.push(
        `${definitions[id]?.name ?? id}은(는) 덱+사이드보드 합계 최대 ${maxCopies}장입니다.`,
      );
    }
  }

  return { ok: errors.length === 0, errors, warnings, max, maxCopies };
}

declare const btoa: (value: string) => string;
declare const atob: (value: string) => string;

const DECK_CODE_PREFIX = "AIGM1.";

export interface DeckCodePayload {
  v: 1;
  name?: string;
  cards: string[];
  sideboard?: string[];
}

export function encodeDeckCode(
  deck: readonly string[],
  name?: string,
  sideboard: readonly string[] = [],
): string {
  const payload: DeckCodePayload = {
    v: 1,
    ...(name?.trim() ? { name: name.trim().slice(0, 60) } : {}),
    cards: [...deck],
    ...(sideboard.length > 0 ? { sideboard: [...sideboard] } : {}),
  };
  const base64 = btoa(encodeURIComponent(JSON.stringify(payload)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  return `${DECK_CODE_PREFIX}${base64}`;
}

export function decodeDeckCode(code: string): DeckCodePayload {
  const trimmed = code.trim();
  if (!trimmed.startsWith(DECK_CODE_PREFIX)) {
    throw new Error("AI Game Maker 덱 코드가 아닙니다.");
  }
  const encoded = trimmed.slice(DECK_CODE_PREFIX.length);
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const withPadding = padded.padEnd(padded.length + ((4 - (padded.length % 4)) % 4), "=");
  let raw: unknown;
  try {
    raw = JSON.parse(decodeURIComponent(atob(withPadding)));
  } catch {
    throw new Error("덱 코드를 해석할 수 없습니다.");
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error("덱 코드 형식이 아닙니다.");
  }
  const data = raw as Record<string, unknown>;
  if (data["v"] !== 1) throw new Error("지원하지 않는 덱 코드 버전입니다.");
  if (!Array.isArray(data["cards"])) throw new Error("덱 코드에 카드 목록이 없습니다.");
  const cards = data["cards"]
    .filter((card): card is string => typeof card === "string")
    .map((card) => card.trim())
    .filter(Boolean)
    .slice(0, 60);
  if (cards.length === 0) throw new Error("덱 코드에 카드가 없습니다.");
  const sideboard = Array.isArray(data["sideboard"])
    ? data["sideboard"]
        .filter((card): card is string => typeof card === "string")
        .map((card) => card.trim())
        .filter(Boolean)
        .slice(0, 60)
    : [];
  return {
    v: 1,
    ...(typeof data["name"] === "string" && data["name"].trim()
      ? { name: data["name"].trim().slice(0, 60) }
      : {}),
    cards,
    ...(sideboard.length > 0 ? { sideboard } : {}),
  };
}
