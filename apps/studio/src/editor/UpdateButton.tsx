import { useCallback, useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { confirmAction } from "../lib/dialogs";
import { checkForUpdates, installUpdate, type UpdateInfo } from "../lib/updates";

type Status = "idle" | "checking" | "installing";

export function UpdateButton() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async (silent = false) => {
    setStatus("checking");
    setError(null);
    try {
      setUpdate(await checkForUpdates());
    } catch (caught) {
      if (!silent) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    } finally {
      setStatus("idle");
    }
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const timer = setTimeout(() => void check(true), 6000);
    return () => clearTimeout(timer);
  }, [check]);

  const install = async () => {
    if (!update) return;
    if (!(await confirmAction(`v${update.version} 업데이트를 설치하고 다시 시작할까요?`))) {
      return;
    }
    setStatus("installing");
    setError(null);
    try {
      await installUpdate();
      // The app restarts from the Rust side on success.
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setStatus("idle");
    }
  };

  const busy = status !== "idle";

  if (!isTauri()) return null;

  return (
    <div className="update-button">
      <button
        type="button"
        className={`toolbar-button update-pill${update ? " available" : ""}`}
        disabled={busy}
        title={error ?? (update ? `v${update.version} 사용 가능` : "업데이트 확인")}
        onClick={() => (update ? void install() : void check())}
      >
        {status === "installing"
          ? "설치 중…"
          : status === "checking"
            ? "확인 중…"
            : update
              ? `업데이트 v${update.version}`
              : "업데이트 확인"}
      </button>
      {error && <span className="update-error">{error}</span>}
    </div>
  );
}
