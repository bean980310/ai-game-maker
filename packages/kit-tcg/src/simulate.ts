import { STARTER_DECK } from "./cards";
import { createTcgRuntime, getTcgResource } from "./runtime";
import type { CardDefinition } from "./types";

export interface TcgSimulationOptions {
  games?: number;
  seed?: number;
  playerDeck?: string[];
  opponentDeck?: string[];
  definitions?: Record<string, CardDefinition>;
  maxSteps?: number;
}

export interface TcgSimulationResult {
  games: number;
  playerWins: number;
  opponentWins: number;
  draws: number;
  averageTurns: number;
  cardPlays: Record<string, number>;
  timeouts: number;
}

function emptyCounts(): Record<string, number> {
  return {};
}

/**
 * Runs the greedy AI against itself. Games are seeded deterministically, so
 * the same options always produce the same report.
 */
export function simulateTcgGames(options: TcgSimulationOptions = {}): TcgSimulationResult {
  const games = Math.max(1, Math.min(1000, Math.round(options.games ?? 100)));
  const baseSeed = options.seed ?? 1;
  const maxSteps = Math.max(50, Math.min(50_000, options.maxSteps ?? 5_000));
  const playerDeck = options.playerDeck ?? STARTER_DECK;
  const opponentDeck = options.opponentDeck ?? playerDeck;

  let playerWins = 0;
  let opponentWins = 0;
  let draws = 0;
  let timeouts = 0;
  let totalTurns = 0;
  const cardPlays = emptyCounts();

  for (let index = 0; index < games; index += 1) {
    const runtime = createTcgRuntime({
      seed: baseSeed + index,
      autoOpponent: true,
      autoPlayer: true,
      playerDeck,
      opponentDeck,
      definitions: options.definitions,
    });
    runtime.kernel.enqueue({ type: "tcg.start" });

    let ended = false;
    for (let step = 0; step < maxSteps; step += 1) {
      runtime.kernel.step();
      const match = getTcgResource(runtime.kernel.state).match;
      if (match.status === "ended") {
        ended = true;
        break;
      }
    }

    const match = getTcgResource(runtime.kernel.state).match;
    totalTurns += match.turn;
    if (!ended) timeouts += 1;
    if (match.winner === "p1") playerWins += 1;
    else if (match.winner === "p2") opponentWins += 1;
    else draws += 1;

    for (const record of runtime.kernel.eventLog) {
      if (record.event.type !== "tcg.cardPlayed") continue;
      const payload = record.event.payload;
      if (typeof payload !== "object" || payload === null) continue;
      const card = (payload as { card?: unknown }).card;
      if (typeof card === "string") {
        cardPlays[card] = (cardPlays[card] ?? 0) + 1;
      }
    }
  }

  return {
    games,
    playerWins,
    opponentWins,
    draws,
    averageTurns: Number((totalTurns / games).toFixed(1)),
    cardPlays,
    timeouts,
  };
}
