import type { CardDefinition } from "./types";

export const STARTER_CARDS: Record<string, CardDefinition> = {
  scout: {
    id: "scout",
    name: "정찰병",
    cost: 1,
    attack: 2,
    health: 2,
    text: "가볍고 빠른 초반 유닛.",
  },
  guard: {
    id: "guard",
    name: "수호병",
    cost: 2,
    attack: 1,
    health: 5,
    text: "단단한 방어 유닛.",
  },
  striker: {
    id: "striker",
    name: "돌격병",
    cost: 3,
    attack: 4,
    health: 3,
    text: "높은 공격력의 공격 유닛.",
  },
  titan: {
    id: "titan",
    name: "거인",
    cost: 5,
    attack: 6,
    health: 8,
    text: "후반을 책임지는 대형 유닛.",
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
export function readCardDefinition(source: TcgCardSource): CardDefinition {
  const raw = source.components?.[TCG_CARD_COMPONENT];
  const data = isRecord(raw) ? raw : {};
  return {
    id: source.id,
    name: source.name.trim().slice(0, 60) || source.id,
    cost: boundedInt(data["cost"], 0, 10, 1),
    attack: boundedInt(data["attack"], 0, 20, 1),
    health: boundedInt(data["health"], 1, 30, 1),
    text: typeof data["text"] === "string" ? data["text"].slice(0, 200) : "",
    artAssetId:
      typeof data["artAssetId"] === "string" && data["artAssetId"].trim()
        ? data["artAssetId"]
        : null,
  };
}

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
