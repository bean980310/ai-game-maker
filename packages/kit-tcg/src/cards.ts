import type {
  CardDefinition,
  CardKind,
  CardKeyword,
  CardRarity,
  SpellEffect,
  SpellEffectKind,
} from "./types";

export const STARTER_CARDS: Record<string, CardDefinition> = {
  scout: {
    id: "scout",
    name: "정찰병",
    cost: 1,
    attack: 2,
    health: 2,
    text: "가볍고 빠른 초반 유닛.",
    rarity: "common",
  },
  guard: {
    id: "guard",
    name: "수호병",
    cost: 2,
    attack: 1,
    health: 5,
    text: "도발. 단단한 방어 유닛.",
    keywords: ["taunt"],
    rarity: "common",
  },
  striker: {
    id: "striker",
    name: "돌격병",
    cost: 3,
    attack: 4,
    health: 3,
    text: "돌진. 높은 공격력의 공격 유닛.",
    keywords: ["rush"],
    rarity: "uncommon",
  },
  titan: {
    id: "titan",
    name: "거인",
    cost: 5,
    attack: 6,
    health: 8,
    text: "도발. 후반을 책임지는 대형 유닛.",
    keywords: ["taunt"],
    rarity: "rare",
  },
};

/** 10 cards per player. */
export const STARTER_DECK: string[] = [
  "scout",
  "scout",
  "scout",
  "scout",
  "guard",
  "guard",
  "guard",
  "striker",
  "striker",
  "titan",
];

/** Component key used by card entities in a project. */
export const TCG_CARD_COMPONENT = "tcg.card";

export interface TcgCardSource {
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

/** Reads a card entity into a clamped, render-safe definition. */
const KEYWORDS: readonly CardKeyword[] = ["taunt", "rush"];
const RARITIES: readonly CardRarity[] = ["common", "uncommon", "rare", "legendary"];
const SPELL_KINDS: readonly SpellEffectKind[] = ["damage", "heal", "draw"];

function readKind(data: Record<string, unknown>): CardKind {
  return data["kind"] === "spell" || isRecord(data["spell"]) ? "spell" : "unit";
}

function readKeywords(value: unknown): CardKeyword[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.filter(
        (entry): entry is CardKeyword =>
          typeof entry === "string" && (KEYWORDS as readonly string[]).includes(entry),
      ),
    ),
  ];
}

function readSpell(value: unknown): SpellEffect | undefined {
  if (!isRecord(value)) return undefined;
  const kind = value["kind"];
  if (typeof kind !== "string" || !(SPELL_KINDS as readonly string[]).includes(kind)) {
    return undefined;
  }
  return {
    kind: kind as SpellEffectKind,
    amount: boundedInt(value["amount"], 1, 20, 1),
  };
}

function readRarity(value: unknown): CardRarity {
  return RARITIES.includes(value as CardRarity) ? (value as CardRarity) : "common";
}

export function readCardDefinition(source: TcgCardSource): CardDefinition {
  const raw = source.components?.[TCG_CARD_COMPONENT];
  const data = isRecord(raw) ? raw : {};
  const kind = readKind(data);
  const spell = kind === "spell" ? readSpell(data["spell"]) : undefined;
  return {
    id: source.id,
    name: source.name.trim().slice(0, 60) || source.id,
    cost: boundedInt(data["cost"], 0, 10, 1),
    attack: boundedInt(data["attack"], 0, 20, kind === "spell" ? 0 : 1),
    health: boundedInt(data["health"], 1, 30, kind === "spell" ? 1 : 1),
    text: typeof data["text"] === "string" ? data["text"].slice(0, 200) : "",
    artAssetId:
      typeof data["artAssetId"] === "string" && data["artAssetId"].trim()
        ? data["artAssetId"]
        : null,
    kind,
    keywords: readKeywords(data["keywords"]),
    ...(spell ? { spell } : {}),
    rarity: readRarity(data["rarity"]),
    faction: typeof data["faction"] === "string" ? data["faction"].slice(0, 40) : "",
    set: typeof data["set"] === "string" ? data["set"].trim().slice(0, 40) : "",
  };
}

export const DEFAULT_CARD_SET = "기본";

export interface CardSetSummary {
  name: string;
  count: number;
  rarities: Record<CardRarity, number>;
}

/** Groups cards into collection sets; empty set names fall back to "기본". */
export function collectCardSets(definitions: Record<string, CardDefinition>): CardSetSummary[] {
  const sets = new Map<string, CardSetSummary>();
  for (const card of Object.values(definitions)) {
    const name = card.set?.trim() || DEFAULT_CARD_SET;
    const summary = sets.get(name) ?? {
      name,
      count: 0,
      rarities: { common: 0, uncommon: 0, rare: 0, legendary: 0 },
    };
    summary.count += 1;
    summary.rarities[card.rarity ?? "common"] += 1;
    sets.set(name, summary);
  }
  return [...sets.values()].sort((left, right) => left.name.localeCompare(right.name));
}

/** Sample spell included in the TCG starter template. */
export const STARTER_SPELL: CardDefinition = {
  id: "spark",
  name: "별빛 화살",
  cost: 1,
  attack: 0,
  health: 1,
  text: "적 영웅에게 2 피해.",
  kind: "spell",
  spell: { kind: "damage", amount: 2 },
  rarity: "common",
};

/**
 * Starter cards stay available; card entities override them by id and add
 * project-specific cards.
 */
export function collectCardDefinitions(
  sources: readonly TcgCardSource[],
): Record<string, CardDefinition> {
  const definitions: Record<string, CardDefinition> = { ...STARTER_CARDS };
  for (const source of sources) {
    definitions[source.id] = readCardDefinition(source);
  }
  return definitions;
}

export const STARTING_HP = 20;
export const STARTING_HAND = 4;
export const MAX_MANA = 10;
