import {
  createRpgRuntime,
  selectRpgView,
  type RpgRuntime,
  type RpgView,
} from "@aigm/kit-rpg";
import { useCallback, useEffect, useRef, useState } from "react";

function Bar({ value, max, tone }: { value: number; max: number; tone: "hp" | "mp" }) {
  const percent = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={`stat-bar stat-bar-${tone}`}>
      <div style={{ width: `${percent}%` }} />
    </div>
  );
}

export function RpgPanel() {
  const kernelRef = useRef<ReturnType<typeof createRpgRuntime>["kernel"] | null>(null);
  const [view, setView] = useState<RpgView | null>(null);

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
        <button type="button" className="toolbar-button primary" onClick={newBattle}>
          새 전투
        </button>
      </div>

      {view.status === "victory" && <p className="tcg-winner">승리! XP를 획득했습니다.</p>}
      {view.status === "defeat" && <p className="tcg-winner">패배… 새 전투로 다시 도전하세요.</p>}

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
