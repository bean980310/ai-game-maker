import {
  DEFAULT_DIFFICULTY_TARGETS,
  RPG_ENEMY_COMPONENT,
  RPG_SESSION_COMPONENT,
  RPG_TIER_ORDER,
  createRpgRuntime,
  createRpgState,
  difficultyFit,
  enemyPower,
  enemyTierRank,
  normalizeDifficultyTargets,
  readRpgEnemyDefinition,
  readRpgSession,
  selectRpgView,
  simulateEnemySet,
  simulateRpgBattles,
  suggestDifficulty,
  suggestStatAdjustment,
  snapshotRpgView,
  type RpgDifficulty,
  type RpgEnemy,
  type DifficultySuggestion,
  type RpgEnemyBatchResult,
  type RpgEnemyDefinition,
  type RpgSessionSnapshot,
  type RpgSimulationResult,
  type RpgView,
} from "@aigm/kit-rpg";
import type { Project } from "@aigm/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { confirmAction } from "../lib/dialogs";

function Bar({ value, max, tone }: { value: number; max: number; tone: "hp" | "mp" }) {
  const percent = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={`stat-bar stat-bar-${tone}`}>
      <div style={{ width: `${percent}%` }} />
    </div>
  );
}

export function RpgPanel({
  project,
  onUpdate,
}: {
  project: Project;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}) {
  const kernelRef = useRef<ReturnType<typeof createRpgRuntime>["kernel"] | null>(null);
  const [view, setView] = useState<RpgView | null>(null);
  const [showSessions, setShowSessions] = useState(false);
  const [showSimulation, setShowSimulation] = useState(false);
  const [showEnemies, setShowEnemies] = useState(false);
  const [simEnemyId, setSimEnemyId] = useState("default");
  const [simBusy, setSimBusy] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchReport, setBatchReport] = useState<RpgEnemyBatchResult[] | null>(null);
  const [enemyMessage, setEnemyMessage] = useState<string | null>(null);
  const [suggestBusy, setSuggestBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<Record<string, DifficultySuggestion>>({});
  const [simReport, setSimReport] = useState<RpgSimulationResult | null>(null);
  const [showTargets, setShowTargets] = useState(false);

  const targets = useMemo(
    () => normalizeDifficultyTargets(project.settings.kits.rpg.difficultyTargets),
    [project.settings.kits.rpg.difficultyTargets],
  );

  const publish = useCallback(() => {
    const kernel = kernelRef.current;
    if (kernel) setView(selectRpgView(kernel.state));
  }, []);

  const newBattle = useCallback(() => {
    const { kernel } = createRpgRuntime({ seed: Math.floor(Math.random() * 1_000_000) });
    kernelRef.current = kernel;
    kernel.enqueue({ type: "rpg.start" });
    kernel.step();
    publish();
  }, [publish]);

  useEffect(() => {
    newBattle();
  }, [newBattle]);

  const sessions = project.entities
    .filter((entity) => entity.kind === "rpg.session")
    .map((entity) => ({ entity, snapshot: readRpgSession(entity) }))
    .filter(
      (
        entry,
      ): entry is {
        entity: (typeof project.entities)[number];
        snapshot: RpgSessionSnapshot;
      } => entry.snapshot !== null,
    );

  const enemies = project.entities
    .filter((entity) => entity.kind === "rpg.enemy")
    .map((entity) => ({ entity, enemy: readRpgEnemyDefinition(entity) }))
    .filter(
      (
        entry,
      ): entry is {
        entity: (typeof project.entities)[number];
        enemy: RpgEnemyDefinition;
      } => entry.enemy !== null,
    );

  const curve = batchReport
    ? [...batchReport].sort(
        (left, right) =>
          enemyTierRank(left.enemy.tier) - enemyTierRank(right.enemy.tier) ||
          enemyPower(left.enemy) - enemyPower(right.enemy),
      )
    : [];
  const maxPower = Math.max(1, ...curve.map((entry) => enemyPower(entry.enemy)));

  const selectedSimEnemy = enemies.find((entry) => entry.entity.id === simEnemyId)?.enemy;

  const runSimulation = () => {
    setSimBusy(true);
    setTimeout(() => {
      try {
        setSimReport(
          simulateRpgBattles({
            games: 200,
            seed: 20260101,
            enemy: selectedSimEnemy,
          }),
        );
      } finally {
        setSimBusy(false);
      }
    }, 20);
  };

  const suggestTier = (
    entity: (typeof project.entities)[number],
    enemy: RpgEnemyDefinition,
  ) => {
    const suggestion = suggestDifficulty(enemy, { games: 40, seed: 20260101, targets });
    setSuggestions((current) => ({ ...current, [entity.id]: suggestion }));
    setEnemyMessage(
      `${enemy.name}: ${suggestion.tier} 추천 · 승률 ${suggestion.winRate}% · 평균 ${suggestion.averageTurns}턴`,
    );
  };

  const suggestAll = () => {
    if (enemies.length === 0) return;
    setSuggestBusy(true);
    setTimeout(() => {
      try {
        const updates = enemies.map(({ entity, enemy }) => ({
          entityId: entity.id,
          suggestion: suggestDifficulty(enemy, { games: 20, seed: 20260101, targets }),
        }));
        setSuggestions((current) => {
          const next = { ...current };
          for (const update of updates) {
            next[update.entityId] = update.suggestion;
          }
          return next;
        });
        setEnemyMessage(`${updates.length}개 적 난이도를 제안했습니다.`);
      } finally {
        setSuggestBusy(false);
      }
    }, 20);
  };

  const runEnemyBatch = () => {
    if (enemies.length === 0) return;
    setBatchBusy(true);
    setTimeout(() => {
      try {
        setBatchReport(
          simulateEnemySet(
            enemies.map((entry) => entry.enemy),
            { games: 100, seed: 20260101 },
          ),
        );
      } finally {
        setBatchBusy(false);
      }
    }, 20);
  };

  const updateTarget = (tier: RpgDifficulty, patch: Partial<{ min: number; max: number }>) => {
    onUpdate((draft) => {
      const current = normalizeDifficultyTargets(draft.settings.kits.rpg.difficultyTargets);
      const merged = { ...current[tier], ...patch };
      const min = Math.max(0, Math.min(100, Math.round(merged.min)));
      const max = Math.max(0, Math.min(100, Math.round(merged.max)));
      current[tier] = { min: Math.min(min, max), max: Math.max(min, max) };
      draft.settings.kits.rpg.difficultyTargets = current;
    }, `rpg:targets:${tier}`);
  };

  const resetTargets = () => {
    onUpdate((draft) => {
      draft.settings.kits.rpg.difficultyTargets = normalizeDifficultyTargets(
        DEFAULT_DIFFICULTY_TARGETS,
      );
    }, "rpg:targets:reset");
  };

  const addEnemy = () => {
    onUpdate((draft) => {
      let index = 1;
      while (draft.entities.some((entity) => entity.id === `enemy-${index}`)) {
        index += 1;
      }
      draft.entities.push({
        id: `enemy-${index}`,
        kind: "rpg.enemy",
        name: "새 적",
        tags: [],
        components: {
          [RPG_ENEMY_COMPONENT]: {
            hp: 20,
            maxHp: 20,
            attack: 5,
            defense: 1,
            xp: 10,
            tier: "normal",
            group: "",
          },
        },
      });
    }, "rpg:enemy:add");
  };

  const updateEnemy = (
    entity: (typeof project.entities)[number],
    patch: Partial<RpgEnemyDefinition>,
  ) => {
    onUpdate((draft) => {
      const target = draft.entities.find((candidate) => candidate.id === entity.id);
      if (!target) return;
      const current = readRpgEnemyDefinition(target);
      if (!current) return;
      const next = { ...current, ...patch };
      target.components[RPG_ENEMY_COMPONENT] = {
        hp: next.hp,
        maxHp: next.maxHp,
        attack: next.attack,
        defense: next.defense,
        xp: next.xp,
        tier: next.tier,
        group: next.group,
      };
    }, `rpg:${entity.id}:enemy`);
  };

  const renameEnemy = (entity: (typeof project.entities)[number], name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onUpdate((draft) => {
      const target = draft.entities.find((candidate) => candidate.id === entity.id);
      if (target) target.name = trimmed;
    }, `rpg:${entity.id}:name`);
  };

  const deleteEnemy = async (entity: (typeof project.entities)[number]) => {
    if (!(await confirmAction(`"${entity.name}" 적을 삭제할까요?`))) return;
    onUpdate((draft) => {
      draft.entities = draft.entities.filter((candidate) => candidate.id !== entity.id);
    }, `rpg:${entity.id}:delete`);
  };

  const startBattleWith = useCallback(
    (enemy: RpgEnemy) => {
      const base = createRpgState();
      const session: RpgSessionSnapshot = {
        status: "battle",
        turn: 1,
        player: base.player,
        enemy,
        inventory: base.inventory,
        log: [`${enemy.name}와의 전투 시작`],
      };
      const { kernel } = createRpgRuntime({
        seed: Math.floor(Math.random() * 1_000_000),
        session,
      });
      kernelRef.current = kernel;
      publish();
      setShowEnemies(false);
    },
    [publish],
  );

  const saveSession = () => {
    if (!view) return;
    const stamp = new Date().toLocaleString("ko-KR");
    const snapshot = snapshotRpgView(view);
    onUpdate((draft) => {
      let index = 1;
      while (draft.entities.some((entity) => entity.id === `rpg-session-${index}`)) {
        index += 1;
      }
      draft.entities.push({
        id: `rpg-session-${index}`,
        kind: "rpg.session",
        name: `RPG 세션 ${stamp}`,
        tags: [],
        components: { [RPG_SESSION_COMPONENT]: snapshot },
      });
    }, "rpg:session:save");
    setShowSessions(true);
  };

  const loadSession = useCallback(
    (snapshot: RpgSessionSnapshot) => {
      const { kernel } = createRpgRuntime({
        seed: Math.floor(Math.random() * 1_000_000),
        session: snapshot,
      });
      kernelRef.current = kernel;
      publish();
      setShowSessions(false);
    },
    [publish],
  );

  const renameSession = (id: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onUpdate((draft) => {
      const entity = draft.entities.find((candidate) => candidate.id === id);
      if (entity) entity.name = trimmed;
    }, `rpg:${id}:name`);
  };

  const deleteSession = async (id: string, name: string) => {
    if (!(await confirmAction(`"${name}" 저장 세션을 삭제할까요?`))) return;
    onUpdate((draft) => {
      draft.entities = draft.entities.filter((entity) => entity.id !== id);
    }, `rpg:${id}:delete`);
  };

  const dispatch = (type: string, payload?: unknown) => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    kernel.enqueue({ type, payload });
    kernel.step();
    publish();
  };

  if (!view) return <div className="sheet-panel">RPG 초기화 중…</div>;

  const inBattle = view.status === "battle";

  return (
    <div className="sheet-panel">
      <div className="panel-head">
        <div>
          <h2>RPG 데모</h2>
          <p className="panel-sub">
            kit.rpg · {view.status} · turn {view.turn}
          </p>
        </div>
        <div className="tcg-head-actions">
          <button
            type="button"
            className="toolbar-button"
            onClick={saveSession}
            disabled={!view}
          >
            세션 저장
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowSessions((open) => !open)}
          >
            불러오기 ({sessions.length})
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowEnemies((open) => !open)}
          >
            적 편집 ({enemies.length})
          </button>
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowSimulation((open) => !open)}
          >
            밸런스
          </button>
          <button type="button" className="toolbar-button primary" onClick={newBattle}>
            새 전투
          </button>
        </div>
      </div>

      {showEnemies && (
        <section className="enemy-editor">
          <div className="deck-editor-head">
            <h4>
              적 편집 <span className="count">{enemies.length}</span>
            </h4>
            <div className="campaign-add">
              <button
                type="button"
                className="toolbar-button"
                disabled={enemies.length === 0 || suggestBusy}
                onClick={suggestAll}
              >
                {suggestBusy ? "제안 중…" : "전체 제안"}
              </button>
              <button
                type="button"
                className="toolbar-button"
                disabled={enemies.length === 0 || batchBusy}
                onClick={runEnemyBatch}
              >
                {batchBusy ? "계산 중…" : "전체 시뮬레이션"}
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setShowTargets((open) => !open)}
              >
                목표 구간
              </button>
              <button type="button" className="toolbar-button" onClick={addEnemy}>
                새 적
              </button>
            </div>
          </div>
          {showTargets && (
            <div className="difficulty-targets">
              <div className="difficulty-targets-head">
                <span className="card-note">난이도별 목표 승률 구간</span>
                <button type="button" className="ghost-button" onClick={resetTargets}>
                  기본값
                </button>
              </div>
              <div className="difficulty-targets-grid">
                {RPG_TIER_ORDER.map((tier) => (
                  <label key={tier} className={`difficulty-target tier-${tier}`}>
                    <span>{tier}</span>
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      max={100}
                      aria-label={`${tier} 최소 승률`}
                      value={targets[tier].min}
                      onChange={(event) =>
                        updateTarget(tier, { min: Number(event.target.value) || 0 })
                      }
                    />
                    <span>–</span>
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      max={100}
                      aria-label={`${tier} 최대 승률`}
                      value={targets[tier].max}
                      onChange={(event) =>
                        updateTarget(tier, { max: Number(event.target.value) || 0 })
                      }
                    />
                    <span>%</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          {enemyMessage && <p className="card-note">{enemyMessage}</p>}
          {enemies.length === 0 ? (
            <p className="card-note">
              커스텀 적을 만들어 전투와 밸런스 시뮬레이션에 사용할 수 있습니다.
            </p>
          ) : (
            <div className="enemy-list">
              {enemies.map(({ entity, enemy }) => (
                <div key={entity.id} className="enemy-row">
                  <input
                    key={`${entity.id}:name`}
                    className="text-input enemy-name"
                    defaultValue={entity.name}
                    onBlur={(event) => renameEnemy(entity, event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                  <label>
                    HP
                    <input
                      className="text-input"
                      type="number"
                      min={1}
                      max={9999}
                      value={enemy.maxHp}
                      onChange={(event) => {
                        const maxHp = Math.max(1, Number(event.target.value) || 1);
                        updateEnemy(entity, { maxHp, hp: maxHp });
                      }}
                    />
                  </label>
                  <label>
                    공격
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      max={999}
                      value={enemy.attack}
                      onChange={(event) =>
                        updateEnemy(entity, {
                          attack: Math.max(0, Number(event.target.value) || 0),
                        })
                      }
                    />
                  </label>
                  <label>
                    방어
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      max={999}
                      value={enemy.defense}
                      onChange={(event) =>
                        updateEnemy(entity, {
                          defense: Math.max(0, Number(event.target.value) || 0),
                        })
                      }
                    />
                  </label>
                  <label>
                    XP
                    <input
                      className="text-input"
                      type="number"
                      min={0}
                      max={100000}
                      value={enemy.xp}
                      onChange={(event) =>
                        updateEnemy(entity, {
                          xp: Math.max(0, Number(event.target.value) || 0),
                        })
                      }
                    />
                  </label>
                  <input
                    className="text-input enemy-group"
                    defaultValue={enemy.group}
                    placeholder="그룹"
                    onBlur={(event) => updateEnemy(entity, { group: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                  <select
                    className="select-input enemy-tier"
                    aria-label={`${enemy.name} 난이도`}
                    value={enemy.tier}
                    onChange={(event) =>
                      updateEnemy(entity, {
                        tier: event.target.value as RpgDifficulty,
                      })
                    }
                  >
                    <option value="easy">easy</option>
                    <option value="normal">normal</option>
                    <option value="hard">hard</option>
                    <option value="boss">boss</option>
                  </select>
                  <span className={`tag tier-${enemy.tier}`}>{enemy.tier}</span>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => suggestTier(entity, enemy)}
                  >
                    제안
                  </button>
                  {suggestions[entity.id] && (
                    <span className="suggestion-note" title={suggestions[entity.id]?.reason}>
                      {suggestions[entity.id]?.winRate}% ·{" "}
                      {suggestions[entity.id]?.averageTurns}t
                    </span>
                  )}
                  {suggestions[entity.id] && suggestions[entity.id]?.tier !== enemy.tier && (
                    <>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => {
                          const suggestion = suggestions[entity.id];
                          if (!suggestion) return;
                          updateEnemy(entity, { tier: suggestion.tier });
                          setEnemyMessage(`${enemy.name}: ${suggestion.tier} tier 적용`);
                        }}
                      >
                        tier 적용
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => {
                          const suggestion = suggestions[entity.id];
                          if (!suggestion) return;
                          const adjustment = suggestStatAdjustment(
                            enemy,
                            enemy.tier,
                            suggestion.tier,
                          );
                          updateEnemy(entity, adjustment);
                          setEnemyMessage(`${enemy.name}: ${adjustment.reason} 스탯으로 조정`);
                        }}
                      >
                        스탯 조정
                      </button>
                    </>
                  )}
                  <div className="session-actions">
                    <button
                      type="button"
                      className="toolbar-button"
                      onClick={() => startBattleWith(enemy)}
                    >
                      전투
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => void deleteEnemy(entity)}
                    >
                      삭제
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {batchReport && batchReport.length > 0 && (
            <table className="batch-table">
              <thead>
                <tr>
                  <th>그룹</th>
                  <th>적</th>
                  <th>난이도</th>
                  <th>승률</th>
                  <th>목표</th>
                  <th>상태</th>
                  <th>평균 턴</th>
                </tr>
              </thead>
              <tbody>
                {[...batchReport]
                  .sort(
                    (left, right) =>
                      (left.enemy.group ?? "").localeCompare(right.enemy.group ?? "") ||
                      left.enemy.name.localeCompare(right.enemy.name),
                  )
                  .map(({ enemy, result }) => {
                    const winRate = (result.wins / result.games) * 100;
                    const fit = difficultyFit(
                      (enemy.tier ?? "normal") as RpgDifficulty,
                      winRate,
                      targets,
                    );
                    const fitLabel =
                      fit.status === "too-easy"
                        ? "너무 쉬움"
                        : fit.status === "too-hard"
                          ? "너무 어려움"
                          : "적정";
                    return (
                      <tr key={enemy.id}>
                        <td>{enemy.group || "—"}</td>
                        <td>{enemy.name}</td>
                        <td>{enemy.tier ?? "normal"}</td>
                        <td>{winRate.toFixed(1)}%</td>
                        <td>
                          {fit.min}–{fit.max}%
                        </td>
                        <td className={`fit-${fit.status}`}>{fitLabel}</td>
                        <td>{result.averageTurns}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          )}
          {curve.length > 0 && (
            <div className="difficulty-curve">
              <h5>난이도 커브</h5>
              {curve.map(({ enemy, result }) => {
                const power = enemyPower(enemy);
                return (
                  <div key={enemy.id} className="curve-row">
                    <span className="curve-name">{enemy.name}</span>
                    <div className="curve-track">
                      <div
                        className={`curve-fill tier-${enemy.tier ?? "normal"}`}
                        style={{ width: `${(power / maxPower) * 100}%` }}
                      />
                    </div>
                    <span className="curve-meta">
                      power {power} · 승률 {((result.wins / result.games) * 100).toFixed(0)}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {showSimulation && (
        <section className="sim-panel">
          <div className="deck-editor-head">
            <h4>
              전투 시뮬레이션 <span className="count">200 battles</span>
            </h4>
            <div className="campaign-add">
              <select
                className="select-input"
                value={simEnemyId}
                onChange={(event) => setSimEnemyId(event.target.value)}
              >
                <option value="default">기본 슬라임</option>
                {enemies.map(({ entity, enemy }) => (
                  <option key={entity.id} value={entity.id}>
                    {enemy.group ? `${enemy.group} · ` : ""}
                    {enemy.name} [{enemy.tier}]
                  </option>
                ))}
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
                  <strong>{((simReport.wins / simReport.games) * 100).toFixed(1)}%</strong>
                  승률
                </span>
                <span>
                  <strong>{simReport.losses}</strong>
                  패배
                </span>
                <span>
                  <strong>{simReport.timeouts}</strong>
                  시간 초과
                </span>
                <span>
                  <strong>{simReport.averageTurns}</strong>
                  평균 턴
                </span>
                <span>
                  <strong>{simReport.averageHpPercent}%</strong>
                  승리 시 평균 HP
                </span>
                <span>
                  <strong>
                    {simReport.skillsUsed}/{simReport.itemsUsed}
                  </strong>
                  스킬/아이템
                </span>
              </div>
              <p className="inspector-hint">
                HP가 40% 이하일 때 물약을, MP가 충분하면 강타를 쓰는 그리디 전략으로 현재 기본
                적과 싸웁니다. 같은 시드는 항상 같은 결과를 냅니다.
              </p>
            </>
          ) : (
            <p className="card-note">
              그리디 AI로 기본 전투 200판을 결정론적으로 시뮬레이션합니다.
            </p>
          )}
        </section>
      )}

      {showSessions && (
        <section className="session-list">
          <div className="deck-editor-head">
            <h4>
              저장된 전투 <span className="count">{sessions.length}</span>
            </h4>
          </div>
          {sessions.length === 0 ? (
            <p className="card-note">
              `세션 저장`으로 현재 전투 상태(플레이어/적/인벤토리/로그)를 저장하세요.
            </p>
          ) : (
            <ul>
              {sessions.map(({ entity, snapshot }) => (
                <li key={entity.id}>
                  <div>
                    <input
                      key={`${entity.id}:name`}
                      className="text-input session-name"
                      defaultValue={entity.name}
                      onBlur={(event) => renameSession(entity.id, event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") event.currentTarget.blur();
                      }}
                    />
                    <span>
                      {snapshot.status} · turn {snapshot.turn} · HP {snapshot.player.hp}/
                      {snapshot.player.maxHp} · 적 {snapshot.enemy.hp}/{snapshot.enemy.maxHp}
                    </span>
                  </div>
                  <div className="session-actions">
                    <button
                      type="button"
                      className="toolbar-button"
                      onClick={() => loadSession(snapshot)}
                    >
                      불러오기
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => void deleteSession(entity.id, entity.name)}
                    >
                      삭제
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {view.status === "victory" && <p className="tcg-winner">승리! XP를 획득했습니다.</p>}
      {view.status === "defeat" && (
        <p className="tcg-winner">패배… 새 전투로 다시 도전하세요.</p>
      )}

      <div className="sheet-grid">
        <section className="sheet-card">
          <h4>
            플레이어 <span className="count">Lv.{view.player.level}</span>
          </h4>
          <div className="sheet-vitals">
            <span>
              HP {view.player.hp}/{view.player.maxHp}
            </span>
            <span>
              MP {view.player.mp}/{view.player.maxMp}
            </span>
          </div>
          <Bar value={view.player.hp} max={view.player.maxHp} tone="hp" />
          <Bar value={view.player.mp} max={view.player.maxMp} tone="mp" />
          <div className="stat-row">
            <span>ATK {view.player.attack}</span>
            <span>DEF {view.player.defense}</span>
            <span>
              XP {view.player.xp}/{view.player.xpNext}
            </span>
          </div>
          <h4>아이템</h4>
          <div className="inline-controls">
            {view.inventory.map((item, index) => (
              <button
                key={item.id}
                type="button"
                className="toolbar-button"
                disabled={!inBattle}
                onClick={() => dispatch("rpg.useItem", { index })}
              >
                {item.name} (+{item.heal})
              </button>
            ))}
            {view.inventory.length === 0 && <span className="cell-muted">아이템 없음</span>}
          </div>
        </section>

        <section className="sheet-card">
          <h4>
            적 <span className="count">{view.enemy.name}</span>
          </h4>
          <div className="sheet-vitals">
            <span>
              HP {view.enemy.hp}/{view.enemy.maxHp}
            </span>
            <span>XP {view.enemy.xp}</span>
          </div>
          <Bar value={view.enemy.hp} max={view.enemy.maxHp} tone="hp" />
          <div className="stat-row">
            <span>ATK {view.enemy.attack}</span>
            <span>DEF {view.enemy.defense}</span>
          </div>
          <div className="inline-controls">
            <button
              type="button"
              className="toolbar-button primary"
              disabled={!inBattle}
              onClick={() => dispatch("rpg.attack")}
            >
              공격
            </button>
            <button
              type="button"
              className="toolbar-button"
              disabled={!inBattle || view.player.mp < 3}
              onClick={() => dispatch("rpg.useSkill")}
            >
              강타 (MP 3)
            </button>
          </div>
        </section>
      </div>

      <div className="tcg-log">
        {view.log.slice(-10).map((line, index) => (
          <p key={`${index}-${line}`}>{line}</p>
        ))}
      </div>
    </div>
  );
}
