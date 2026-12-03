import { useState } from "react";
import {
  applyPreferences,
  loadPreferences,
  savePreferences,
  type Accent,
  type Preferences,
  type TextScale,
} from "../lib/preferences";

export function PreferencesCard() {
  const [preferences, setPreferences] = useState<Preferences>(loadPreferences);

  const update = (patch: Partial<Preferences>) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    savePreferences(next);
    applyPreferences(next);
  };

  return (
    <article className="card">
      <div className="card-head">
        <span className="dot dot-ok" aria-hidden="true" />
        <h3>Appearance & accessibility</h3>
        <span className="tag">this device</span>
      </div>
      <div className="pref-rows">
        <label className="pref-row">
          <span>강조 색</span>
          <select
            className="select-input"
            value={preferences.accent}
            onChange={(event) => update({ accent: event.target.value as Accent })}
          >
            <option value="mint">민트</option>
            <option value="blue">파랑</option>
            <option value="amber">앰버</option>
          </select>
        </label>
        <label className="pref-row">
          <span>화면 크기</span>
          <select
            className="select-input"
            value={preferences.textScale}
            onChange={(event) => update({ textScale: event.target.value as TextScale })}
          >
            <option value="100">100%</option>
            <option value="110">110%</option>
            <option value="125">125%</option>
          </select>
        </label>
        <label className="pref-row">
          <span>모션 줄이기</span>
          <input
            type="checkbox"
            checked={preferences.reduceMotion}
            onChange={(event) => update({ reduceMotion: event.target.checked })}
          />
        </label>
      </div>
      <p className="card-note">
        설정은 이 기기의 로컬 저장소에만 저장되며 시스템의 모션 감소 설정을 기본값으로
        사용합니다.
      </p>
    </article>
  );
}
