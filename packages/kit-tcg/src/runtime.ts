import {
  Kernel,
  type CommandContext,
  type Reducer,
  type Rng,
  type System,
  type WorldState,
} from "@aigm/engine";
import { MAX_MANA, STARTER_CARDS, STARTER_DECK, STARTING_HAND, STARTING_HP } from "./cards";
import {
  TCG_RESOURCE,
  type CardDefinition,
  type CardInstance,
  type TcgMatch,
  type TcgPlayer,
  type TcgResource,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getTcgResource(world: WorldState): TcgResource {
  const value = world.resources[TCG_RESOURCE];
  if (!isRecord(value) || !isRecord(value["definitions"]) || !isRecord(value["match"])) {
    throw new Error(`world is missing the "${TCG_RESOURCE}" resource`);
  }
  return value as unknown as TcgResource;
}

function normalizeDeck(
  deck: readonly string[] | undefined,
  definitions: Record<string, CardDefinition>,
): string[] {
  const valid = (deck ?? []).filter((id) => definitions[id] !== undefined);
  return valid.length > 0 ? [...valid] : [...STARTER_DECK];
}

export function createTcgResources(
  definitions: Record<string, CardDefinition> = STARTER_CARDS,
  decks: Partial<{ playerDeck: string[]; opponentDeck: string[] }> = {},
): Record<string, unknown> {
  const match: TcgMatch = {
    status: "idle",
    turn: 0,
    activePlayer: "",
    winner: null,
    players: {},
    nextInstanceId: 1,
    log: [],
  };
  return {
    [TCG_RESOURCE]: {
      definitions,
      decks: {
        playerDeck: normalizeDeck(decks.playerDeck, definitions),
        opponentDeck: normalizeDeck(decks.opponentDeck ?? decks.playerDeck, definitions),
      },
      match,
    },
  };
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = rng.int(0, index + 1);
    const left = copy[index] as T;
    copy[index] = copy[swap] as T;
    copy[swap] = left;
  }
  return copy;
}

function createPlayer(
  id: string,
  name: string,
  deckIds: readonly string[],
  counter: { value: number },
  rng: Rng,
): TcgPlayer {
  const cards: CardInstance[] = deckIds.map((defId) => ({
    instanceId: `c${counter.value++}`,
    defId,
    damage: 0,
    ready: true,
  }));
  return {
    id,
    name,
    hp: STARTING_HP,
    mana: 1,
    maxMana: 1,
    deck: shuffle(cards, rng),
    hand: [],
    board: [],
    discard: [],
  };
}

function drawCards(player: TcgPlayer, count: number, match: TcgMatch): void {
  for (let index = 0; index < count; index += 1) {
    const card = player.deck.pop();
    if (!card) {
      player.hp -= 1;
      match.log.push(`${player.name}: 덱 소진 — 피로 1`);
      continue;
    }
    player.hand.push(card);
  }
}

function tauntUnits(
  player: TcgPlayer,
  definitions: Record<string, CardDefinition>,
): CardInstance[] {
  return player.board.filter((card) => definitions[card.defId]?.keywords?.includes("taunt"));
}

function applySpell(
  match: TcgMatch,
  player: TcgPlayer,
  opponent: TcgPlayer,
  definition: CardDefinition,
): void {
  const spell = definition.spell;
  if (!spell) return;
  if (spell.kind === "damage") {
    opponent.hp -= spell.amount;
    match.log.push(`${player.name}: ${definition.name} → 상대 영웅 ${spell.amount} 피해`);
  } else if (spell.kind === "heal") {
    player.hp = Math.min(STARTING_HP, player.hp + spell.amount);
    match.log.push(`${player.name}: ${definition.name} → HP +${spell.amount}`);
  } else if (spell.kind === "draw") {
    drawCards(player, spell.amount, match);
    match.log.push(`${player.name}: ${definition.name} → ${spell.amount} 드로우`);
  }
}

function opponentOf(match: TcgMatch, playerId: string): TcgPlayer | undefined {
  const id = Object.keys(match.players).find((candidate) => candidate !== playerId);
  return id ? match.players[id] : undefined;
}

