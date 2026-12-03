import { useEffect, useState } from "react";
import {
  generationCapabilities,
  generationHealth,
  saveGenerationSettings,
  type CapabilitiesResponse,
  type GenerationSettings,
  type HealthResponse,
} from "../lib/generation";

interface GenerationSettingsPanelProps {
  settings: GenerationSettings | null;
  onSaved: (settings: GenerationSettings) => void;
  onHealthRetry: () => void;
}

export function GenerationSettingsPanel({
  settings,
  onSaved,
  onHealthRetry,
}: GenerationSettingsPanelProps) {
  const [draft, setDraft] = useState<GenerationSettings | null>(settings);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [test, setTest] = useState<{
    health?: HealthResponse;
    capabilities?: CapabilitiesResponse;
    error?: string;
  } | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  if (!draft) {
    return (
      <section className="settings-panel">
        <p className="card-note">AI 서비스 설정 로딩 중…</p>
      </section>
    );
  }

  const update = (patch: Partial<GenerationSettings>) =>
    setDraft((current) => (current ? { ...current, ...patch } : current));

  const updateLlm = (patch: Partial<GenerationSettings["llm"]>) =>
    setDraft((current) =>
      current ? { ...current, llm: { ...current.llm, ...patch } } : current,
    );
  const updateImage = (patch: Partial<GenerationSettings["image"]>) =>
    setDraft((current) =>
      current ? { ...current, image: { ...current.image, ...patch } } : current,
    );
  const updateTts = (patch: Partial<GenerationSettings["tts"]>) =>
    setDraft((current) =>
      current ? { ...current, tts: { ...current.tts, ...patch } } : current,
    );

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await saveGenerationSettings(draft);
      onSaved(saved);
      setDraft(saved);
      setMessage("저장했습니다. provider 설정은 다음 생성 요청부터 적용됩니다.");
      onHealthRetry();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const runTest = async () => {
    setBusy(true);
    setTest(null);
    try {
      const [health, capabilities] = await Promise.all([
        generationHealth(),
        generationCapabilities(),
      ]);
      setTest({ health, capabilities });
    } catch (error) {
      setTest({
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-panel">
      <div className="settings-head">
        <div>
          <span className="eyebrow">AI service</span>
          <h3>생성 서비스 설정</h3>
          <p>
            자체 ComfyUI/TTS/LLM 서버나 다른 생성 서비스 URL을 사용할 수 있습니다. API 키는 이
            Mac의 앱 데이터에만 저장됩니다.
          </p>
        </div>
        <div className="settings-actions">
          <button
            type="button"
            className="toolbar-button"
            onClick={() => void runTest()}
            disabled={busy}
          >
            연결 테스트
          </button>
          <button
            type="button"
            className="toolbar-button primary"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? "저장 중…" : "설정 저장"}
          </button>
        </div>
      </div>

      <div className="settings-group settings-connection">
        <h5>서비스 연결</h5>
        <div className="field">
          <span className="field-label">Base URL</span>
          <input
            className="text-input"
            value={draft.baseUrl}
            onChange={(event) => update({ baseUrl: event.target.value })}
            placeholder="http://127.0.0.1:8787"
          />
        </div>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={draft.autoStartSidecar}
            onChange={(event) => update({ autoStartSidecar: event.target.checked })}
          />
          앱 시작 시 번들 Python 사이드카 자동 실행
        </label>
        <p className="inspector-hint">
          Base URL 변경은 즉시 적용됩니다. 자동 실행 여부와 사이드카 포트는 다음 앱 실행부터
          반영됩니다. 외부 URL을 쓰면 사이드카는 실행되지 않습니다.
        </p>
      </div>

      <div className="settings-grid">
        <div className="settings-group">
          <h5>LLM (시나리오)</h5>
          <div className="field">
            <span className="field-label">provider</span>
            <select
              className="select-input"
              value={draft.llm.provider}
              onChange={(event) => updateLlm({ provider: event.target.value })}
            >
              <option value="auto">auto (환경변수)</option>
              <option value="llm">OpenAI-compatible</option>
              <option value="mock">mock 고정</option>
            </select>
          </div>
          <div className="field">
            <span className="field-label">URL</span>
            <input
              className="text-input"
              value={draft.llm.url}
              onChange={(event) => updateLlm({ url: event.target.value })}
              placeholder="http://127.0.0.1:11434/v1"
            />
          </div>
          <div className="field">
            <span className="field-label">model</span>
            <input
              className="text-input"
              value={draft.llm.model}
              onChange={(event) => updateLlm({ model: event.target.value })}
            />
          </div>
          <div className="field">
            <span className="field-label">API key (macOS 키체인 저장)</span>
            <input
              className="text-input"
              type="password"
              value={draft.llm.apiKey}
              onChange={(event) => updateLlm({ apiKey: event.target.value })}
            />
          </div>
        </div>

        <div className="settings-group">
          <h5>이미지</h5>
          <div className="field">
            <span className="field-label">provider</span>
            <select
              className="select-input"
              value={draft.image.provider}
              onChange={(event) => updateImage({ provider: event.target.value })}
            >
              <option value="auto">auto (환경변수)</option>
              <option value="comfyui">ComfyUI</option>
              <option value="mock">mock 고정</option>
            </select>
          </div>
          <div className="field">
            <span className="field-label">ComfyUI URL</span>
            <input
              className="text-input"
              value={draft.image.url}
              onChange={(event) => updateImage({ url: event.target.value })}
              placeholder="http://127.0.0.1:8188"
            />
          </div>
          <div className="field">
            <span className="field-label">워크플로우 파일</span>
            <input
              className="text-input"
              value={draft.image.workflow}
              onChange={(event) => updateImage({ workflow: event.target.value })}
              placeholder="/path/to/workflow_api.json"
            />
          </div>
        </div>

        <div className="settings-group">
          <h5>TTS (보이스)</h5>
          <div className="field">
            <span className="field-label">provider</span>
            <select
              className="select-input"
              value={draft.tts.provider}
              onChange={(event) => updateTts({ provider: event.target.value })}
            >
              <option value="auto">auto (환경변수)</option>
              <option value="openai">OpenAI-compatible</option>
              <option value="mock">mock 고정</option>
            </select>
          </div>
          <div className="field">
            <span className="field-label">URL</span>
            <input
              className="text-input"
              value={draft.tts.url}
              onChange={(event) => updateTts({ url: event.target.value })}
              placeholder="http://127.0.0.1:8880/v1"
            />
          </div>
          <div className="field">
            <span className="field-label">model / voice</span>
            <div className="settings-inline">
              <input
                className="text-input"
                value={draft.tts.model}
                onChange={(event) => updateTts({ model: event.target.value })}
                placeholder="tts-1"
              />
              <input
                className="text-input"
                value={draft.tts.voice}
                onChange={(event) => updateTts({ voice: event.target.value })}
                placeholder="alloy"
              />
            </div>
          </div>
          <div className="field">
            <span className="field-label">API key (macOS 키체인 저장)</span>
            <input
              className="text-input"
              type="password"
              value={draft.tts.apiKey}
              onChange={(event) => updateTts({ apiKey: event.target.value })}
            />
          </div>
        </div>
      </div>

      {message && <p className="settings-message">{message}</p>}
      {test?.health && (
        <p className="settings-ok">
          연결됨 · {test.health.service} v{test.health.version} · Python {test.health.python}
        </p>
      )}
      {test?.capabilities && (
        <div className="provider-list">
          {test.capabilities.capabilities.map((capability) => (
            <span
              key={capability.id}
              className={capability.available ? "provider on" : "provider"}
              title={capability.detail}
            >
              {capability.id}
            </span>
          ))}
        </div>
      )}
      {test?.error && <p className="generation-error">{test.error}</p>}
    </section>
  );
}
