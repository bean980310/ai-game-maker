export const TRPG_RESOURCE = "kit.trpg";

export type TrpgAttribute = "body" | "mind" | "charm";
export type TrpgStatus = "idle" | "playing" | "ended";

export interface TrpgCharacter {
  name: string;
  body: number;
  mind: number;
  charm: number;
  hp: number;
  maxHp: number;
  inventory: string[];
  xp: number;
}

export interface TrpgRoll {
  attribute: TrpgAttribute;
  label: string;
  die: number;
  modifier: number;
  total: number;
  dc: number;
  success: boolean;
  critical: "success" | "failure" | null;
}

export interface TrpgState {
  status: TrpgStatus;
  scene: string;
  character: TrpgCharacter;
  lastRoll: TrpgRoll | null;
  history: TrpgRoll[];
  log: string[];
}

export interface TrpgSessionSnapshot {
  status: TrpgStatus;
  scene: string;
  character: TrpgCharacter;
  lastRoll: TrpgRoll | null;
  history: TrpgRoll[];
  log: string[];
}

export interface TrpgView {
  status: TrpgStatus;
  scene: string;
  character: TrpgCharacter;
  lastRoll: TrpgRoll | null;
  history: TrpgRoll[];
  log: string[];
}
