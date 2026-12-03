import type { CardDefinition } from "./types";

export type BalanceVerdict = "under" | "ok" | "over" | "spell";

export interface CardBalanceAssessment {
  id: string;
  name: string;
  cost: number;
  score: number;
  expected: number;
  delta: number;
  verdict: BalanceVerdict;
  notes: string[];
}

/** Stat budget used by the guide. Text effects are intentionally ignored. */
export function expectedStats(cost: number): number {
  return 2 + Math.max(0, cost) * 2.2;
}

export function assessCard(definition: CardDefinition): CardBalanceAssessment {
  if (definition.kind === "spell") {
    return {
      id: definition.id,
      name: definition.name,
      cost: definition.cost,
      score: 0,
      expected: 0,
      delta: 0,
      verdict: "spell",
      notes: ["주문 카드는 공격/체력 스탯 점수 대상이 아닙니다."],
    };
  }
  const score = definition.attack + definition.health;
  const expected = Math.round(expectedStats(definition.cost) * 10) / 10;
  const delta = Math.round((score - expected) * 10) / 10;
  const verdict: BalanceVerdict = delta <= -2 ? "under" : delta >= 2 ? "over" : "ok";

  const notes: string[] = [];
  if (verdict === "over") {
    notes.push("같은 비용의 기준보다 스탯 합계가 높습니다.");
  } else if (verdict === "under") {
    notes.push("같은 비용의 기준보다 스탯 합계가 낮습니다.");
  }
  if (definition.attack >= definition.health * 2 && definition.health <= 3) {
    notes.push("공격에 치우쳐 있어 제거당하기 쉽습니다.");
  }
  if (definition.health >= definition.attack * 2 && definition.attack <= 2) {
    notes.push("수비형이지만 공격 기여가 낮습니다.");
  }
  if (definition.text.trim()) {
    notes.push("텍스트 효과는 점수에 포함되지 않았습니다.");
  }
  return {
    id: definition.id,
    name: definition.name,
    cost: definition.cost,
    score,
    expected,
    delta,
    verdict,
    notes,
  };
}

export function assessCards(
  definitions: Record<string, CardDefinition>,
): CardBalanceAssessment[] {
  return Object.values(definitions)
    .map(assessCard)
    .sort((left, right) => left.cost - right.cost || left.name.localeCompare(right.name));
}