function checkWinner(
  ctx: CommandContext,
  match: TcgMatch,
  winnerId: string,
  loserId: string,
): void {
  const loser = match.players[loserId];
  if (!loser || loser.hp > 0) return;
  match.status = "ended";
  match.winner = winnerId;
  const winner = match.players[winnerId];
  match.log.push(`${winner?.name ?? winnerId} 승리`);
  ctx.emit("tcg.ended", { winner: winnerId });
}

function startMatch(ctx: CommandContext): void {
  const resource = getTcgResource(ctx.world);
  const match: TcgMatch = {
    status: "playing",
    turn: 1,
    activePlayer: "p1",
    winner: null,
    players: {},
    nextInstanceId: 1,
    log: [],
  };
  const counter = { value: 1 };
  const p1 = createPlayer("p1", "플레이어", resource.decks.playerDeck, counter, ctx.rng);
  const p2 = createPlayer("p2", "상대", resource.decks.opponentDeck, counter, ctx.rng);
  match.players = { p1, p2 };
  match.nextInstanceId = counter.value;

  drawCards(p1, STARTING_HAND, match);
  drawCards(p2, STARTING_HAND, match);

  resource.match = match;
  match.log.push("게임 시작 — p1의 턴");
  ctx.emit("tcg.started", { turn: match.turn });
}

export function createTcgReducers(): Record<string, Reducer> {
  return {
    "tcg.start": (_payload, ctx) => {
      startMatch(ctx);
    },

    "tcg.restart": (_payload, ctx) => {
      startMatch(ctx);
    },

    "tcg.playCard": (payload, ctx) => {
      const resource = getTcgResource(ctx.world);
      const match = resource.match;
      if (match.status !== "playing") return;
      const player = match.players[match.activePlayer];
      if (!player) return;
      const handIndex = (payload as { handIndex?: number } | undefined)?.handIndex;
      if (typeof handIndex !== "number") return;
      const card = player.hand[handIndex];
      if (!card) return;
      const definition = resource.definitions[card.defId];
      if (!definition) return;
      if (definition.cost > player.mana) {
        match.log.push(`${player.name}: 마나 부족 (${definition.cost})`);
        ctx.emit("tcg.invalid", { reason: "mana" });
        return;
      }

      const opponent = opponentOf(match, player.id);
      if (!opponent) return;

      player.mana -= definition.cost;
      player.hand.splice(handIndex, 1);

      if (definition.kind === "spell") {
        player.discard.push(card);
        applySpell(match, player, opponent, definition);
        match.log.push(`${player.name}: ${definition.name} 주문 발동`);
        ctx.emit("tcg.cardPlayed", { player: player.id, card: definition.id });
        checkWinner(ctx, match, player.id, opponent.id);
        return;
      }

      player.board.push({
        ...card,
        damage: 0,
        ready: definition.keywords?.includes("rush") ?? false,
      });
      match.log.push(`${player.name}: ${definition.name} 소환`);
      ctx.emit("tcg.cardPlayed", { player: player.id, card: definition.id });
    },

    "tcg.attack": (payload, ctx) => {
      const resource = getTcgResource(ctx.world);
      const match = resource.match;
      if (match.status !== "playing") return;
      const attackerPlayer = match.players[match.activePlayer];
      const opponent = attackerPlayer ? opponentOf(match, attackerPlayer.id) : undefined;
      if (!attackerPlayer || !opponent) return;

      const { attackerId, target } = (payload ?? {}) as {
        attackerId?: string;
        target?: "hero" | { instanceId?: string };
      };
      const attacker = attackerPlayer.board.find((card) => card.instanceId === attackerId);
      if (!attacker || !attacker.ready) return;
      const attackerDef = resource.definitions[attacker.defId];
      if (!attackerDef) return;

      const taunts = tauntUnits(opponent, resource.definitions);
      if (target === "hero" && taunts.length > 0) {
        match.log.push(`${attackerPlayer.name}: 도발 유닛을 먼저 공격해야 합니다.`);
        ctx.emit("tcg.invalid", { reason: "taunt" });
        return;
      }
      if (target === "hero") {
        opponent.hp -= attackerDef.attack;
        match.log.push(
          `${attackerPlayer.name}: ${attackerDef.name} → 상대 영웅 (${attackerDef.attack})`,
        );
      } else {
        const targetId = typeof target === "object" ? target?.instanceId : undefined;
        const targetCard = opponent.board.find((card) => card.instanceId === targetId);
        if (!targetCard) return;
        const targetDef = resource.definitions[targetCard.defId];
        if (!targetDef) return;
        if (taunts.length > 0 && !targetDef.keywords?.includes("taunt")) {
          match.log.push(`${attackerPlayer.name}: 도발 유닛을 먼저 공격해야 합니다.`);
          ctx.emit("tcg.invalid", { reason: "taunt" });
          return;
        }
        targetCard.damage += attackerDef.attack;
        if (targetCard.damage >= targetDef.health) {
          opponent.board = opponent.board.filter(
            (card) => card.instanceId !== targetCard.instanceId,
          );
          opponent.discard.push(targetCard);
          match.log.push(
            `${attackerPlayer.name}: ${attackerDef.name} → ${targetDef.name} 처치`,
          );
        } else {
          match.log.push(
            `${attackerPlayer.name}: ${attackerDef.name} → ${targetDef.name} (${attackerDef.attack})`,
          );
        }
      }

      attacker.ready = false;
      ctx.emit("tcg.attacked", { player: attackerPlayer.id, attackerId });
      checkWinner(ctx, match, attackerPlayer.id, opponent.id);
    },

    "tcg.endTurn": (_payload, ctx) => {
      const resource = getTcgResource(ctx.world);
      const match = resource.match;
      if (match.status !== "playing") return;
      const current = match.players[match.activePlayer];
      const next = current ? opponentOf(match, current.id) : undefined;
      if (!current || !next) return;

      match.turn += 1;
      match.activePlayer = next.id;
      next.maxMana = Math.min(MAX_MANA, next.maxMana + 1);
      next.mana = next.maxMana;
      for (const card of next.board) {
        card.ready = true;
      }
      drawCards(next, 1, match);
      match.log.push(`${next.name}의 턴 (${match.turn})`);
      ctx.emit("tcg.turnEnded", { activePlayer: next.id, turn: match.turn });
      checkWinner(ctx, match, current.id, next.id);
    },
  };
}

