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

export const STARTING_HP = 20;
export const STARTING_HAND = 4;
export const MAX_MANA = 10;
