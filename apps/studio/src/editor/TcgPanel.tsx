import {
  TCG_DECK_COMPONENT,
  TCG_MATCH_COMPONENT,
  analyzeDeck,
  collectCardDefinitions,
  compareDecks,
  createTcgMatchSummary,
  decodeDeckCode,
  encodeDeckCode,
  readDeckPreset,
  readTcgMatch,
  validateDeck,
  validateSideboard,
  createTcgRuntime,
  getTcgResource,
  selectTcgHand,
  selectTcgView,
  uniqueDeckPresetName,
  simulateTcgGames,
  type TcgCardView,
  type TcgDeckPreset,
  type TcgSimulationResult,
  type TcgView,
} from "@aigm/kit-tcg";
import type { Project } from "@aigm/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { CardArt } from "../components/CardArt";
import {
  deleteConflictProfile,
  loadActiveConflictProfile,
  loadConflictProfiles,
  loadConflictResolution,
  saveConflictProfile,
  saveConflictResolution,
  setActiveConflictProfile,
  type DeckConflictProfile,
} from "../lib/deckImportPrefs";
import { confirmAction } from "../lib/dialogs";
import { exportDeckBundle, exportDeckPreset, importDeckPresets } from "../lib/deckSharing";
import { exportTcgMatch, importTcgMatch } from "../lib/matchSharing";
import { playReactionSound } from "../lib/reactionSound";
import {
  allReactionSets,
  deleteCustomReactionSet,
  loadReactionSetId,
  reactionSetFor,
  saveCustomReactionSet,
  saveReactionSetId,
  updateCustomReactionSet,
} from "../lib/reactionSets";
import {
  createOnlineRoom,
  joinOnlineRoom,
  pollOnlineEvents,
  sendOnlineEvent,
  type OnlineRoom,
} from "../lib/tcgOnline";
import { TcgCardEditor } from "./TcgCardEditor";

type Target = "hero" | { instanceId: string };

const STATUS_LABEL: Record<TcgView["status"], string> = {
  idle: "idle",
  playing: "playing",
  ended: "ended",
};

