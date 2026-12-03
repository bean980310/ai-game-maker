export const RPG_RESOURCE = "kit.rpg";

export type RpgStatus = "idle" | "battle" | "victory" | "defeat";

export interface RpgPlayer {
  level: number;
  xp: number;
  xpNext: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  attack: number;
  defense: number;
}

export interface RpgEnemy {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  xp: number;
}

export interface RpgItem {
  id: string;
  name: string;
  heal: number;
}

export interface RpgState {
  status: RpgStatus;
  turn: number;
  player: RpgPlayer;
  enemy: RpgEnemy;
  inventory: RpgItem[];
  log: string[];
}

export interface RpgSessionSnapshot {
  status: RpgStatus;
  turn: number;
  player: RpgPlayer;
  enemy: RpgEnemy;
  inventory: RpgItem[];
  log: string[];
}

export interface RpgView {
  status: RpgStatus;
  turn: number;
  player: RpgPlayer;
  enemy: RpgEnemy;
  inventory: RpgItem[];
  log: string[];
}
