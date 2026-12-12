import { verifyReplay } from "@aigm/engine";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_CARD_SET,
  STARTER_CARDS,
  STARTER_DECK,
  STARTER_SPELL,
  analyzeDeck,
  assessCard,
  compareDecks,
  createDeckPresetBundle,
  decodeDeckCode,
  encodeDeckCode,
  validateDeck,
  validateSideboard,
  createDeckPresetDocument,
  uniqueDeckPresetName,
  parseDeckPresetBundle,
  parseDeckPresetDocument,
  readDeckPreset,
  assessCards,
  collectCardDefinitions,
  collectCardSets,
  createTcgMatchDocument,
  createTcgMatchSummary,
  parseTcgMatchDocument,
  readTcgMatch,
  createTcgRuntime,
  getTcgResource,
  readCardDefinition,
  selectTcgView,
  simulateTcgGames,
  type CardDefinition,
  type CardInstance,
  type TcgRuntime,
} from "../src";

function started(seed = 3): TcgRuntime {
  const runtime = createTcgRuntime({ seed });
  runtime.kernel.enqueue({ type: "tcg.start" });
  runtime.kernel.step();
  return runtime;
}

function dispatch(runtime: TcgRuntime, type: string, payload?: unknown) {
  runtime.kernel.enqueue({ type, payload });
  runtime.kernel.step();
}

function match(runtime: TcgRuntime) {
  return getTcgResource(runtime.kernel.state).match;
}

function card(defId: string, instanceId: string, ready = true): CardInstance {
  return { instanceId, defId, damage: 0, ready };
}

