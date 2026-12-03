import { invoke, isTauri } from "@tauri-apps/api/core";

export interface ProjectBackup {
  id: string;
  createdAt: number;
  files: number;
  bytes: number;
}

export async function listProjectBackups(root: string): Promise<ProjectBackup[]> {
  if (!isTauri()) return [];
  return invoke<ProjectBackup[]>("project_list_backups", { root });
}

export function restoreProjectBackup(root: string, id: string): Promise<string> {
  return invoke<string>("project_restore_backup", { root, id });
}