/**
 * Greedy opponent: plays the first affordable card, attacks with the first
 * ready unit (preferring an enemy unit), and otherwise ends the turn. One
 * action per tick keeps the loop observable and deterministic.
 */
export function createTcgAiSystem(playerId = "p2"): System {
  return (_events, ctx) => {
    const resource = getTcgResource(ctx.world);
    const match = resource.match;
    if (match.status !== "playing" || match.activePlayer !== playerId) return;

    const ai = match.players[playerId];
    const human = Object.values(match.players).find((player) => player.id !== playerId);
    if (!ai || !human) return;

    const playable = ai.hand.findIndex((card) => {
      const definition = resource.definitions[card.defId];
      return definition ? definition.cost <= ai.mana : false;
    });
    if (playable >= 0) {
      ctx.enqueue({ type: "tcg.playCard", payload: { handIndex: playable } });
      return;
    }

    const ready = ai.board.find((card) => card.ready);
    if (ready) {
      const taunts = human.board.filter((card) =>
        resource.definitions[card.defId]?.keywords?.includes("taunt"),
      );
      const target = taunts[0] ?? human.board[0];
      ctx.enqueue({
        type: "tcg.attack",
        payload: {
          attackerId: ready.instanceId,
          target: target ? { instanceId: target.instanceId } : "hero",
        },
      });
      return;
    }

    ctx.enqueue({ type: "tcg.endTurn" });
  };
}

export interface TcgRuntime {
  kernel: Kernel;
  reducers: Record<string, Reducer>;
  systems: System[];
}

export function createTcgRuntime(
  options: {
    seed?: number;
    autoOpponent?: boolean;
    autoPlayer?: boolean;
    playerDeck?: string[];
    opponentDeck?: string[];
    definitions?: Record<string, CardDefinition>;
  } = {},
): TcgRuntime {
  const reducers = createTcgReducers();
  const systems: System[] = [];
  if (options.autoOpponent) systems.push(createTcgAiSystem("p2"));
  if (options.autoPlayer) systems.push(createTcgAiSystem("p1"));
  const kernel = Kernel.create({
    seed: options.seed ?? 1,
    resources: createTcgResources(options.definitions ?? STARTER_CARDS, {
      playerDeck: options.playerDeck,
      opponentDeck: options.opponentDeck,
    }),
    reducers,
    systems,
  });
  return { kernel, reducers, systems };
}