describe("kit-tcg", () => {
  it("starts a deterministic match with hands, decks and mana", () => {
    const runtime = started();
    const view = selectTcgView(runtime.kernel.state);
    const state = match(runtime);

    expect(view.status).toBe("playing");
    expect(view.turn).toBe(1);
    expect(view.activePlayer).toBe("p1");
    expect(view.players.map((player) => player.handCount)).toEqual([4, 4]);
    expect(state.players["p1"]?.deck).toHaveLength(STARTER_DECK.length - 4);
    expect(state.players["p2"]?.deck).toHaveLength(STARTER_DECK.length - 4);
    expect(view.players.every((player) => player.hp === 20)).toBe(true);
    expect(view.players.every((player) => player.mana === 1)).toBe(true);
  });

  it("plays an affordable card and spends mana", () => {
    const runtime = started();
    const state = match(runtime);
    const player = state.players["p1"];
    if (!player) throw new Error("missing player");
    player.hand.push(card("scout", "test-scout"));
    player.mana = 1;

    dispatch(runtime, "tcg.playCard", { handIndex: player.hand.length - 1 });

    expect(player.mana).toBe(0);
    expect(player.board).toHaveLength(1);
    expect(player.board[0]?.instanceId).toBe("test-scout");
    expect(player.board[0]?.ready).toBe(false);
  });

  it("rejects a card that costs more than available mana", () => {
    const runtime = started();
    const state = match(runtime);
    const player = state.players["p1"];
    if (!player) throw new Error("missing player");
    player.hand = [card("titan", "test-titan")];
    player.mana = 1;

    dispatch(runtime, "tcg.playCard", { handIndex: 0 });

    expect(player.board).toHaveLength(0);
    expect(player.mana).toBe(1);
    expect(runtime.kernel.eventLog.some((record) => record.event.type === "tcg.invalid")).toBe(
      true,
    );
  });

  it("attacks the enemy hero and exhausts the attacker", () => {
    const runtime = started();
    const state = match(runtime);
    const p1 = state.players["p1"];
    const p2 = state.players["p2"];
    if (!p1 || !p2) throw new Error("missing player");
    p1.board = [card("striker", "a1")];
    p2.hp = 20;

    dispatch(runtime, "tcg.attack", { attackerId: "a1", target: "hero" });

    expect(p2.hp).toBe(16);
    expect(p1.board[0]?.ready).toBe(false);
  });

  it("kills a damaged enemy unit", () => {
    const runtime = started();
    const state = match(runtime);
    const p1 = state.players["p1"];
    const p2 = state.players["p2"];
    if (!p1 || !p2) throw new Error("missing player");
    p1.board = [card("striker", "a1")];
    const guard = card("guard", "g1");
    guard.damage = 2;
    p2.board = [guard];

    dispatch(runtime, "tcg.attack", {
      attackerId: "a1",
      target: { instanceId: "g1" },
    });

    expect(p2.board).toHaveLength(0);
    expect(p2.discard.map((entry) => entry.instanceId)).toEqual(["g1"]);
  });

  it("switches turns, draws and refreshes the new active board", () => {
    const runtime = started();
    const state = match(runtime);
    const p2 = state.players["p2"];
    if (!p2) throw new Error("missing player");
    p2.board = [card("guard", "g1", false)];

    dispatch(runtime, "tcg.endTurn");

    const view = selectTcgView(runtime.kernel.state);
    expect(view.activePlayer).toBe("p2");
    expect(view.turn).toBe(2);
    expect(p2.mana).toBe(2);
    expect(p2.hand).toHaveLength(5);
    expect(p2.deck).toHaveLength(5);
    expect(p2.board[0]?.ready).toBe(true);
  });

  it("ends the match when a hero reaches zero", () => {
    const runtime = started();
    const state = match(runtime);
    const p1 = state.players["p1"];
    const p2 = state.players["p2"];
    if (!p1 || !p2) throw new Error("missing player");
    p1.board = [card("striker", "a1")];
    p2.hp = 1;

    dispatch(runtime, "tcg.attack", { attackerId: "a1", target: "hero" });

    const view = selectTcgView(runtime.kernel.state);
    expect(view.status).toBe("ended");
    expect(view.winner).toBe("p1");
  });

  it("uses a project-provided deck", () => {
    const runtime = createTcgRuntime({
      seed: 3,
      playerDeck: ["scout", "scout", "scout", "scout", "scout", "scout"],
    });
    runtime.kernel.enqueue({ type: "tcg.start" });
    runtime.kernel.step();

    const state = match(runtime);
    expect(state.players["p1"]?.hand.map((card) => card.defId)).toEqual([
      "scout",
      "scout",
      "scout",
      "scout",
    ]);
    expect(state.players["p1"]?.deck).toHaveLength(2);
  });

  it("falls back to the starter deck for unknown cards", () => {
    const runtime = createTcgRuntime({ seed: 3, playerDeck: ["not-a-card"] });
    runtime.kernel.enqueue({ type: "tcg.start" });
    runtime.kernel.step();
    expect(match(runtime).players["p1"]?.hand).toHaveLength(4);
  });

  it("lets the AI opponent act and end its turn", () => {
    const runtime = createTcgRuntime({ seed: 3, autoOpponent: true });
    runtime.kernel.enqueue({ type: "tcg.start" });
    runtime.kernel.step();

    dispatch(runtime, "tcg.endTurn");
    for (let index = 0; index < 60; index += 1) {
      const state = match(runtime);
      if (state.status !== "playing" || state.activePlayer === "p1") break;
      runtime.kernel.step();
    }

    const view = selectTcgView(runtime.kernel.state);
    const state = match(runtime);
    expect(view.activePlayer === "p1" || view.status === "ended").toBe(true);
    expect(state.log.some((line) => line.startsWith("상대:"))).toBe(true);
  });

  it("is deterministic and replays the command log", () => {
    const first = started(9);
    const second = started(9);
    expect(first.kernel.hash()).toBe(second.kernel.hash());

    const initial = createTcgRuntime({ seed: 9 }).kernel.snapshot();
    const runtime = createTcgRuntime({ seed: 9 });
    runtime.kernel.enqueue({ type: "tcg.start" });
    runtime.kernel.step();
    dispatch(runtime, "tcg.endTurn");
    dispatch(runtime, "tcg.endTurn");

    const verification = verifyReplay(
      {
        snapshot: initial,
        commands: runtime.kernel.commandLog,
        endTick: runtime.kernel.tick,
      },
      runtime.kernel.hash(),
      { reducers: runtime.reducers },
    );
    expect(verification.ok).toBe(true);
  });
});

