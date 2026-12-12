import type { WorldState } from "@aigm/engine";
import { getTcgResource } from "./runtime";
import type {
  CardDefinition,
  CardInstance,
  TcgCardView,
  TcgPlayerView,
  TcgView,
} from "./types";

function cardView(
  card: CardInstance,
  definitions: Record<string, CardDefinition>,
): TcgCardView | null {
  const definition = definitions[card.defId];
  if (!definition) return null;
  return {
    instanceId: card.instanceId,
    defId: card.defId,
    name: definition.name,
    cost: definition.cost,
    attack: definition.attack,
    health: definition.health,
    damage: card.damage,
    remainingHealth: Math.max(0, definition.health - card.damage),
    ready: card.ready,
    kind: definition.kind ?? "unit",
    keywords: definition.keywords ?? [],
    spell: definition.spell,
    text: definition.text,
    rarity: definition.rarity ?? "common",
    faction: definition.faction ?? "",
  };
}

function boardView(
  cards: readonly CardInstance[],
  definitions: Record<string, CardDefinition>,
): TcgCardView[] {
  return cards
    .map((card) => cardView(card, definitions))
    .filter((card): card is TcgCardView => card !== null);
}

export function selectTcgHand(world: WorldState, playerId: string): TcgCardView[] {
  const { definitions, match } = getTcgResource(world);
  const player = match.players[playerId];
  return player ? boardView(player.hand, definitions) : [];
}

export function selectTcgView(world: WorldState): TcgView {
  const { definitions, match } = getTcgResource(world);

  const players: TcgPlayerView[] = Object.values(match.players)
    .sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
    .map((player) => ({
      id: player.id,
      name: player.name,
      hp: player.hp,
      mana: player.mana,
      maxMana: player.maxMana,
      deckCount: player.deck.length,
      handCount: player.hand.length,
      board: boardView(player.board, definitions),
    }));

  const active = match.players[match.activePlayer];

  return {
    status: match.status,
    turn: match.turn,
    activePlayer: match.activePlayer,
    winner: match.winner,
    players,
    activeHand: active ? boardView(active.hand, definitions) : [],
    log: match.log.slice(-8),
  };
}
