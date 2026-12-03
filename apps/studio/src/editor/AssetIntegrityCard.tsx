import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useState } from "react";
import { verifyProjectAssets, type AssetReport } from "../lib/archive";

type Status =
  | { state: "idle" }
  | { state: "working" }
  | { state: "done"; report: AssetReport }
  | { state: "error"; message: string };

export function AssetIntegrityCard({ root, assetCount }: { root: string; assetCount: number }) {
  const [status, setStatus] = useState<Status>({ state: "idle" });

  const run = useCallback(async () => {
    setStatus({ state: "working" });
    try {
      setStatus({ state: "done", report: await verifyProjectAssets(root) });
    } catch (error) {
      setStatus({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [root]);

  const report = status.state === "done" ? status.report : null;

  return (
    <article className="card">
      <div className="card-head">
        <span
          className={`dot dot-${
            status.state === "error"
              ? "error"
              : report && (report.missing > 0 || report.corrupted > 0)
                ? "error"
                : "ok"
          }`}
          aria-hidden="true"
        />
        <h3>Asset integrity</h3>
        <span className="tag">blake3</span>
      </div>
      <div className="details">
        <div className="detail-row">
          <span className="detail-label">manifest</span>
          <span className="detail-value">{assetCount} assets</span>
        </div>
        {report && (
          <>
            <div className="detail-row">
              <span className="detail-label">checked</span>
              <span className="detail-value">{report.total}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">ok / missing / corrupt</span>
              <span className="detail-value">
                {report.ok} / {report.missing} / {report.corrupted}
              </span>
            </div>
          </>
        )}
      </div>

      <button
        type="button"
        className="ghost-button"
        disabled={!isTauri() || status.state === "working"}
        onClick={() => void run()}
      >
        {status.state === "working" ? "검사 중…" : "에셋 무결성 검사"}
      </button>

      {report && report.issues.length > 0 && (
        <ul className="integrity-issues">
          {report.issues.slice(0, 8).map((issue) => (
            <li key={`${issue.assetId}:${issue.reason}`}>
              <strong>{issue.reason}</strong> <code>{issue.logicalPath}</code>
              <span>{issue.detail}</span>
            </li>
          ))}
          {report.issues.length > 8 && (
            <li className="card-note">외 {report.issues.length - 8}개…</li>
          )}
        </ul>
      )}
      {status.state === "error" && <p className="generation-error">{status.message}</p>}
      {!isTauri() && (
        <p className="card-note">무결성 검사는 데스크탑 앱에서 실행할 수 있습니다.</p>
      )}
    </article>
  );
}
