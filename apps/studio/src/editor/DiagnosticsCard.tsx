import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import { diagnosticsInfo, exportDiagnostics, type DiagnosticsInfo } from "../lib/diagnostics";

type Status =
  | { state: "idle" }
  | { state: "working" }
  | { state: "saved"; path: string }
  | { state: "error"; message: string };

export function DiagnosticsCard() {
  const [info, setInfo] = useState<DiagnosticsInfo | null>(null);
  const [status, setStatus] = useState<Status>({ state: "idle" });

  useEffect(() => {
    if (!isTauri()) return;
    void diagnosticsInfo()
      .then(setInfo)
      .catch(() => setInfo(null));
  }, []);

  const save = useCallback(async () => {
    setStatus({ state: "working" });
    try {
      const path = await exportDiagnostics();
      setStatus(path ? { state: "saved", path } : { state: "idle" });
    } catch (error) {
      setStatus({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, []);

  return (
    <article className="card">
      <div className="card-head">
        <span
          className={`dot dot-${status.state === "error" ? "error" : "ok"}`}
          aria-hidden="true"
        />
        <h3>Diagnostics</h3>
        <span className="tag">local only</span>
      </div>
      <div className="details">
        <div className="detail-row">
          <span className="detail-label">app</span>
          <span className="detail-value">
            v{info?.appVersion ?? "—"} · {info?.os ?? "—"} {info?.arch ?? ""}
          </span>
        </div>
        <div className="detail-row">
          <span className="detail-label">log file</span>
          <span className="detail-value" title={info?.logFile}>
            {info?.logFile ? info.logFile.split("/").pop() : "—"}
          </span>
        </div>
        <div className="detail-row">
          <span className="detail-label">collection</span>
          <span className="detail-value">로컬 파일만 · 외부 전송 없음</span>
        </div>
      </div>

      <button
        type="button"
        className="ghost-button"
        disabled={!isTauri() || status.state === "working"}
        onClick={() => void save()}
      >
        {status.state === "working" ? "번들 만드는 중…" : "진단 번들 저장…"}
      </button>

      {status.state === "saved" && (
        <p className="card-note">
          저장됨: <code>{status.path}</code>
        </p>
      )}
      {status.state === "error" && <p className="generation-error">{status.message}</p>}
      {!isTauri() && <p className="card-note">진단 번들은 데스크탑 앱에서 만들 수 있습니다.</p>}
    </article>
  );
}