describe("card definitions", () => {
  it("reads and clamps card entities", () => {
    const definition = readCardDefinition({
      id: "boss",
      name: "  보스  ",
      components: {
        "tcg.card": { cost: 99, attack: -3, health: 0, text: "강력한 카드" },
      },
    });
    expect(definition).toEqual({
      id: "boss",
      name: "보스",
      cost: 10,
      attack: 0,
      health: 1,
      text: "강력한 카드",
      artAssetId: null,
      kind: "unit",
      keywords: [],
      rarity: "common",
      faction: "",
      set: "",
    });
  });

  it("groups cards into collection sets", () => {
    const definitions = collectCardDefinitions([
      {
        id: "ember",
        name: "불꽃",
        components: {
          "tcg.card": { cost: 1, attack: 1, health: 1, set: "별빛", rarity: "rare" },
        },
      },
      {
        id: "frost",
        name: "서리",
        components: {
          "tcg.card": { cost: 2, attack: 2, health: 2, set: "별빛", rarity: "common" },
        },
      },
    ]);
    const sets = collectCardSets(definitions);
    const starlight = sets.find((entry) => entry.name === "별빛");
    expect(starlight?.count).toBe(2);
    expect(starlight?.rarities.rare).toBe(1);
    expect(starlight?.rarities.common).toBe(1);
    expect(sets.find((entry) => entry.name === DEFAULT_CARD_SET)?.count).toBe(4);
  });

  it("falls back to safe defaults without a component", () => {
    const definition = readCardDefinition({ id: "plain", name: "" });
    expect(definition.name).toBe("plain");
    expect(definition.cost).toBe(1);
    expect(definition.attack).toBe(1);
    expect(definition.health).toBe(1);
  });

  it("overrides starters by id without mutating them", () => {
    const definitions = collectCardDefinitions([
      {
        id: "scout",
        name: "정찰병+",
        components: {
          "tcg.card": { cost: 2, attack: 3, health: 2, text: "" },
        },
      },
      {
        id: "boss",
        name: "보스",
        components: {
          "tcg.card": { cost: 4, attack: 6, health: 6, text: "" },
        },
      },
    ]);
    expect(definitions["scout"]?.name).toBe("정찰병+");
    expect(definitions["boss"]?.attack).toBe(6);
    expect(definitions["guard"]).toEqual(STARTER_CARDS["guard"]);
    expect(STARTER_CARDS["scout"]?.name).toBe("정찰병");
  });

  it("uses project definitions for a custom deck", () => {
    const definitions = collectCardDefinitions([
      {
        id: "boss",
        name: "보스",
        components: {
          "tcg.card": { cost: 1, attack: 5, health: 5, text: "" },
        },
      },
    ]);
    const runtime = createTcgRuntime({
      seed: 1,
      definitions,
      playerDeck: Array.from({ length: 10 }, () => "boss"),
    });
    runtime.kernel.enqueue({ type: "tcg.start" });
    runtime.kernel.step();
    const resource = getTcgResource(runtime.kernel.state);
    expect(resource.definitions["boss"]?.attack).toBe(5);
    expect(resource.decks.playerDeck).toEqual(Array.from({ length: 10 }, () => "boss"));
    const view = selectTcgView(runtime.kernel.state);
    expect(view.players.every((player) => player.handCount === 4)).toBe(true);
  });
});

describe("balance simulation", () => {
  it("is deterministic and accounts for every game", () => {
    const first = simulateTcgGames({ games: 12, seed: 7 });
    const second = simulateTcgGames({ games: 12, seed: 7 });
    expect(first).toEqual(second);
    expect(first.games).toBe(12);
    expect(first.playerWins + first.opponentWins + first.draws).toBe(12);
    expect(first.averageTurns).toBeGreaterThan(0);
    expect(Object.keys(first.cardPlays).length).toBeGreaterThan(0);
  });

  it("supports custom decks and definitions", () => {
    const definitions = collectCardDefinitions([
      {
        id: "rock",
        name: "바위",
        components: {
          "tcg.card": { cost: 1, attack: 0, health: 9, text: "" },
        },
      },
    ]);
    const report = simulateTcgGames({
      games: 3,
      seed: 2,
      definitions,
      playerDeck: Array.from({ length: 10 }, () => "rock"),
      opponentDeck: Array.from({ length: 10 }, () => "rock"),
    });
    expect(report.games).toBe(3);
    expect(report.cardPlays["rock"]).toBeGreaterThan(0);
  });
});

