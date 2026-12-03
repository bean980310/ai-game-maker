import { useEffect, useState } from "react";

export function DuplicateDialog({
  open,
  defaultName,
  onClose,
  onDuplicate,
}: {
  open: boolean;
  defaultName: string;
  onClose: () => void;
  onDuplicate: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    setError(null);
    setBusy(false);
  }, [open, defaultName]);

  if (!open) return null;

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("프로젝트 이름을 입력하세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onDuplicate(trimmed);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="backup-backdrop"
        role="presentation"
        onClick={busy ? undefined : onClose}
      />
      <div className="backup-dialog" role="dialog" aria-modal="true" aria-label="프로젝트 복제">
        <div className="backup-head">
          <div>
            <h3>프로젝트 복제</h3>
            <p className="card-note">
              현재 프로젝트와 에셋을 새 폴더로 복사합니다. 원본은 그대로 유지됩니다.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="닫기"
            disabled={busy}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div className="field">
          <span className="field-label">새 프로젝트 이름</span>
          <input
            className="text-input"
            autoFocus
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submit();
            }}
          />
        </div>

        {error && <p className="generation-error">{error}</p>}

        <div className="export-actions">
          <button type="button" className="toolbar-button" disabled={busy} onClick={onClose}>
            취소
          </button>
          <button
            type="button"
            className="toolbar-button primary"
            disabled={busy}
            onClick={() => void submit()}
          >
            {busy ? "복제 중…" : "복제"}
          </button>
        </div>
      </div>
    </>
  );
}
