export function ExtensionCompareDialog({
  open,
  file,
  before,
  after,
  onClose,
}: {
  open: boolean;
  file: string;
  before: unknown;
  after: unknown;
  onClose: () => void;
}) {
  if (!open) return null;
  const render = (value: unknown): string => {
    if (value === null || value === undefined) return "(없음)";
    const text = JSON.stringify(value, null, 2);
    return text.length > 6000 ? `${text.slice(0, 6000)}\n…` : text;
  };

  return (
    <>
      <div className="backup-backdrop" role="presentation" onClick={onClose} />
      <div
        className="backup-dialog compare-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="매니페스트 비교"
      >
        <div className="backup-head">
          <div>
            <h3>매니페스트 비교</h3>
            <p className="card-note">{file}</p>
          </div>
          <button type="button" className="icon-button" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="compare-columns">
          <section>
            <h4>이전</h4>
            <pre>{render(before)}</pre>
          </section>
          <section>
            <h4>현재</h4>
            <pre>{render(after)}</pre>
          </section>
        </div>
      </div>
    </>
  );
}