describe("card balance guide", () => {
  it("rates the starter cards as reasonable", () => {
    const assessments = assessCards(STARTER_CARDS);
    expect(assessments).toHaveLength(4);
    expect(assessments.every((card) => card.verdict === "ok")).toBe(true);
  });

  it("flags clearly over- and under-statted cards", () => {
    const over = assessCard({
      id: "over",
      name: "과함",
      cost: 1,
      attack: 10,
      health: 10,
      text: "",
    });
    expect(over.verdict).toBe("over");
    expect(over.delta).toBeGreaterThan(0);

    const under = assessCard({
      id: "under",
      name: "부족",
      cost: 5,
      attack: 0,
      health: 1,
      text: "",
    });
    expect(under.verdict).toBe("under");
    expect(under.delta).toBeLessThan(0);
  });

  it("marks spells as outside the stat score", () => {
    expect(assessCard(STARTER_SPELL).verdict).toBe("spell");
  });

  it("warns that text effects are not scored", () => {
    const assessment = assessCard({
      id: "text",
      name: "텍스트",
      cost: 2,
      attack: 2,
      health: 3,
      text: "카드를 한 장 뽑습니다.",
    });
    expect(assessment.notes.some((note) => note.includes("텍스트"))).toBe(true);
  });
});

describe("deck stats", () => {
  it("summarizes the starter deck", () => {
    const stats = analyzeDeck(STARTER_CARDS, STARTER_DECK);
    expect(stats.cards).toBe(10);
    expect(stats.unique).toBe(4);
    expect(stats.averageCost).toBe(2.1);
    expect(stats.manaCurve["1"]).toBe(4);
    expect(stats.manaCurve["2"]).toBe(3);
    expect(stats.manaCurve["3"]).toBe(2);
    expect(stats.manaCurve["5"]).toBe(1);
    expect(stats.totalAttack).toBe(25);
    expect(stats.totalHealth).toBe(37);
    expect(stats.missing).toEqual([]);
  });

  it("reports unknown deck ids", () => {
    const stats = analyzeDeck(STARTER_CARDS, ["scout", "nope"]);
    expect(stats.cards).toBe(1);
    expect(stats.missing).toEqual(["nope"]);
  });
});

describe("deck presets", () => {
  it("reads cards and preserves duplicates", () => {
    const preset = readDeckPreset({
      id: "deck-1",
      name: "  공격 덱  ",
      components: {
        "tcg.deck": { cards: ["scout", "scout", "guard", 3, "  "] },
      },
    });
    expect(preset).toEqual({
      id: "deck-1",
      name: "공격 덱",
      cards: ["scout", "scout", "guard"],
    });
  });

  it("rejects empty or missing presets", () => {
    expect(
      readDeckPreset({
        id: "deck-1",
        name: "빈 덱",
        components: { "tcg.deck": { cards: [] } },
      }),
    ).toBeNull();
    expect(readDeckPreset({ id: "x", name: "x" })).toBeNull();
  });
});

describe("deck comparison", () => {
  it("diffs duplicate counts and totals", () => {
    const comparison = compareDecks(
      STARTER_CARDS,
      ["scout", "scout", "guard"],
      ["scout", "striker", "striker"],
    );
    const scout = comparison.rows.find((row) => row.id === "scout");
    expect(scout).toMatchObject({ left: 2, right: 1, delta: -1 });
    const striker = comparison.rows.find((row) => row.id === "striker");
    expect(striker).toMatchObject({ left: 0, right: 2, delta: 2 });
    expect(comparison.left.cards).toBe(3);
    expect(comparison.right.cards).toBe(3);
  });
});

describe("deck preset documents", () => {
  it("round-trips presets", () => {
    const document = createDeckPresetDocument("  공격 덱  ", ["scout", "scout", "guard"]);
    expect(document.format).toBe("aigm-deck-preset");
    expect(document.name).toBe("공격 덱");
    expect(parseDeckPresetDocument(document)).toEqual(document);
  });

  it("rejects foreign or malformed documents", () => {
    expect(parseDeckPresetDocument({ format: "other" })).toBeNull();
    expect(
      parseDeckPresetDocument({
        format: "aigm-deck-preset",
        version: 99,
        name: "덱",
        cards: ["scout"],
      }),
    ).toBeNull();
    expect(
      parseDeckPresetDocument({
        format: "aigm-deck-preset",
        version: 1,
        name: "덱",
        cards: [],
      }),
    ).toBeNull();
  });
});

