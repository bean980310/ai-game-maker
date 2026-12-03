import type { CardDefinition } from "./types";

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
