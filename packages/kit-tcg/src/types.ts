/** Key under `world.resources` that holds the TCG match. */
export const TCG_RESOURCE = "kit.tcg";

export interface CardDefinition {
  id: string;
  name: string;
  cost: number;
  attack: number;
  health: number;
  text: string;
  artAssetId?: string | null;
}

export interface CardInstance {
  instanceId: string;
  defId: string;
  damage: number;
  /** Units cannot attack on the turn they are played. */
  ready: boolean;
}

export interface TcgPlayer {
  id: string;
  name: string;
  hp: number;
  mana: number;
  maxMana: number;
  deck: CardInstance[];
  hand: CardInstance[];
  board: CardInstance[];
  discard: CardInstance[];
}

export type TcgStatus = "idle" | "playing" | "ended";

export interface TcgMatch {
  status: TcgStatus;
  turn: number;
  activePlayer: string;
  winner: string | null;
  players: Record<string, TcgPlayer>;
  nextInstanceId: number;
  log: string[];
}

export interface TcgDecks {
  playerDeck: string[];
  opponentDeck: string[];
}

export interface TcgResource {
  definitions: Record<string, CardDefinition>;
  decks: TcgDecks;
  match: TcgMatch;
}

export interface TcgCardView {
  instanceId: string;
  defId: string;
  name: string;
  cost: number;
  attack: number;
  health: number;
  damage: number;
  remainingHealth: number;
  ready: boolean;
}

export interface TcgPlayerView {
  id: string;
  name: string;
  hp: number;
  mana: number;
  maxMana: number;
  deckCount: number;
  handCount: number;
  board: TcgCardView[];
}

export interface TcgView {
  status: TcgStatus;
  turn: number;
  activePlayer: string;
  winner: string | null;
  players: TcgPlayerView[];
  activeHand: TcgCardView[];
  log: string[];
}