describe("deck preset bundles", () => {
  it("round-trips multiple presets", () => {
    const bundle = createDeckPresetBundle([
      { name: "공격", cards: ["scout", "striker"] },
      { name: "수비", cards: ["guard", "titan"] },
    ]);
    expect(bundle.presets).toHaveLength(2);
    expect(parseDeckPresetBundle(bundle)).toEqual(bundle);
  });

  it("rejects empty or foreign bundles", () => {
    expect(parseDeckPresetBundle({ format: "other" })).toBeNull();
    expect(
      parseDeckPresetBundle({
        format: "aigm-deck-presets",
        version: 1,
        presets: [],
      }),
    ).toBeNull();
  });
});

describe("deck preset name conflicts", () => {
  it("keeps free names and suffixes duplicates", () => {
    expect(uniqueDeckPresetName("공격", [])).toBe("공격");
    expect(uniqueDeckPresetName("공격", ["공격"])).toBe("공격 (2)");
    expect(uniqueDeckPresetName("공격", ["공격", "공격 (2)"])).toBe("공격 (3)");
  });
});

describe("deck legality and codes", () => {
  it("validates size, unknown cards and copy limits", () => {
    expect(validateDeck(STARTER_CARDS, STARTER_DECK).ok).toBe(true);
    expect(validateDeck(STARTER_CARDS, ["scout"]).ok).toBe(false);
    const tooMany = validateDeck(STARTER_CARDS, [...STARTER_DECK, "scout", "scout"]);
    expect(tooMany.errors.join(" ")).toContain("최대 4장");
    const unknown = validateDeck(STARTER_CARDS, [...STARTER_DECK.slice(1), "missing"]);
    expect(unknown.errors.join(" ")).toContain("알 수 없는 카드");
  });

  it("round-trips deck codes with a sideboard", () => {
    const code = encodeDeckCode(STARTER_DECK, "기본 덱", ["titan"]);
    const decoded = decodeDeckCode(code);
    expect(decoded.name).toBe("기본 덱");
    expect(decoded.cards).toEqual(STARTER_DECK);
    expect(decoded.sideboard).toEqual(["titan"]);
    expect(() => decodeDeckCode("nope")).toThrow(/덱 코드/);
  });

  it("validates sideboard size and combined copy limits", () => {
    expect(validateSideboard(STARTER_CARDS, ["titan"]).ok).toBe(true);
    expect(validateSideboard(STARTER_CARDS, ["missing"]).errors.join(" ")).toContain(
      "알 수 없는 카드",
    );
    const tooMany = validateSideboard(
      STARTER_CARDS,
      Array.from({ length: 16 }, () => "titan"),
    );
    expect(tooMany.errors.join(" ")).toContain("최대 15장");
    const combined = validateSideboard(STARTER_CARDS, ["titan"], {
      deck: ["titan", "titan", "titan", "titan"],
    });
    expect(combined.errors.join(" ")).toContain("합계 최대 4장");
  });
});

describe("keywords and spells", () => {
  const definitions: Record<string, CardDefinition> = {
    ...STARTER_CARDS,
    hasty: {
      id: "hasty",
      name: "돌진 유닛",
      cost: 1,
      attack: 3,
      health: 3,
      text: "돌진",
      keywords: ["rush"],
    },
    wall: {
      id: "wall",
      name: "도발 벽",
      cost: 2,
      attack: 1,
      health: 6,
      text: "도발",
      keywords: ["taunt"],
    },
    bolt: {
      id: "bolt",
      name: "번개",
      cost: 1,
      attack: 0,
      health: 1,
      text: "2 피해",
      kind: "spell",
      spell: { kind: "damage", amount: 2 },
    },
  };

  function startedCustom(): TcgRuntime {
    const runtime = createTcgRuntime({
      seed: 9,
      definitions,
      playerDeck: Array.from({ length: 10 }, () => "scout"),
      opponentDeck: Array.from({ length: 10 }, () => "scout"),
    });
    runtime.kernel.enqueue({ type: "tcg.start" });
    runtime.kernel.step();
    return runtime;
  }

  it("keeps rush units ready and resolves spells", () => {
    const runtime = startedCustom();
    const match = getTcgResource(runtime.kernel.state).match;
    const player = match.players["p1"]!;
    match.activePlayer = "p1";
    player.mana = 10;
    player.hand = [{ instanceId: "h1", defId: "hasty", damage: 0, ready: true }];
    dispatch(runtime, "tcg.playCard", { handIndex: 0 });
    expect(player.board[0]?.ready).toBe(true);

    player.mana = 10;
    player.hand = [{ instanceId: "s1", defId: "bolt", damage: 0, ready: true }];
    const opponent = match.players["p2"]!;
    const hp = opponent.hp;
    dispatch(runtime, "tcg.playCard", { handIndex: 0 });
    expect(opponent.hp).toBe(hp - 2);
    expect(player.hand).toHaveLength(0);
    expect(player.discard).toHaveLength(1);
  });

  it("blocks hero attacks while a taunt unit is alive", () => {
    const runtime = startedCustom();
    const match = getTcgResource(runtime.kernel.state).match;
    const player = match.players["p1"]!;
    const opponent = match.players["p2"]!;
    match.activePlayer = "p1";
    player.board = [{ instanceId: "a1", defId: "hasty", damage: 0, ready: true }];
    opponent.board = [{ instanceId: "w1", defId: "wall", damage: 0, ready: true }];
    const hp = opponent.hp;
    dispatch(runtime, "tcg.attack", { attackerId: "a1", target: "hero" });
    expect(opponent.hp).toBe(hp);
    dispatch(runtime, "tcg.attack", {
      attackerId: "a1",
      target: { instanceId: "w1" },
    });
    expect(opponent.board[0]?.damage).toBe(3);
  });
});

