import {
  createTrpgRuntime,
  selectTrpgView,
  type TrpgAttribute,
  type TrpgView,
} from "@aigm/kit-trpg";
import type { Project } from "@aigm/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { TrpgCampaignEditor } from "./TrpgCampaignEditor";

const ATTRIBUTE_LABEL: Record<TrpgAttribute, string> = {
  body: "육체",
  mind: "정신",
  charm: "매력",
};

const ATTRIBUTES: TrpgAttribute[] = ["body", "mind", "charm"];

export function TrpgPanel({
  project,
  onUpdate,
}: {
  project: Project;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}) {
  const kernelRef = useRef<ReturnType<typeof createTrpgRuntime>["kernel"] | null>(null);
  const [view, setView] = useState<TrpgView | null>(null);
  const [attribute, setAttribute] = useState<TrpgAttribute>("mind");
  const [dc, setDc] = useState(12);
  const [label, setLabel] = useState("판정");
  const [item, setItem] = useState("");
  const [scene, setScene] = useState("");
  const [showCampaign, setShowCampaign] = useState(false);

  const publish = useCallback(() => {
    const kernel = kernelRef.current;
    if (kernel) setView(selectTrpgView(kernel.state));
  }, []);

  const newSession = useCallback(() => {
    const { kernel } = createTrpgRuntime({ seed: Math.floor(Math.random() * 1_000_000) });
    kernelRef.current = kernel;
    kernel.enqueue({ type: "trpg.start", payload: { name: "여행자" } });
    kernel.step();
    publish();
  }, [publish]);

  useEffect(() => {
    newSession();
  }, [newSession]);

  const dispatch = (type: string, payload?: unknown) => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    kernel.enqueue({ type, payload });
    kernel.step();
    publish();
  };

  if (!view) return <div className="sheet-panel">TRPG 초기화 중…</div>;

  const character = view.character;
  const modifier = character[attribute];

  return (
    <div className="sheet-panel">
      <div className="panel-head">
        <div>
          <h2>TRPG 데모</h2>
          <p className="panel-sub">
            kit.trpg · {view.status} · scene {view.scene}
          </p>
        </div>
        <div className="tcg-head-actions">
          <button
            type="button"
            className="toolbar-button"
            onClick={() => setShowCampaign((open) => !open)}
          >
            캠페인 편집
          </button>
          <button type="button" className="toolbar-button primary" onClick={newSession}>
            새 세션
          </button>
        </div>
      </div>

      {showCampaign && (
        <TrpgCampaignEditor
          project={project}
          onUpdate={onUpdate}
          onUseScene={(name) => {
            setScene(name);
            dispatch("trpg.setScene", { scene: name });
          }}
        />
      )}

      <div className="sheet-grid">
        <section className="sheet-card">
          <h4>
            캐릭터 <span className="count">{character.name}</span>
          </h4>
          <div className="sheet-vitals">
            <span>
              HP {character.hp}/{character.maxHp}
            </span>
            <span>XP {character.xp}</span>
          </div>
          <div className="attr-row">
            {ATTRIBUTES.map((key) => (
              <button
                key={key}
                type="button"
                className={`attr-button${attribute === key ? " active" : ""}`}
                onClick={() => setAttribute(key)}
              >
                <span>{ATTRIBUTE_LABEL[key]}</span>
                <strong>+{character[key]}</strong>
              </button>
            ))}
          </div>
          <div className="inline-controls">
            <button
              type="button"
              className="toolbar-button"
              onClick={() => dispatch("trpg.adjustHp", { amount: -1 })}
            >
              HP -1
            </button>
            <button
              type="button"
              className="toolbar-button"
              onClick={() => dispatch("trpg.adjustHp", { amount: 1 })}
            >
              HP +1
            </button>
            <button
              type="button"
              className="toolbar-button"
              onClick={() => dispatch("trpg.awardXp", { amount: 5 })}
            >
              XP +5
            </button>
          </div>

          <h4>인벤토리</h4>
          <ul className="sheet-list">
            {character.inventory.map((entry) => (
              <li key={entry}>
                <span>{entry}</span>
                <button
                  type="button"
                  className="icon-button"
                  title="버리기"
                  onClick={() => dispatch("trpg.removeItem", { item: entry })}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="inline-form">
            <input
              className="text-input"
              value={item}
              placeholder="새 아이템"
              onChange={(event) => setItem(event.target.value)}
            />
            <button
              type="button"
              className="toolbar-button"
              disabled={!item.trim()}
              onClick={() => {
                dispatch("trpg.addItem", { item });
                setItem("");
              }}
            >
              추가
            </button>
          </div>

          <h4>장면</h4>
          <div className="inline-form">
            <input
              className="text-input"
              value={scene}
              placeholder="장면 이름"
              onChange={(event) => setScene(event.target.value)}
            />
            <button
              type="button"
              className="toolbar-button"
              disabled={!scene.trim()}
              onClick={() => {
                dispatch("trpg.setScene", { scene });
                setScene("");
              }}
            >
              이동
            </button>
          </div>
        </section>

        <section className="sheet-card">
          <h4>판정</h4>
          <div className="field-grid">
            <div className="field">
              <span className="field-label">DC</span>
              <input
                className="text-input"
                type="number"
                min={1}
                max={30}
                value={dc}
                onChange={(event) => setDc(Number.parseInt(event.target.value, 10) || 12)}
              />
            </div>
            <div className="field">
              <span className="field-label">라벨</span>
              <input
                className="text-input"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
          </div>
          <p className="sheet-formula">
            d20 + {modifier} ({ATTRIBUTE_LABEL[attribute]}) vs DC {dc}
          </p>
          <button
            type="button"
            className="toolbar-button primary"
            disabled={view.status !== "playing"}
            onClick={() =>
              dispatch("trpg.rollCheck", {
                attribute,
                dc,
                label: label.trim() || `${ATTRIBUTE_LABEL[attribute]} 판정`,
              })
            }
          >
            판정 굴리기
          </button>

          {view.lastRoll && (
            <div className={`roll-result${view.lastRoll.success ? " success" : " failure"}`}>
              <strong>
                {view.lastRoll.die} + {view.lastRoll.modifier} = {view.lastRoll.total}
              </strong>
              <span>
                DC {view.lastRoll.dc} · {view.lastRoll.success ? "성공" : "실패"}
                {view.lastRoll.critical ? " · 크리티컬" : ""}
              </span>
              <small>{view.lastRoll.label}</small>
            </div>
          )}

          <h4>최근 판정</h4>
          <ul className="roll-history">
            {[...view.history]
              .reverse()
              .slice(0, 8)
              .map((roll, index) => (
                <li key={`${roll.label}-${index}`}>
                  <span>{roll.label}</span>
                  <code>
                    {roll.die}+{roll.modifier}={roll.total} vs {roll.dc}
                  </code>
                  <em className={roll.success ? "ok" : "bad"}>
                    {roll.success ? "성공" : "실패"}
                  </em>
                </li>
              ))}
            {view.history.length === 0 && <li className="cell-muted">아직 판정이 없습니다.</li>}
          </ul>
        </section>
      </div>

      <div className="tcg-log">
        {view.log.slice(-8).map((line, index) => (
          <p key={`${index}-${line}`}>{line}</p>
        ))}
      </div>
    </div>
  );
}
