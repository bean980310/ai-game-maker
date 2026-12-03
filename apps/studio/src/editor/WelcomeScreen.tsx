import { PROJECT_TEMPLATES } from "@aigm/project";
import { useState } from "react";
import type { RecentProject } from "../lib/projects";
import { UpdateButton } from "./UpdateButton";

interface WelcomeScreenProps {
  recent: RecentProject[];
  onCreate: (name: string, templateId: string) => Promise<void>;
  onOpen: () => Promise<void>;
  onImport: () => Promise<void>;
  onOpenRecent: (path: string) => Promise<void>;
  onForget: (path: string) => Promise<void>;
}

function formatDate(value: number): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function WelcomeScreen({
  recent,
  onCreate,
  onOpen,
  onImport,
  onOpenRecent,
  onForget,
}: WelcomeScreenProps) {
  const [name, setName] = useState("");
  const [template, setTemplate] = useState("blank-vn");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const create = () => {
    if (!name.trim()) {
      setError("프로젝트 이름을 입력하세요.");
      return;
    }
    void run(async () => {
      await onCreate(name, template);
      setName("");
    });
  };

  return (
    <div className="welcome">
      <header className="welcome-topbar">
        <div className="editor-brand">
          <div className="brand-mark small">AG</div>
          <div className="editor-brand-text">
            <strong>AI Game Maker</strong>
            <span>Studio</span>
          </div>
        </div>
        <div className="welcome-topbar-actions">
          <span className="welcome-version">Production Beta · Sprint 2</span>
          <UpdateButton />
        </div>
      </header>

      <main className="welcome-main">
        <section className="welcome-hero">
          <span className="eyebrow">Welcome</span>
          <h1>게임을 만들 프로젝트를 선택하세요</h1>
          <p>
            새 프로젝트를 만들거나, 기존 프로젝트 폴더를 열 수 있습니다. 최근 프로젝트는 다음
            실행 때 자동으로 이어집니다.
          </p>

          <div className="template-grid" role="radiogroup" aria-label="프로젝트 템플릿">
            {PROJECT_TEMPLATES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={template === item.id}
                className={`template-card${template === item.id ? " active" : ""}`}
                onClick={() => setTemplate(item.id)}
              >
                <strong>{item.name}</strong>
                <span>{item.description}</span>
              </button>
            ))}
          </div>

          <div className="welcome-new">
            <div className="field">
              <span className="field-label">새 프로젝트 이름</span>
              <input
                className="text-input welcome-name"
                value={name}
                placeholder="예: 별빛 우주선"
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") create();
                }}
              />
            </div>
            <button
              type="button"
              className="toolbar-button primary"
              disabled={busy}
              onClick={create}
            >
              {busy ? "만드는 중…" : "새 프로젝트 만들기"}
            </button>
          </div>

          <div className="welcome-divider">
            <span>또는</span>
          </div>

          <div className="welcome-open">
            <button
              type="button"
              className="toolbar-button"
              disabled={busy}
              onClick={() => void run(onOpen)}
            >
              기존 프로젝트 폴더 열기
            </button>
            <button
              type="button"
              className="toolbar-button"
              disabled={busy}
              title="다른 사람에게 받은 .aigm.zip 열기"
              onClick={() => void run(onImport)}
            >
              프로젝트 가져오기 (zip)
            </button>
          </div>

          {error && <p className="generation-error">{error}</p>}
        </section>

        <section className="welcome-recent">
          <div className="welcome-recent-head">
            <h2>최근 프로젝트</h2>
            <span className="count">{recent.length}</span>
          </div>

          {recent.length === 0 ? (
            <p className="card-note">
              아직 최근 프로젝트가 없습니다. 새 프로젝트를 만들어 시작하세요.
            </p>
          ) : (
            <ul className="recent-list">
              {recent.map((entry) => (
                <li key={entry.path} className="recent-item">
                  <button
                    type="button"
                    className="recent-open"
                    disabled={busy}
                    onClick={() => void run(() => onOpenRecent(entry.path))}
                  >
                    <strong>{entry.name}</strong>
                    <span>{entry.path}</span>
                    <em>{formatDate(entry.lastOpened)}</em>
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="최근 목록에서 제거"
                    disabled={busy}
                    onClick={() => void run(() => onForget(entry.path))}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