describe("match history", () => {
  it("summarizes a finished match and normalizes stored records", () => {
    const summary = createTcgMatchSummary(
      {
        status: "ended",
        turn: 9,
        activePlayer: "p1",
        winner: "p1",
        players: [
          {
            id: "p1",
            name: "플레이어",
            hp: 7,
            mana: 0,
            maxMana: 0,
            deckCount: 0,
            handCount: 0,
            board: [],
          },
          {
            id: "p2",
            name: "AI",
            hp: 0,
            mana: 0,
            maxMana: 0,
            deckCount: 0,
            handCount: 0,
            board: [],
          },
        ],
        activeHand: [],
        log: [],
      },
      ["scout", "guard"],
      123,
      "vs-ai",
      {
        seed: 42,
        opponentDeck: ["guard"],
        autoOpponent: false,
        commands: [{ tick: 1, type: "tcg.start" }],
      },
    );
    expect(summary).toMatchObject({
      winner: "p1",
      turns: 9,
      playerHp: 7,
      opponentHp: 0,
      at: 123,
      deck: ["scout", "guard"],
      mode: "vs-ai",
      seed: 42,
      opponentDeck: ["guard"],
      autoOpponent: false,
      commands: [{ tick: 1, type: "tcg.start" }],
    });

    const stored = readTcgMatch({
      id: "match-1",
      name: "승리",
      components: {
        "tcg.match": {
          winner: "p1",
          turns: 99,
          playerHp: -5,
          opponentHp: 3,
          at: 5,
          deck: ["scout", 1],
          mode: "vs-ai",
          seed: 7,
          playerDeck: ["scout"],
          opponentDeck: ["guard"],
          autoOpponent: true,
          commands: [
            { tick: 1, type: "tcg.start" },
            { tick: 2, type: 5 },
          ],
        },
      },
    });
    expect(stored?.turns).toBe(99);
    expect(stored?.playerHp).toBe(0);
    expect(stored?.deck).toEqual(["scout"]);
    expect(stored?.seed).toBe(7);
    expect(stored?.commands).toEqual([{ tick: 1, type: "tcg.start", payload: undefined }]);
    expect(readTcgMatch({ id: "plain", name: "plain" })).toBeNull();
  });

  it("round-trips a shared match document", () => {
    const summary = createTcgMatchSummary(
      {
        status: "ended",
        turn: 4,
        activePlayer: "p1",
        winner: "p1",
        players: [
          {
            id: "p1",
            name: "플레이어",
            hp: 12,
            mana: 0,
            maxMana: 0,
            deckCount: 0,
            handCount: 0,
            board: [],
          },
          {
            id: "p2",
            name: "AI",
            hp: 0,
            mana: 0,
            maxMana: 0,
            deckCount: 0,
            handCount: 0,
            board: [],
          },
        ],
        activeHand: [],
        log: [],
      },
      ["scout"],
      1,
      "vs-ai",
      { seed: 3, commands: [{ tick: 1, type: "tcg.start" }] },
    );
    const document = createTcgMatchDocument("공유 매치", summary);
    expect(parseTcgMatchDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
    expect(parseTcgMatchDocument({ format: "other", version: 1 })).toBeNull();
  });
});
