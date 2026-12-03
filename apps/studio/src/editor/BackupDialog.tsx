import { useCallback, useEffect, useState } from "react";
import type { ProjectBackup } from "../lib/backups";
import { confirmAction } from "../lib/dialogs";

function formatDate(value: number): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("ko-KR", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

type Status =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "restoring"; id: string };

export function BackupDialog({
  open,
  onClose,
  onList,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  onList: () => Promise<ProjectBackup[]>;
  onRestore: (id: string) => Promise<void>;
}) {
  const [backups, setBackups] = useState<ProjectBackup[]>([]);
  const [status, setStatus] = useState<Status>({ state: "idle" });

  const load = useCallback(async () => {
    setStatus({ state: "loading" });
    try {
      setBackups(await onList());
      setStatus({ state: "idle" });
    } catch (error) {
      setStatus({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [onList]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  if (!open) return null;

  const restore = async (backup: ProjectBackup) => {
    if (
      !(await confirmAction(
        `${formatDate(backup.createdAt)} 백업으로 복원할까요?\n현재 상태는 안전 백업으로 먼저 저장됩니다.`,
      ))
    ) {
      return;
    }
    setStatus({ state: "restoring", id: backup.id });
    try {
      await onRestore(backup.id);
      onClose();
    } catch (error) {
      setStatus({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <>
      <div
        className="backup-backdrop"
        role="presentation"
        onClick={status.state === "restoring" ? undefined : onClose}
      />
      <div className="backup-dialog" role="dialog" aria-modal="true" aria-label="백업 복원">
        <div className="backup-head">
          <div>
            <h3>백업 복원</h3>
            <p className="card-note">
              자동 저장 시 10분 간격으로 만들어진 JSON 백업입니다. 복원 전 현재 상태도
              백업됩니다.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            disabled={status.state === "restoring"}
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        {status.state === "loading" && <p className="card-note">불러오는 중…</p>}
        {status.state === "error" && <p className="generation-error">{status.message}</p>}

        {status.state !== "loading" && backups.length === 0 && (
          <p className="card-note">
            아직 백업이 없습니다. 편집 후 자동 저장이 한 번 이상 실행되면 백업이 생깁니다.
          </p>
        )}

        {backups.length > 0 && (
          <ul className="backup-list">
            {backups.map((backup) => (
              <li key={backup.id} className="backup-item">
                <div>
                  <strong>{formatDate(backup.createdAt)}</strong>
                  <span>
                    {backup.files} files · {formatBytes(backup.bytes)}
                  </span>
                </div>
                <button
                  type="button"
                  className="toolbar-button"
                  disabled={status.state === "restoring"}
                  onClick={() => void restore(backup)}
                >
                  {status.state === "restoring" && status.id === backup.id
                    ? "복원 중…"
                    : "복원"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
