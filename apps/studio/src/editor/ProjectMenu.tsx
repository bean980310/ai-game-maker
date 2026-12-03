import { useState } from "react";

interface ProjectMenuProps {
  name: string;
  dirty: boolean;
  saving: boolean;
  onNew: () => Promise<void>;
  onOpen: () => Promise<void>;
  onImport: () => Promise<void>;
  onDuplicate: () => void;
  onBackups: () => void;
  onSaveAs: () => Promise<void>;
  onExport: () => Promise<void>;
  onClose: () => Promise<void>;
}

export function ProjectMenu({
  name,
  dirty,
  saving,
  onNew,
  onOpen,
  onImport,
  onDuplicate,
  onBackups,
  onSaveAs,
  onExport,
  onClose,
}: ProjectMenuProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setOpen(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="project-menu">
      <button
        type="button"
        className={`project-chip project-chip-button${open ? " open" : ""}`}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className={`save-dot${dirty ? " dirty" : ""}`} aria-hidden="true" />
        <strong>{name}</strong>
        <span>{saving ? "saving" : dirty ? "unsaved" : "saved"}</span>
        <span className="project-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <>
          <div
            className="project-menu-backdrop"
            role="presentation"
            onClick={() => setOpen(false)}
          />
          <div className="project-menu-pop" role="menu">
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void run(onNew)}
            >
              프로젝트 목록 / 새 프로젝트
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void run(onOpen)}
            >
              프로젝트 열기…
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void run(onImport)}
            >
              프로젝트 가져오기 (zip)…
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void run(onSaveAs)}
            >
              다른 이름으로 저장…
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void run(onExport)}
            >
              프로젝트 내보내기 (zip)…
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                onDuplicate();
              }}
            >
              프로젝트 복제…
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                onBackups();
              }}
            >
              백업 복원…
            </button>
            <div className="project-menu-sep" />
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void run(onClose)}
            >
              프로젝트 닫기
            </button>
            {error && <p className="generation-error">{error}</p>}
          </div>
        </>
      )}
    </div>
  );
}