export function TcgPanel({
  project,
  root,
  onUpdate,
}: {
  project: Project;
  root: string;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}) {
  const kernelRef = useRef<ReturnType<typeof createTcgRuntime>["kernel"] | null>(null);
  const [view, setView] = useState<TcgView | null>(null);
  const [attacker, setAttacker] = useState<string | null>(null);
  const [autoOpponent, setAutoOpponent] = useState(true);
  const [showDeck, setShowDeck] = useState(false);
  const [sideboardPick, setSideboardPick] = useState("");
  const [showCards, setShowCards] = useState(false);
  const [showSimulation, setShowSimulation] = useState(false);
  const [showMatches, setShowMatches] = useState(false);
  const [matchMessage, setMatchMessage] = useState<string | null>(null);
  const [replayActive, setReplayActive] = useState(false);
  const [replayMessage, setReplayMessage] = useState<string | null>(null);
  const recordedMatchRef = useRef(false);
  const seedRef = useRef(1);
  const replayRef = useRef<{
    commands: { tick: number; type: string; payload?: unknown }[];
    index: number;
    autoOpponent: boolean;
  } | null>(null);
  const [showOnline, setShowOnline] = useState(false);
  const [online, setOnline] = useState<OnlineRoom | null>(null);
  const [onlineName, setOnlineName] = useState("플레이어");
  const [onlineRoomInput, setOnlineRoomInput] = useState("");
  const [onlineMessage, setOnlineMessage] = useState<string | null>(null);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineHand, setOnlineHand] = useState<TcgCardView[]>([]);
  const [chatText, setChatText] = useState("");
  const [chatLog, setChatLog] = useState<{ name: string; text: string; at: number }[]>([]);
  const [reactions, setReactions] = useState<{ name: string; emoji: string; at: number }[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<
    { id: number; emoji: string; name: string; left: number }[]
  >([]);
  const [reactionSoundEnabled, setReactionSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem("aigm.tcg.reaction-sound.v1") !== "off";
    } catch {
      return true;
    }
  });
  const [reactionVolume, setReactionVolume] = useState(() => {
    try {
      const stored = localStorage.getItem("aigm.tcg.reaction-volume.v1");
      if (stored === null) return 0.6;
      const raw = Number(stored);
      return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0.6;
    } catch {
      return 0.6;
    }
  });
  const [reactionSets, setReactionSets] = useState(() => allReactionSets());
  const [reactionSetId, setReactionSetId] = useState(() => loadReactionSetId());
  const [customSetName, setCustomSetName] = useState("");
  const [customSetEmojis, setCustomSetEmojis] = useState("");
  const [editingCustomSetId, setEditingCustomSetId] = useState<string | null>(null);
  const [reactionSetMessage, setReactionSetMessage] = useState<string | null>(null);
  const reactionSet = reactionSetFor(reactionSetId, reactionSets);
  const reactionIdRef = useRef(0);
  const reactionSoundRef = useRef(reactionSoundEnabled);
  const reactionVolumeRef = useRef(reactionVolume);
  const onlineRef = useRef<OnlineRoom | null>(null);
  const onlineSinceRef = useRef(0);
  const applyOnlineEventRef = useRef<(event: Record<string, unknown>) => void>(() => {});
  const [simGames, setSimGames] = useState(200);
  const [simBusy, setSimBusy] = useState(false);
  const [simReport, setSimReport] = useState<TcgSimulationResult | null>(null);
  const [presetName, setPresetName] = useState("");
  const [presetError, setPresetError] = useState<string | null>(null);
  const [compareLeft, setCompareLeft] = useState("current");
  const [compareRight, setCompareRight] = useState("current");
  const [presetMessage, setPresetMessage] = useState<string | null>(null);
  const [deckCodeInput, setDeckCodeInput] = useState("");
  const [deckCodeMessage, setDeckCodeMessage] = useState<string | null>(null);
  const [pendingPresets, setPendingPresets] = useState<
    { name: string; cards: string[] }[] | null
  >(null);
  const [pendingSelected, setPendingSelected] = useState<Set<number>>(new Set());
  const [pendingResolutions, setPendingResolutions] = useState<
    Record<number, "skip" | "rename" | "overwrite">
  >({});
  const [conflictProfiles, setConflictProfiles] = useState<DeckConflictProfile[]>(() =>
    loadConflictProfiles(),
  );
  const [activeProfileId, setActiveProfileId] = useState(() => loadActiveConflictProfile().id);
  const [profileName, setProfileName] = useState("");

  const deck = project.settings.kits.tcg.playerDeck;
  const deckRef = useRef(deck);
  useEffect(() => {
    deckRef.current = deck;
  }, [deck]);

  const definitions = useMemo(
    () => collectCardDefinitions(project.entities.filter((entity) => entity.kind === "card")),
    [project.entities],
  );
  const definitionsRef = useRef(definitions);
  useEffect(() => {
    definitionsRef.current = definitions;
  }, [definitions]);

  const sideboard = project.settings.kits.tcg.sideboard;
  const deckStats = useMemo(() => analyzeDeck(definitions, deck), [definitions, deck]);
  const deckValidation = useMemo(() => validateDeck(definitions, deck), [definitions, deck]);
  const sideboardValidation = useMemo(
    () => validateSideboard(definitions, sideboard, { deck }),
    [definitions, sideboard, deck],
  );
  const deckCode = useMemo(
    () => encodeDeckCode(deck, project.meta.name, sideboard),
    [deck, project.meta.name, sideboard],
  );
  const curveMax = Math.max(1, ...Object.values(deckStats.manaCurve));

  const presets = project.entities
    .filter((entity) => entity.kind === "tcg.deck")
    .map((entity) => ({ entity, preset: readDeckPreset(entity) }))
    .filter(
      (
        entry,
      ): entry is {
        entity: (typeof project.entities)[number];
        preset: TcgDeckPreset;
      } => entry.preset !== null,
    );

  const matches = project.entities
    .filter((entity) => entity.kind === "tcg.match")
    .map((entity) => ({ entity, summary: readTcgMatch(entity) }))
    .filter(
      (
        entry,
      ): entry is {
        entity: (typeof project.entities)[number];
        summary: NonNullable<ReturnType<typeof readTcgMatch>>;
      } => entry.summary !== null,
    )
    .sort((left, right) => right.summary.at - left.summary.at);

  const savePreset = () => {
    const name = presetName.trim() || `덱 ${new Date().toLocaleString("ko-KR")}`;
    onUpdate((draft) => {
      let index = 1;
      while (draft.entities.some((entity) => entity.id === `deck-${index}`)) {
        index += 1;
      }
      draft.entities.push({
        id: `deck-${index}`,
        kind: "tcg.deck",
        name,
        tags: [],
        components: {
          [TCG_DECK_COMPONENT]: { cards: [...deckRef.current] },
        },
      });
    }, "tcg:deck:save");
    setPresetName("");
    setPresetError(null);
  };

  const importPreset = async () => {
    try {
      const documents = await importDeckPresets();
      if (documents.length === 0) return;
      const prepared = documents
        .map((document) => ({
          name: document.name,
          cards: document.cards.filter((id) => definitionsRef.current[id] !== undefined),
        }))
        .filter((document) => document.cards.length >= 5);
      if (prepared.length === 0) {
        setPresetError("가져온 프리셋에 유효한 카드가 5장 이상인 덱이 없습니다.");
        return;
      }
      setPresetError(null);
      setPendingPresets(prepared);
      setPendingSelected(new Set(prepared.map((_, index) => index)));
      const taken = new Set(presets.map((entry) => entry.preset.name));
      const defaultResolution = loadConflictResolution();
      const resolutions: Record<number, "skip" | "rename" | "overwrite"> = {};
      prepared.forEach((preset, index) => {
        if (taken.has(preset.name)) resolutions[index] = defaultResolution;
      });
      setPendingResolutions(resolutions);
      setPresetMessage(null);
    } catch (error) {
      setPresetError(error instanceof Error ? error.message : String(error));
    }
  };

  const confirmPendingImport = () => {
    if (!pendingPresets) return;
    const selected = pendingPresets
      .map((preset, index) => ({ preset, index }))
      .filter(({ index }) => pendingSelected.has(index));
    if (selected.length === 0) {
      setPresetError("가져올 프리셋을 선택하세요.");
      return;
    }

    const taken = new Set(presets.map((entry) => entry.preset.name));
    const additions: {
      name: string;
      cards: string[];
      overwriteId?: string;
    }[] = [];
    for (const { preset, index } of selected) {
      const existing = presets.find((entry) => entry.preset.name === preset.name);
      if (!existing) {
        additions.push({ name: preset.name, cards: preset.cards });
        taken.add(preset.name);
        continue;
      }
      const resolution = pendingResolutions[index] ?? "rename";
      if (resolution === "skip") continue;
      if (resolution === "overwrite") {
        additions.push({
          name: preset.name,
          cards: preset.cards,
          overwriteId: existing.entity.id,
        });
        continue;
      }
      const name = uniqueDeckPresetName(preset.name, [...taken]);
      taken.add(name);
      additions.push({ name, cards: preset.cards });
    }
    if (additions.length === 0) {
      setPresetError("가져올 프리셋이 없습니다.");
      return;
    }

    onUpdate((draft) => {
      let counter = 1;
      const nextId = () => {
        while (draft.entities.some((entity) => entity.id === `deck-${counter}`)) {
          counter += 1;
        }
        return `deck-${counter++}`;
      };
      for (const addition of additions) {
        if (addition.overwriteId) {
          const target = draft.entities.find((entity) => entity.id === addition.overwriteId);
          if (target) {
            target.name = addition.name;
            target.components[TCG_DECK_COMPONENT] = {
              cards: addition.cards,
            };
            continue;
          }
        }
        draft.entities.push({
          id: nextId(),
          kind: "tcg.deck",
          name: addition.name,
          tags: ["imported"],
          components: {
            [TCG_DECK_COMPONENT]: { cards: addition.cards },
          },
        });
      }
    }, "tcg:deck:import");
    setPresetMessage(`${additions.length}개 프리셋을 가져왔습니다.`);
    setPendingPresets(null);
    setPendingSelected(new Set());
    setPendingResolutions({});
  };

  const exportAllPresets = async () => {
    try {
      const path = await exportDeckBundle(presets.map((entry) => entry.preset));
      if (path) setPresetMessage(`저장됨: ${path}`);
    } catch (error) {
      setPresetError(error instanceof Error ? error.message : String(error));
    }
  };

  const sharePreset = async (preset: TcgDeckPreset) => {
    try {
      const path = await exportDeckPreset(preset.name, preset.cards);
      if (path) setPresetMessage(`저장됨: ${path}`);
    } catch (error) {
      setPresetError(error instanceof Error ? error.message : String(error));
    }
  };

  const applyPreset = (preset: TcgDeckPreset) => {
    const valid = preset.cards.filter((id) => definitionsRef.current[id] !== undefined);
    if (valid.length < 5) {
      setPresetError("프리셋에 유효한 카드가 5장 미만입니다.");
      return;
    }
    setPresetError(null);
    onUpdate((draft) => {
      draft.settings.kits.tcg.playerDeck = valid;
    }, "tcg:deck:apply");
  };

  const deletePreset = async (entity: (typeof project.entities)[number]) => {
    if (!(await confirmAction(`"${entity.name}" 프리셋을 삭제할까요?`))) return;
    onUpdate((draft) => {
      draft.entities = draft.entities.filter((candidate) => candidate.id !== entity.id);
    }, `tcg:${entity.id}:delete`);
  };

  const addSideboard = () => {
    const id = sideboardPick || Object.keys(definitions)[0];
    if (!id) return;
    onUpdate((draft) => {
      draft.settings.kits.tcg.sideboard = [...draft.settings.kits.tcg.sideboard, id];
    }, "tcg:sideboard:add");
  };

  const removeSideboard = (index: number) => {
    onUpdate((draft) => {
      const next = [...draft.settings.kits.tcg.sideboard];
      next.splice(index, 1);
      draft.settings.kits.tcg.sideboard = next;
    }, "tcg:sideboard:remove");
  };

  const moveToDeck = (id: string) => {
    onUpdate((draft) => {
      const side = [...draft.settings.kits.tcg.sideboard];
      const index = side.indexOf(id);
      if (index < 0) return;
      side.splice(index, 1);
      draft.settings.kits.tcg.sideboard = side;
      if (draft.settings.kits.tcg.playerDeck.length < 30) {
        draft.settings.kits.tcg.playerDeck = [...draft.settings.kits.tcg.playerDeck, id];
      }
    }, "tcg:sideboard:to-deck");
  };

  const moveToSideboard = (id: string) => {
    onUpdate((draft) => {
      const nextDeck = [...draft.settings.kits.tcg.playerDeck];
      const index = nextDeck.lastIndexOf(id);
      if (index < 0 || nextDeck.length <= 1) return;
      nextDeck.splice(index, 1);
      draft.settings.kits.tcg.playerDeck = nextDeck;
      if (draft.settings.kits.tcg.sideboard.length < 15) {
        draft.settings.kits.tcg.sideboard = [...draft.settings.kits.tcg.sideboard, id];
      }
    }, "tcg:sideboard:from-deck");
  };

  const deleteMatch = async (entity: (typeof project.entities)[number]) => {
    if (!(await confirmAction(`"${entity.name}" 매치 기록을 삭제할까요?`))) return;
    onUpdate((draft) => {
      draft.entities = draft.entities.filter((candidate) => candidate.id !== entity.id);
    }, `tcg:${entity.id}:delete`);
  };

  const clearMatches = async () => {
    if (matches.length === 0) return;
    if (!(await confirmAction(`매치 기록 ${matches.length}개를 모두 삭제할까요?`))) return;
    onUpdate((draft) => {
      draft.entities = draft.entities.filter((entity) => entity.kind !== "tcg.match");
    }, "tcg:match:clear");
    setMatchMessage("매치 기록을 모두 삭제했습니다.");
  };

  const shareMatch = async (
    entity: (typeof project.entities)[number],
    summary: NonNullable<ReturnType<typeof readTcgMatch>>,
  ) => {
    try {
      const path = await exportTcgMatch(entity.name, summary);
      if (path) setMatchMessage(`저장됨: ${path}`);
    } catch (error) {
      setMatchMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const importMatch = async () => {
    try {
      const document = await importTcgMatch();
      if (!document) return;
      onUpdate((draft) => {
        let index = 1;
        while (draft.entities.some((entity) => entity.id === `match-${index}`)) {
          index += 1;
        }
        draft.entities.push({
          id: `match-${index}`,
          kind: "tcg.match",
          name: document.name,
          tags: ["imported"],
          components: { [TCG_MATCH_COMPONENT]: document.summary },
        });
      }, "tcg:match:import");
      setMatchMessage(`가져옴: ${document.name}`);
    } catch (error) {
      setMatchMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const startReplay = (summary: NonNullable<ReturnType<typeof readTcgMatch>>) => {
    if (summary.commands.length === 0) {
      setMatchMessage("이 매치에는 저장된 리플레이 명령이 없습니다.");
      return;
    }
    const { kernel } = createTcgRuntime({
      seed: summary.seed,
      autoOpponent: summary.autoOpponent,
      playerDeck: summary.playerDeck.length > 0 ? summary.playerDeck : summary.deck,
      opponentDeck: summary.opponentDeck.length > 0 ? summary.opponentDeck : summary.deck,
      definitions: definitionsRef.current,
    });
    kernelRef.current = kernel;
    replayRef.current = {
      commands: summary.commands,
      index: 0,
      autoOpponent: summary.autoOpponent,
    };
    recordedMatchRef.current = true;
    setReplayActive(true);
    setAttacker(null);
    setReplayMessage(`리플레이 0/${summary.commands.length}`);
    setView(selectTcgView(kernel.state));
  };

  const stepReplay = () => {
    const replay = replayRef.current;
    const kernel = kernelRef.current;
    if (!replay || !kernel) return;
    const command = replay.commands[replay.index];
    if (!command) return;
    kernel.enqueue({ type: command.type, payload: command.payload });
    kernel.step();
    if (replay.autoOpponent) {
      let guard = 0;
      while (guard < 200) {
        guard += 1;
        const match = getTcgResource(kernel.state).match;
        if (match.status !== "playing" || match.activePlayer === "p1") break;
        kernel.step();
      }
    }
    replay.index += 1;
    setAttacker(null);
    setView(selectTcgView(kernel.state));
    setReplayMessage(`리플레이 ${replay.index}/${replay.commands.length}`);
  };

  const exitReplay = () => {
    replayRef.current = null;
    setReplayActive(false);
    setReplayMessage(null);
    startGame(autoOpponent);
  };

  const onlineHandFor = (
    kernel: ReturnType<typeof createTcgRuntime>["kernel"],
    room: OnlineRoom,
  ) =>
    room.player === "spectator"
      ? selectTcgView(kernel.state).activeHand
      : selectTcgHand(kernel.state, room.player);

  const applyOnlineEvent = (event: Record<string, unknown>) => {
    const room = onlineRef.current;
    if (!room) return;
    if (event["type"] === "joined") {
      setOnlineMessage(`${String(event["name"] ?? event["player"] ?? "상대")} 참가`);
      return;
    }
    if (event["type"] === "start") {
      const seed = typeof event["seed"] === "number" ? event["seed"] : 1;
      const playerDeck = Array.isArray(event["playerDeck"])
        ? event["playerDeck"].filter((id): id is string => typeof id === "string")
        : deckRef.current;
      const opponentDeck = Array.isArray(event["opponentDeck"])
        ? event["opponentDeck"].filter((id): id is string => typeof id === "string")
        : playerDeck;
      const { kernel } = createTcgRuntime({
        seed,
        autoOpponent: false,
        playerDeck,
        opponentDeck,
        definitions: definitionsRef.current,
      });
      kernelRef.current = kernel;
      seedRef.current = seed;
      recordedMatchRef.current = false;
      replayRef.current = null;
      setReplayActive(false);
      kernel.enqueue({ type: "tcg.start" });
      kernel.step();
      setAttacker(null);
      setView(selectTcgView(kernel.state));
      setOnlineHand(onlineHandFor(kernel, room));
      setOnlineMessage("온라인 매치 시작");
      return;
    }
    if (event["type"] === "command") {
      const command = event["command"];
      if (typeof command !== "object" || command === null) return;
      const data = command as { type?: unknown; payload?: unknown };
      if (typeof data.type !== "string") return;
      const kernel = kernelRef.current;
      if (!kernel) return;
      kernel.enqueue({ type: data.type, payload: data.payload });
      kernel.step();
      setAttacker(null);
      setView(selectTcgView(kernel.state));
      setOnlineHand(onlineHandFor(kernel, room));
    }
  };
  useEffect(() => {
    applyOnlineEventRef.current = applyOnlineEvent;
  });

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const poll = await pollOnlineEvents(online.room, onlineSinceRef.current);
        if (cancelled) return;
        setOnline((current) => {
          if (!current) return current;
          if (JSON.stringify(current.players) === JSON.stringify(poll.players)) {
            return current;
          }
          return { ...current, players: poll.players };
        });
        for (const entry of poll.events) {
          onlineSinceRef.current = Math.max(onlineSinceRef.current, entry.id);
          if (entry.event.type === "chat") {
            const name =
              typeof entry.event["name"] === "string" ? entry.event["name"] : entry.player;
            const text = typeof entry.event["text"] === "string" ? entry.event["text"] : "";
            if (text) {
              setChatLog((current) => [
                ...current.slice(-49),
                { name, text: text.slice(0, 200), at: entry.at },
              ]);
            }
            continue;
          }
          if (entry.event.type === "reaction") {
            const name =
              typeof entry.event["name"] === "string" ? entry.event["name"] : entry.player;
            const emoji =
              typeof entry.event["emoji"] === "string" ? entry.event["emoji"].slice(0, 8) : "";
            if (emoji) {
              setReactions((current) => [...current.slice(-19), { name, emoji, at: entry.at }]);
              if (reactionSoundRef.current) playReactionSound(emoji, reactionVolumeRef.current);
              const id = (reactionIdRef.current += 1);
              setFloatingReactions((current) => [
                ...current.slice(-9),
                { id, emoji, name, left: 8 + Math.random() * 84 },
              ]);
              window.setTimeout(() => {
                setFloatingReactions((current) =>
                  current.filter((reaction) => reaction.id !== id),
                );
              }, 2600);
            }
            continue;
          }
          if (entry.player === online.player) continue;
          applyOnlineEventRef.current(entry.event);
        }
      } catch (error) {
        if (!cancelled) {
          setOnlineMessage(error instanceof Error ? error.message : String(error));
        }
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 700);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [online]);

  const hostOnline = async () => {
    setOnlineBusy(true);
    try {
      const room = await createOnlineRoom(onlineName.trim() || "플레이어");
      onlineSinceRef.current = 0;
      onlineRef.current = room;
      setOnline(room);
      setOnlineMessage(`방 ${room.room} 생성 · 상대를 기다리는 중`);
    } catch (error) {
      setOnlineMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setOnlineBusy(false);
    }
  };

  const joinOnline = async () => {
    const code = onlineRoomInput.trim().toUpperCase();
    if (!code) {
      setOnlineMessage("방 코드를 입력하세요.");
      return;
    }
    setOnlineBusy(true);
    try {
      const room = await joinOnlineRoom(code, onlineName.trim() || "플레이어");
      onlineSinceRef.current = 0;
      onlineRef.current = room;
      setOnline(room);
      setOnlineMessage(`방 ${room.room} 참가 · ${room.player}`);
    } catch (error) {
      setOnlineMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setOnlineBusy(false);
    }
  };

  const joinSpectator = async () => {
    const code = onlineRoomInput.trim().toUpperCase();
    if (!code) {
      setOnlineMessage("방 코드를 입력하세요.");
      return;
    }
    setOnlineBusy(true);
    try {
      const room = await joinOnlineRoom(code, onlineName.trim() || "관전자", "spectator");
      onlineSinceRef.current = 0;
      onlineRef.current = room;
      setOnline(room);
      setOnlineMessage(`방 ${room.room} 관전 · ${room.player}`);
    } catch (error) {
      setOnlineMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setOnlineBusy(false);
    }
  };

  const sendChat = () => {
    const room = onlineRef.current;
    const text = chatText.trim().slice(0, 200);
    if (!room || !text) return;
    setChatText("");
    void sendOnlineEvent(room.room, room.player, {
      type: "chat",
      name: onlineName.trim() || room.player,
      text,
    }).catch((error: unknown) => {
      setOnlineMessage(error instanceof Error ? error.message : String(error));
    });
  };

  const sendReaction = (emoji: string) => {
    const room = onlineRef.current;
    if (!room) return;
    void sendOnlineEvent(room.room, room.player, {
      type: "reaction",
      name: onlineName.trim() || room.player,
      emoji,
    }).catch((error: unknown) => {
      setOnlineMessage(error instanceof Error ? error.message : String(error));
    });
  };

  const startOnlineMatch = useCallback(async () => {
    if (!online || online.player !== "p1") return;
    const seed = Math.floor(Math.random() * 1_000_000);
    const { kernel } = createTcgRuntime({
      seed,
      autoOpponent: false,
      playerDeck: deckRef.current,
      definitions: definitionsRef.current,
    });
    kernelRef.current = kernel;
    seedRef.current = seed;
    recordedMatchRef.current = false;
    replayRef.current = null;
    setReplayActive(false);
    kernel.enqueue({ type: "tcg.start" });
    kernel.step();
    setAttacker(null);
    setView(selectTcgView(kernel.state));
    setOnlineHand(onlineHandFor(kernel, online));
    try {
      await sendOnlineEvent(online.room, "p1", {
        type: "start",
        seed,
        playerDeck: deckRef.current,
        opponentDeck: deckRef.current,
      });
      setOnlineMessage("온라인 매치 시작");
    } catch (error) {
      setOnlineMessage(error instanceof Error ? error.message : String(error));
    }
  }, [online]);

  const leaveOnline = () => {
    const room = onlineRef.current;
    if (room) {
      void sendOnlineEvent(room.room, room.player, { type: "leave" }).catch(() => {});
    }
    onlineRef.current = null;
    setOnline(null);
    setOnlineHand([]);
    setOnlineMessage(null);
    startGame(autoOpponent);
  };

  const pendingConflictIndexes = pendingPresets
    ? pendingPresets
        .map((preset, index) => ({ preset, index }))
        .filter(({ preset }) => presets.some((entry) => entry.preset.name === preset.name))
        .map(({ index }) => index)
    : [];

  const setAllPendingSelected = (selected: boolean) => {
    if (!pendingPresets) return;
    setPendingSelected(selected ? new Set(pendingPresets.map((_, index) => index)) : new Set());
  };

  const refreshConflictProfiles = () => {
    setConflictProfiles(loadConflictProfiles());
    setActiveProfileId(loadActiveConflictProfile().id);
  };

  const setAllResolutions = (resolution: "skip" | "rename" | "overwrite") => {
    saveConflictResolution(resolution);
    setPendingResolutions(
      Object.fromEntries(pendingConflictIndexes.map((index) => [index, resolution])),
    );
    refreshConflictProfiles();
  };

  const applyConflictProfile = (id: string) => {
    setActiveConflictProfile(id);
    const profile = loadConflictProfiles().find((entry) => entry.id === id);
    setConflictProfiles(loadConflictProfiles());
    setActiveProfileId(id);
    if (profile) {
      setPendingResolutions(
        Object.fromEntries(pendingConflictIndexes.map((index) => [index, profile.resolution])),
      );
    }
  };

  const addConflictProfile = () => {
    const name = profileName.trim();
    if (!name) {
      setPresetError("프로필 이름을 입력하세요.");
      return;
    }
    const firstIndex = pendingConflictIndexes[0];
    const resolution =
      firstIndex !== undefined
        ? (pendingResolutions[firstIndex] ?? loadConflictResolution())
        : loadConflictResolution();
    const profile = saveConflictProfile(name, resolution);
    if (!profile) return;
    setProfileName("");
    setPresetError(null);
    applyConflictProfile(profile.id);
  };

  const removeConflictProfile = () => {
    deleteConflictProfile(activeProfileId);
    const next = loadConflictProfiles();
    const active = loadActiveConflictProfile();
    setConflictProfiles(next);
    setActiveProfileId(active.id);
    setPendingResolutions(
      Object.fromEntries(pendingConflictIndexes.map((index) => [index, active.resolution])),
    );
  };

  const deckFor = (value: string): string[] => {
    if (value === "current") return deck;
    return presets.find((entry) => entry.entity.id === value)?.preset.cards ?? deck;
  };
  const comparison = compareDecks(definitions, deckFor(compareLeft), deckFor(compareRight));

  const copyDeckCode = async () => {
    try {
      if (isTauri()) {
        await writeText(deckCode);
      } else {
        await navigator.clipboard.writeText(deckCode);
      }
      setDeckCodeMessage("덱 코드를 복사했습니다.");
    } catch {
      setDeckCodeMessage("덱 코드를 복사하지 못했습니다.");
    }
  };

  const applyDeckCode = () => {
    try {
      const payload = decodeDeckCode(deckCodeInput);
      const valid = payload.cards.filter((id) => definitionsRef.current[id] !== undefined);
      if (valid.length === 0) {
        setDeckCodeMessage("덱 코드에 유효한 카드가 없습니다.");
        return;
      }
      const validSideboard = (payload.sideboard ?? []).filter(
        (id) => definitionsRef.current[id] !== undefined,
      );
      onUpdate((draft) => {
        draft.settings.kits.tcg.playerDeck = valid;
        draft.settings.kits.tcg.sideboard = validSideboard;
      }, "tcg:deck:code");
      setDeckCodeMessage(
        `${valid.length}장을 적용했습니다.${
          valid.length !== payload.cards.length
            ? ` (알 수 없는 카드 ${payload.cards.length - valid.length}장 제외)`
            : ""
        }${validSideboard.length > 0 ? ` · 사이드보드 ${validSideboard.length}장` : ""}`,
      );
      setDeckCodeInput("");
    } catch (error) {
      setDeckCodeMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const assetById = useMemo(
    () => new Map(project.assets.map((asset) => [asset.id, asset])),
    [project.assets],
  );
  const artPath = useCallback(
    (defId: string) => {
      const artId = definitions[defId]?.artAssetId;
      return artId ? assetById.get(artId)?.logicalPath : null;
    },
    [definitions, assetById],
  );

  const publish = useCallback(() => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    setView(selectTcgView(kernel.state));
    const room = onlineRef.current;
    if (room) setOnlineHand(onlineHandFor(kernel, room));
  }, []);

  const startGame = useCallback(
    (withAi: boolean) => {
      const seed = Math.floor(Math.random() * 1_000_000);
      const { kernel } = createTcgRuntime({
        seed,
        autoOpponent: withAi,
        playerDeck: deckRef.current,
        definitions: definitionsRef.current,
      });
      kernelRef.current = kernel;
      recordedMatchRef.current = false;
      seedRef.current = seed;
      replayRef.current = null;
      onlineRef.current = null;
      setOnline(null);
      setOnlineHand([]);
      setReplayActive(false);
      setReplayMessage(null);
      kernel.enqueue({ type: "tcg.start" });
      kernel.step();
      setAttacker(null);
      publish();
    },
    [publish],
  );

  useEffect(() => {
    startGame(true);
  }, [startGame]);

  useEffect(() => {
    onlineRef.current = online;
  }, [online]);

  useEffect(() => {
    reactionSoundRef.current = reactionSoundEnabled;
  }, [reactionSoundEnabled]);

  useEffect(() => {
    reactionVolumeRef.current = reactionVolume;
  }, [reactionVolume]);

  useEffect(() => {
    if (!view || view.status !== "ended" || recordedMatchRef.current) return;
    if (onlineRef.current?.player === "spectator") return;
    recordedMatchRef.current = true;
    const kernel = kernelRef.current;
    const commands = (kernel?.commandLog ?? [])
      .filter((record) => record.source === "external")
      .map((record) => ({
        tick: record.tick,
        type: record.command.type,
        payload: record.command.payload,
      }));
    const isOnline = onlineRef.current !== null;
    const summary = createTcgMatchSummary(
      view,
      deckRef.current,
      Date.now(),
      isOnline ? "online" : autoOpponent ? "vs-ai" : "hotseat",
      {
        seed: seedRef.current,
        opponentDeck: deckRef.current,
        autoOpponent: isOnline ? false : autoOpponent,
        commands,
      },
    );
    const resultLabel = summary.winner === "p1" ? "승리" : summary.winner ? "패배" : "무승부";
    onUpdate((draft) => {
      let index = 1;
      while (draft.entities.some((entity) => entity.id === `match-${index}`)) {
        index += 1;
      }
      draft.entities.push({
        id: `match-${index}`,
        kind: "tcg.match",
        name: `${resultLabel} · ${summary.turns}턴`,
        tags: [],
        components: { [TCG_MATCH_COMPONENT]: summary },
      });
    }, "tcg:match:record");
    setMatchMessage(`매치 기록 저장됨 · ${resultLabel} · ${summary.turns}턴`);
  }, [view, onUpdate, autoOpponent]);

  const dispatch = (type: string, payload?: unknown) => {
    if (replayActive) return;
    const kernel = kernelRef.current;
    if (!kernel) return;
    const room = onlineRef.current;
    if (room && selectTcgView(kernel.state).activePlayer !== room.player) return;
    kernel.enqueue({ type, payload });
    kernel.step();
    setAttacker(null);
    publish();
    if (room) {
      void sendOnlineEvent(room.room, room.player, {
        type: "command",
        command: { type, payload },
      }).catch((error: unknown) => {
        setOnlineMessage(error instanceof Error ? error.message : String(error));
      });
    }
  };

  const attack = (target: Target) => {
    if (!attacker) return;
    dispatch("tcg.attack", { attackerId: attacker, target });
  };

  const endTurn = () => {
    if (onlineRef.current) {
      dispatch("tcg.endTurn");
      return;
    }
    const kernel = kernelRef.current;
    if (!kernel) return;
    kernel.enqueue({ type: "tcg.endTurn" });
    kernel.step();
    if (autoOpponent) {
      let guard = 0;
      while (guard < 200) {
        guard += 1;
        const state = getTcgResource(kernel.state).match;
        if (state.status !== "playing" || state.activePlayer === "p1") break;
        kernel.step();
      }
    }
    setAttacker(null);
    publish();
  };

  const runSimulation = () => {
    setSimBusy(true);
    setTimeout(() => {
      try {
        setSimReport(
          simulateTcgGames({
            games: simGames,
            seed: 20260101,
            playerDeck: deckRef.current,
            definitions: definitionsRef.current,
          }),
        );
      } finally {
        setSimBusy(false);
      }
    }, 20);
  };

  const toggleAi = (enabled: boolean) => {
    setAutoOpponent(enabled);
    startGame(enabled);
  };

  if (!view) {
    return <div className="tcg-panel">TCG 초기화 중…</div>;
  }

  const activePlayer = view.players.find((player) => player.id === view.activePlayer);
  const activeMana = activePlayer?.mana ?? 0;
  const opponent = view.players.find((player) => player.id !== view.activePlayer);
  const enemyTaunts = opponent?.board.filter((card) => card.keywords.includes("taunt")) ?? [];
  const hand = online && online.player !== "spectator" ? onlineHand : view.activeHand;
  const onlineCanAct =
    !online || (online.player !== "spectator" && view.activePlayer === online.player);

  const spellLabel = (card: TcgCardView): string => {
    if (!card.spell) return "";
    const suffix =
      card.spell.kind === "damage"
        ? `영웅 ${card.spell.amount} 피해`
        : card.spell.kind === "heal"
          ? `영웅 +${card.spell.amount}`
          : `${card.spell.amount} 드로우`;
    return suffix;
  };

  return (
    <div className="tcg-panel">
      <div className="tcg-reaction-layer" aria-hidden="true">
        {floatingReactions.map((reaction) => (
          <span
            key={reaction.id}
            className="tcg-floating-reaction"
            style={{ left: `${reaction.left}%` }}
            title={reaction.name}
          >
            {reaction.emoji}
          </span>
        ))}
      </div>
      <div className="panel-head">
        <div>
          <h2>TCG 데모</h2>
          <p className="panel-sub">
            kit.tcg · turn {view.turn} · active {view.activePlayer} ·{" "}
            {STATUS_LABEL[view.status]}
          </p>
        </div>
        <div className="tcg-head-actions">
          <label className="tcg-toggle" title="새 게임에도 적용됩니다">
            <input
              type="checkbox"
              checked={autoOpponent}
              onChange={(event) => toggleAi(event.target.checked)}
            />
            AI 상대
          </label>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowDeck((open) => !open)}
          >
            덱 편집 ({deck.length})
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowCards((open) => !open)}
          >
            카드 편집 ({Object.keys(definitions).length})
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowSimulation((open) => !open)}
          >
            밸런스
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowMatches((open) => !open)}
          >
            매치 기록 ({matches.length})
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowOnline((open) => !open)}
          >
            온라인
          </button>
          <button
            type="button"
            className="toolbar-button primary"
            disabled={!deckValidation.ok}
            onClick={() => startGame(autoOpponent)}
          >
            새 게임
          </button>
        </div>
      </div>

      {replayActive && (
        <div className="campaign-add replay-bar">
          <span className="card-note">{replayMessage}</span>
          <button type="button" className="toolbar-button" onClick={stepReplay}>
            다음
          </button>
          <button type="button" className="ghost-button" onClick={exitReplay}>
            리플레이 종료
          </button>
        </div>
      )}

      {showOnline && (
        <section className="online-panel">
          <div className="deck-editor-head">
            <h4>온라인 대전</h4>
            {online && (
              <button type="button" className="ghost-button" onClick={leaveOnline}>
                나가기
              </button>
            )}
          </div>
          {!online ? (
            <div className="campaign-add">
              <input
                className="text-input"
                aria-label="온라인 닉네임"
                placeholder="닉네임"
                value={onlineName}
                onChange={(event) => setOnlineName(event.target.value)}
              />
              <button
                type="button"
                className="toolbar-button"
                disabled={onlineBusy}
                onClick={() => void hostOnline()}
              >
                방 만들기
              </button>
              <input
                className="text-input"
                aria-label="방 코드"
                placeholder="방 코드"
                value={onlineRoomInput}
                onChange={(event) => setOnlineRoomInput(event.target.value)}
              />
              <button
                type="button"
                className="ghost-button"
                disabled={onlineBusy}
                onClick={() => void joinOnline()}
              >
                참가
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={onlineBusy}
                onClick={() => void joinSpectator()}
              >
                관전
              </button>
            </div>
          ) : (
            <div className="campaign-add">
              <code className="online-room-code">{online.room}</code>
              <span className="card-note">
                {online.player === "spectator" ? "관전자" : online.player} ·{" "}
                {Object.values(online.players).join(" vs ")}
              </span>
              {online.player === "p1" && (
                <button
                  type="button"
                  className="toolbar-button"
                  disabled={!online.players.p2}
                  onClick={() => void startOnlineMatch()}
                >
                  온라인 시작
                </button>
              )}
            </div>
          )}
          <label className="tcg-toggle">
            <input
              type="checkbox"
              checked={reactionSoundEnabled}
              onChange={(event) => {
                const enabled = event.target.checked;
                setReactionSoundEnabled(enabled);
                try {
                  localStorage.setItem("aigm.tcg.reaction-sound.v1", enabled ? "on" : "off");
                } catch {
                  // Ignore quota/private mode.
                }
              }}
            />
            리액션 사운드
          </label>
          <label className="tcg-toggle tcg-reaction-volume">
            <span>리액션 볼륨</span>
            <input
              type="range"
              aria-label="리액션 볼륨"
              min={0}
              max={1}
              step={0.05}
              value={reactionVolume}
              disabled={!reactionSoundEnabled}
              onChange={(event) => {
                const volume = Number(event.target.value);
                setReactionVolume(volume);
                try {
                  localStorage.setItem("aigm.tcg.reaction-volume.v1", String(volume));
                } catch {
                  // Ignore quota/private mode.
                }
              }}
            />
            <span>{Math.round(reactionVolume * 100)}%</span>
          </label>
          <label className="tcg-toggle">
            <span>리액션 이모지 세트</span>
            <select
              className="select-input"
              aria-label="리액션 이모지 세트"
              value={reactionSetId}
              onChange={(event) => {
                const id = event.target.value;
                setReactionSetId(id);
                saveReactionSetId(id);
                setEditingCustomSetId(null);
              }}
            >
              {reactionSets.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name}
                </option>
              ))}
            </select>
            <span className="card-note" aria-hidden="true">
              {reactionSet.emojis.join(" ")}
            </span>
          </label>
          <div className="campaign-add">
            <input
              className="text-input"
              aria-label="사용자 세트 이름"
              placeholder="세트 이름"
              value={customSetName}
              onChange={(event) => setCustomSetName(event.target.value)}
            />
            <input
              className="text-input"
              aria-label="사용자 세트 이모지"
              placeholder="예: 🐱 🐶 🐼"
              value={customSetEmojis}
              onChange={(event) => setCustomSetEmojis(event.target.value)}
            />
            <button
              type="button"
              className="ghost-button"
              disabled={!customSetName.trim() || !customSetEmojis.trim()}
              onClick={() => {
                const saved = editingCustomSetId
                  ? updateCustomReactionSet(editingCustomSetId, customSetName, customSetEmojis)
                  : saveCustomReactionSet(customSetName, customSetEmojis);
                if (!saved) return;
                setReactionSets(allReactionSets());
                setReactionSetId(saved.id);
                saveReactionSetId(saved.id);
                setCustomSetName("");
                setCustomSetEmojis("");
                setEditingCustomSetId(null);
                setReactionSetMessage(
                  `${editingCustomSetId ? "세트 수정됨" : "세트 저장됨"} · ${saved.name}`,
                );
              }}
            >
              {editingCustomSetId ? "세트 수정" : "세트 저장"}
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={reactionSet.builtin === true}
              onClick={() => {
                setEditingCustomSetId(reactionSet.id);
                setCustomSetName(reactionSet.name);
                setCustomSetEmojis(reactionSet.emojis.join(" "));
                setReactionSetMessage(null);
              }}
            >
              세트 편집
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={reactionSet.builtin === true}
              onClick={() => {
                deleteCustomReactionSet(reactionSet.id);
                const nextSets = allReactionSets();
                setReactionSets(nextSets);
                setReactionSetId("classic");
                saveReactionSetId("classic");
                if (editingCustomSetId === reactionSet.id) {
                  setEditingCustomSetId(null);
                  setCustomSetName("");
                  setCustomSetEmojis("");
                }
                setReactionSetMessage(`세트 삭제됨 · ${reactionSet.name}`);
              }}
            >
              세트 삭제
            </button>
          </div>
          {reactionSetMessage && <p className="card-note">{reactionSetMessage}</p>}
          {onlineMessage && <p className="card-note">{onlineMessage}</p>}
          {online && (
            <div className="online-chat">
              <ul className="online-chat-log">
                {chatLog.slice(-8).map((entry, index) => (
                  <li key={`${entry.at}:${index}`}>
                    <strong>{entry.name}</strong>
                    <span>{entry.text}</span>
                  </li>
                ))}
              </ul>
              <div className="campaign-add">
                <input
                  className="text-input"
                  aria-label="관전 채팅"
                  placeholder="채팅"
                  value={chatText}
                  onChange={(event) => setChatText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") sendChat();
                  }}
                />
                <button type="button" className="ghost-button" onClick={sendChat}>
                  보내기
                </button>
              </div>
              <div className="online-reactions">
                {reactionSet.emojis.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className="ghost-button"
                    aria-label={`리액션 ${emoji}`}
                    onClick={() => sendReaction(emoji)}
                  >
                    {emoji}
                  </button>
                ))}
                <span className="card-note">
                  {reactions
                    .slice(-6)
                    .map((reaction) => `${reaction.name} ${reaction.emoji}`)
                    .join(" · ")}
                </span>
              </div>
            </div>
          )}
        </section>
      )}

      {view.status === "ended" && (
        <p className="tcg-winner">게임 종료 — 승자: {view.winner ?? "?"}</p>
      )}

      {showMatches && (
        <section className="match-history">
          <div className="deck-editor-head">
            <h4>
              매치 기록 <span className="count">{matches.length}</span>
            </h4>
            <div className="campaign-add">
              <button type="button" className="ghost-button" onClick={() => void importMatch()}>
                매치 가져오기
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={matches.length === 0}
                onClick={() => void clearMatches()}
              >
                기록 지우기
              </button>
            </div>
          </div>
          {matchMessage && <p className="card-note">{matchMessage}</p>}
          {matches.length === 0 ? (
            <p className="card-note">아직 완료된 매치가 없습니다.</p>
          ) : (
            <ul className="manifest-list">
              {matches.map(({ entity, summary }) => {
                const resultLabel =
                  summary.winner === "p1" ? "승리" : summary.winner ? "패배" : "무승부";
                return (
                  <li key={entity.id}>
                    <strong>{resultLabel}</strong>
                    <span>
                      {summary.turns}턴 · HP {summary.playerHp}:{summary.opponentHp} ·{" "}
                      {summary.mode === "vs-ai"
                        ? "AI"
                        : summary.mode === "online"
                          ? "온라인"
                          : "핫시트"}{" "}
                      ·{" "}
                      {new Date(summary.at).toLocaleString("ko-KR", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <div className="manifest-actions">
                      <button
                        type="button"
                        className="ghost-button"
                        disabled={summary.commands.length === 0}
                        onClick={() => startReplay(summary)}
                      >
                        리플레이
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => void shareMatch(entity, summary)}
                      >
                        공유
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => void deleteMatch(entity)}
                      >
                        삭제
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <div className="tcg-board">
        {view.players.map((player) => {
          const isActive = player.id === view.activePlayer;
          return (
            <section key={player.id} className={`tcg-player${isActive ? " active" : ""}`}>
              <header>
                <strong>{player.name}</strong>
                <span>
                  HP {player.hp} · MANA {player.mana}/{player.maxMana} · DECK {player.deckCount}{" "}
                  · HAND {player.handCount}
                </span>
              </header>
              <div className="tcg-units">
                {player.board.map((card) => {
                  const canSelect =
                    !replayActive &&
                    onlineCanAct &&
                    isActive &&
                    card.ready &&
                    view.status === "playing";
                  const canTarget =
                    !replayActive &&
                    onlineCanAct &&
                    !isActive &&
                    attacker !== null &&
                    (enemyTaunts.length === 0 || card.keywords.includes("taunt"));
                  const selected = attacker === card.instanceId;
                  return (
                    <button
                      key={card.instanceId}
                      type="button"
                      className={`tcg-card${card.ready ? " ready" : ""}${selected ? " selected" : ""}${canTarget ? " targetable" : ""}`}
                      disabled={!canSelect && !canTarget}
                      onClick={() => {
                        if (canTarget) {
                          attack({ instanceId: card.instanceId });
                        } else if (canSelect) {
                          setAttacker(selected ? null : card.instanceId);
                        }
                      }}
                    >
                      <CardArt
                        root={root}
                        logicalPath={artPath(card.defId)}
                        className="card-art-board"
                      />
                      <span className="tcg-card-cost">{card.cost}</span>
                      <span className="tcg-card-name">{card.name}</span>
                      <span className="tcg-card-stats">
                        {card.attack}/{card.remainingHealth}
                      </span>
                      {card.keywords.includes("taunt") && (
                        <span className="tcg-keyword">도발</span>
                      )}
                      {card.keywords.includes("rush") && (
                        <span className="tcg-keyword">돌진</span>
                      )}
                    </button>
                  );
                })}
                {player.board.length === 0 && <span className="tcg-empty">보드 비어 있음</span>}
              </div>
            </section>
          );
        })}
      </div>

      <section className="tcg-hand">
        <h4>
          핸드 <span className="count">{hand.length}</span>
        </h4>
        <div className="tcg-hand-cards">
          {hand.map((card, index) => (
            <div key={card.instanceId} className="tcg-hand-card">
              <CardArt
                root={root}
                logicalPath={artPath(card.defId)}
                className="card-art-hand"
              />
              <div className="tcg-hand-card-head">
                <strong>{card.name}</strong>
                <span>{card.cost}</span>
              </div>
              <p>
                {card.kind === "spell" ? spellLabel(card) : `${card.attack}/${card.health}`}
              </p>
              <p className="tcg-card-text">{card.text}</p>
              <button
                type="button"
                className="toolbar-button"
                disabled={!onlineCanAct || card.cost > activeMana || view.status !== "playing"}
                onClick={() => dispatch("tcg.playCard", { handIndex: index })}
              >
                내기
              </button>
            </div>
          ))}
          {hand.length === 0 && <span className="tcg-empty">핸드 비어 있음</span>}
        </div>
      </section>

      <div className="tcg-actions">
        {attacker ? (
          <>
            <span className="tcg-selected">공격자 선택됨</span>
            <button
              type="button"
              className="toolbar-button primary"
              disabled={replayActive || !onlineCanAct || enemyTaunts.length > 0}
              title={enemyTaunts.length > 0 ? "도발 유닛을 먼저 공격해야 합니다." : undefined}
              onClick={() => attack("hero")}
            >
              적 영웅 공격
            </button>
            <button type="button" className="toolbar-button" onClick={() => setAttacker(null)}>
              취소
            </button>
          </>
        ) : (
          <span className="inspector-hint">
            {enemyTaunts.length > 0
              ? "도발 유닛을 먼저 공격해야 합니다."
              : "준비된 유닛을 선택한 뒤 적 유닛 또는 영웅을 공격하세요."}
          </span>
        )}
        <span className="tcg-spacer" />
        <button
          type="button"
          className="toolbar-button"
          disabled={replayActive || !onlineCanAct || view.status !== "playing"}
          onClick={endTurn}
        >
          턴 종료
        </button>
      </div>

      {showSimulation && (
        <section className="sim-panel">
          <div className="deck-editor-head">
            <h4>
              밸런스 시뮬레이션 <span className="count">greedy AI vs AI</span>
            </h4>
            <div className="campaign-add">
              <select
                className="select-input"
                value={simGames}
                onChange={(event) => setSimGames(Number(event.target.value))}
              >
                <option value={100}>100 games</option>
                <option value={200}>200 games</option>
                <option value={500}>500 games</option>
              </select>
              <button
                type="button"
                className="toolbar-button primary"
                disabled={simBusy}
                onClick={runSimulation}
              >
                {simBusy ? "계산 중…" : "실행"}
              </button>
            </div>
          </div>

          {simReport ? (
            <>
              <div className="sim-stats">
                <span>
                  <strong>
                    {((simReport.playerWins / simReport.games) * 100).toFixed(1)}%
                  </strong>
                  플레이어 승
                </span>
                <span>
                  <strong>
                    {((simReport.opponentWins / simReport.games) * 100).toFixed(1)}%
                  </strong>
                  상대 승
                </span>
                <span>
                  <strong>{simReport.draws}</strong>
                  무승부
                </span>
                <span>
                  <strong>{simReport.averageTurns}</strong>
                  평균 턴
                </span>
                <span>
                  <strong>{simReport.timeouts}</strong>
                  시간 초과
                </span>
              </div>
              <div className="sim-cards">
                {Object.entries(simReport.cardPlays)
                  .sort((left, right) => right[1] - left[1])
                  .slice(0, 5)
                  .map(([id, count]) => (
                    <span key={id}>
                      {definitions[id]?.name ?? id}
                      <code>{count}</code>
                    </span>
                  ))}
              </div>
              <p className="inspector-hint">
                같은 시드에서 항상 같은 결과가 나옵니다. 실제 밸런스 판단에는 승률 외에 카드별
                사용률과 평균 턴을 함께 보세요.
              </p>
            </>
          ) : (
            <p className="card-note">
              그리디 AI끼리 {simGames}판을 결정론적으로 시뮬레이션합니다.
            </p>
          )}
        </section>
      )}

      {showCards && (
        <TcgCardEditor
          project={project}
          definitions={definitions}
          deck={deck}
          root={root}
          assets={project.assets}
          onUpdate={onUpdate}
        />
      )}

      {showDeck && (
        <section className="deck-editor">
          <div className="deck-editor-head">
            <h4>
              플레이어 덱 <span className="count">{deck.length} cards</span>
            </h4>
            <button
              type="button"
              className="toolbar-button"
              disabled={!deckValidation.ok}
              onClick={() => startGame(autoOpponent)}
            >
              적용 후 새 게임
            </button>
          </div>
          <div className={`deck-legality ${deckValidation.ok ? "ok" : "bad"}`}>
            <strong>{deckValidation.ok ? "덱 합법" : "덱 오류"}</strong>
            {deckValidation.errors.length > 0 && (
              <span>{deckValidation.errors.join(" · ")}</span>
            )}
            {deckValidation.warnings.length > 0 && (
              <span>{deckValidation.warnings.join(" · ")}</span>
            )}
          </div>
          <div className="deck-code">
            <input
              className="text-input"
              readOnly
              aria-label="덱 코드"
              value={deckCode}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button type="button" className="ghost-button" onClick={() => void copyDeckCode()}>
              코드 복사
            </button>
            <input
              className="text-input"
              aria-label="덱 코드 입력"
              placeholder="덱 코드 붙여넣기"
              value={deckCodeInput}
              onChange={(event) => setDeckCodeInput(event.target.value)}
            />
            <button
              type="button"
              className="ghost-button"
              disabled={!deckCodeInput.trim()}
              onClick={applyDeckCode}
            >
              코드 적용
            </button>
          </div>
          {deckCodeMessage && <p className="card-note">{deckCodeMessage}</p>}
          <div className="deck-stats">
            <span>
              <strong>{deckStats.cards}</strong> cards
            </span>
            <span>
              <strong>{deckStats.unique}</strong> unique
            </span>
            <span>
              <strong>{deckStats.averageCost}</strong> avg cost
            </span>
            <span>
              <strong>
                {deckStats.averageAttack}/{deckStats.averageHealth}
              </strong>{" "}
              avg atk/hp
            </span>
            <span>
              <strong>{sideboard.length}</strong> sideboard
            </span>
          </div>
          <div className="mana-curve" aria-label="마나 커브">
            {["0", "1", "2", "3", "4", "5", "6", "7+"].map((key) => {
              const count = deckStats.manaCurve[key] ?? 0;
              return (
                <div key={key} className="curve-col" title={`${key} cost: ${count}`}>
                  <div
                    className="curve-bar"
                    style={{ height: `${(count / curveMax) * 100}%` }}
                  />
                  <span>{key}</span>
                </div>
              );
            })}
          </div>
          {deckStats.missing.length > 0 && (
            <p className="generation-error">
              덱에 없는 카드 id가 있습니다: {deckStats.missing.join(", ")}
            </p>
          )}
          <div className="deck-grid">
            {Object.values(definitions).map((definition) => {
              const count = deck.filter((id) => id === definition.id).length;
              return (
                <div key={definition.id} className="deck-card-row">
                  <div>
                    <strong>{definition.name}</strong>
                    <span>
                      {definition.cost} · {definition.attack}/{definition.health}
                    </span>
                  </div>
                  <div className="deck-stepper">
                    <button
                      type="button"
                      className="icon-button"
                      disabled={count === 0}
                      onClick={() => {
                        const index = deck.lastIndexOf(definition.id);
                        if (index < 0) return;
                        const next = [...deck];
                        next.splice(index, 1);
                        if (next.length === 0) return;
                        onUpdate((draft) => {
                          draft.settings.kits.tcg.playerDeck = next;
                        });
                      }}
                    >
                      −
                    </button>
                    <code>{count}</code>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() =>
                        onUpdate((draft) => {
                          draft.settings.kits.tcg.playerDeck = [...deck, definition.id];
                        })
                      }
                    >
                      +
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      title="사이드보드로 1장 이동"
                      disabled={count === 0}
                      onClick={() => moveToSideboard(definition.id)}
                    >
                      SB
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="sideboard-editor">
            <div className="deck-editor-head">
              <h4>
                사이드보드 <span className="count">{sideboard.length}/15</span>
              </h4>
              <div className="campaign-add">
                <select
                  className="select-input"
                  aria-label="사이드보드 카드"
                  value={sideboardPick || Object.keys(definitions)[0] || ""}
                  onChange={(event) => setSideboardPick(event.target.value)}
                >
                  {Object.values(definitions).map((definition) => (
                    <option key={definition.id} value={definition.id}>
                      {definition.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="toolbar-button"
                  disabled={sideboard.length >= 15}
                  onClick={addSideboard}
                >
                  추가
                </button>
              </div>
            </div>
            {sideboardValidation.errors.length > 0 && (
              <p className="generation-error">{sideboardValidation.errors.join(" · ")}</p>
            )}
            {sideboard.length === 0 ? (
              <p className="card-note">
                사이드보드는 매치 사이에 덱과 교환할 카드입니다(최대 15장).
              </p>
            ) : (
              <ul className="sideboard-list">
                {sideboard.map((id, index) => (
                  <li key={`${id}:${index}`}>
                    <strong>{definitions[id]?.name ?? id}</strong>
                    <div className="manifest-actions">
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => moveToDeck(id)}
                      >
                        덱으로
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => removeSideboard(index)}
                      >
                        제거
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="deck-presets">
            <div className="deck-editor-head">
              <h4>
                덱 프리셋 <span className="count">{presets.length}</span>
              </h4>
              <div className="campaign-add">
                <input
                  className="text-input preset-name"
                  value={presetName}
                  placeholder="프리셋 이름"
                  onChange={(event) => setPresetName(event.target.value)}
                />
                <button type="button" className="toolbar-button" onClick={savePreset}>
                  프리셋 저장
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => void importPreset()}
                >
                  가져오기
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  disabled={presets.length === 0}
                  onClick={() => void exportAllPresets()}
                >
                  전체 내보내기
                </button>
              </div>
            </div>
            {presetError && <p className="generation-error">{presetError}</p>}
            {presetMessage && <p className="card-note">{presetMessage}</p>}
            {pendingPresets && (
              <div className="preset-preview">
                <div className="deck-editor-head">
                  <h4>가져오기 미리보기</h4>
                  <div className="campaign-add">
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => setAllPendingSelected(true)}
                    >
                      모두 선택
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => setAllPendingSelected(false)}
                    >
                      선택 해제
                    </button>
                    {pendingConflictIndexes.length > 0 && (
                      <>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => setAllResolutions("rename")}
                        >
                          충돌 모두 이름 변경
                        </button>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => setAllResolutions("overwrite")}
                        >
                          충돌 모두 덮어쓰기
                        </button>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => setAllResolutions("skip")}
                        >
                          충돌 모두 건너뛰기
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        setPendingPresets(null);
                        setPendingSelected(new Set());
                        setPendingResolutions({});
                      }}
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      className="toolbar-button"
                      onClick={confirmPendingImport}
                    >
                      선택 가져오기
                    </button>
                  </div>
                </div>
                {pendingConflictIndexes.length > 0 && (
                  <div className="campaign-add conflict-profiles">
                    <span className="card-note">충돌 규칙 프로필</span>
                    <select
                      className="select-input"
                      aria-label="충돌 규칙 프로필"
                      value={activeProfileId}
                      onChange={(event) => applyConflictProfile(event.target.value)}
                    >
                      {conflictProfiles.map((profile) => (
                        <option key={profile.id} value={profile.id}>
                          {profile.name} ({profile.resolution})
                        </option>
                      ))}
                    </select>
                    <input
                      className="text-input preset-name"
                      placeholder="새 프로필 이름"
                      value={profileName}
                      onChange={(event) => setProfileName(event.target.value)}
                    />
                    <button type="button" className="ghost-button" onClick={addConflictProfile}>
                      프로필 추가
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      disabled={conflictProfiles.length <= 1}
                      onClick={removeConflictProfile}
                    >
                      프로필 삭제
                    </button>
                  </div>
                )}
                <ul className="preset-preview-list">
                  {pendingPresets.map((preset, index) => {
                    const conflict = presets.some((entry) => entry.preset.name === preset.name);
                    return (
                      <li key={`${preset.name}:${index}`}>
                        <label>
                          <input
                            type="checkbox"
                            checked={pendingSelected.has(index)}
                            onChange={() =>
                              setPendingSelected((current) => {
                                const next = new Set(current);
                                if (next.has(index)) next.delete(index);
                                else next.add(index);
                                return next;
                              })
                            }
                          />
                          <strong>{preset.name}</strong>
                          <span>{preset.cards.length} cards</span>
                          {conflict ? (
                            <select
                              className="select-input"
                              aria-label={`${preset.name} 충돌 처리`}
                              value={pendingResolutions[index] ?? "rename"}
                              onChange={(event) => {
                                const value = event.target.value as
                                  "skip" | "rename" | "overwrite";
                                saveConflictResolution(value);
                                refreshConflictProfiles();
                                setPendingResolutions((current) => ({
                                  ...current,
                                  [index]: value,
                                }));
                              }}
                            >
                              <option value="rename">이름 바꾸기</option>
                              <option value="overwrite">덮어쓰기</option>
                              <option value="skip">건너뛰기</option>
                            </select>
                          ) : (
                            <span className="tag">새 덱</span>
                          )}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {presets.length === 0 ? (
              <p className="card-note">
                현재 덱을 이름으로 저장해 두면 다른 덱 구성과 비교할 수 있습니다.
              </p>
            ) : (
              <ul className="preset-list">
                {presets.map(({ entity, preset }) => (
                  <li key={entity.id}>
                    <div>
                      <strong>{preset.name}</strong>
                      <span>{preset.cards.length} cards</span>
                    </div>
                    <div className="session-actions">
                      <button
                        type="button"
                        className="toolbar-button"
                        onClick={() => applyPreset(preset)}
                      >
                        적용
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => void sharePreset(preset)}
                      >
                        공유
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => void deletePreset(entity)}
                      >
                        삭제
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {presets.length > 0 && (
            <div className="deck-compare">
              <div className="deck-editor-head">
                <h4>프리셋 비교</h4>
                <div className="campaign-add">
                  <select
                    className="select-input"
                    aria-label="비교 A"
                    value={compareLeft}
                    onChange={(event) => setCompareLeft(event.target.value)}
                  >
                    <option value="current">현재 덱</option>
                    {presets.map(({ entity, preset }) => (
                      <option key={entity.id} value={entity.id}>
                        {preset.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select-input"
                    aria-label="비교 B"
                    value={compareRight}
                    onChange={(event) => setCompareRight(event.target.value)}
                  >
                    <option value="current">현재 덱</option>
                    {presets.map(({ entity, preset }) => (
                      <option key={entity.id} value={entity.id}>
                        {preset.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <table className="compare-table">
                <thead>
                  <tr>
                    <th>카드</th>
                    <th>A</th>
                    <th>B</th>
                    <th>Δ</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.rows.map((row) => (
                    <tr key={row.id}>
                      <td>{row.name}</td>
                      <td>{row.left}</td>
                      <td>{row.right}</td>
                      <td className={row.delta === 0 ? "" : row.delta > 0 ? "up" : "down"}>
                        {row.delta > 0 ? `+${row.delta}` : row.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="card-note">
                A: {comparison.left.cards}장 · 평균 {comparison.left.averageCost} · B:{" "}
                {comparison.right.cards}장 · 평균 {comparison.right.averageCost}
              </p>
            </div>
          )}

          <p className="inspector-hint">
            덱은 프로젝트 설정에 저장됩니다. 최소 5장이 필요하며, AI 상대도 같은 덱을
            사용합니다.
          </p>
        </section>
      )}

      <div className="tcg-log">
        {view.log.map((line, index) => (
          <p key={`${index}-${line}`}>{line}</p>
        ))}
      </div>
    </div>
  );
}
