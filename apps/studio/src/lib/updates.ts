import { invoke, isTauri } from "@tauri-apps/api/core";

export interface UpdateInfo {
  currentVersion: string;
  version: string;
  notes: string | null;
  date: string | null;
}

export function checkForUpdates(): Promise<UpdateInfo | null> {
  if (!isTauri()) return Promise.resolve(null);
  return invoke<UpdateInfo | null>("update_check");
}

export function installUpdate(): Promise<string | null> {
  if (!isTauri()) {
    return Promise.reject(new Error("업데이트는 데스크탑 앱에서만 적용됩니다."));
  }
  return invoke<string | null>("update_install");
}
