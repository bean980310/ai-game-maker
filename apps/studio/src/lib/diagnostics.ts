import { invoke, isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

export type DiagnosticLevel = "error" | "warn" | "info" | "debug";

export interface DiagnosticsInfo {
  logDir: string;
  logFile: string;
  appVersion: string;
  os: string;
  arch: string;
}

/** Appends a local diagnostic event. Never throws. */
export function logDiagnostic(level: DiagnosticLevel, message: string, context?: string): void {
  if (!isTauri()) {
    console.error(`[diagnostics:${level}] ${message}`, context ?? "");
    return;
  }
  void invoke("diagnostics_log", {
    level,
    message,
    context: context ?? null,
  }).catch((error) => {
    console.error("diagnostics_log failed", error);
  });
}

export function diagnosticsInfo(): Promise<DiagnosticsInfo | null> {
  if (!isTauri()) return Promise.resolve(null);
  return invoke<DiagnosticsInfo>("diagnostics_info");
}

/** Asks for a destination and writes a local zip with logs and app info. */
export async function exportDiagnostics(): Promise<string | null> {
  if (!isTauri()) {
    throw new Error("진단 번들은 데스크탑 앱에서만 만들 수 있습니다.");
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const destination = await save({
    title: "진단 번들 저장",
    defaultPath: `aigm-diagnostics-${stamp}.zip`,
    filters: [{ name: "Zip", extensions: ["zip"] }],
  });
  if (!destination) return null;
  return invoke<string>("diagnostics_export", { destination });
}
