import {
  RPG_SESSION_COMPONENT,
  createRpgRuntime,
  readRpgSession,
  selectRpgView,
  snapshotRpgView,
  type RpgSessionSnapshot,
  type RpgView,
} from "@aigm/kit-rpg";
import type { Project } from "@aigm/schema";
import { useCallback, useEffect, useRef, useState } from "react";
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
          <button type="button" className="toolbar-button primary" onClick={newBattle}>
            새 전투
          </button>
        </div>
      </div>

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
