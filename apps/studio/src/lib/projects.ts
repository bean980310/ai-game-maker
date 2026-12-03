import { invoke, isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export interface RecentProject {
  path: string;
  name: string;
  lastOpened: number;
}

export async function listRecentProjects(): Promise<RecentProject[]> {
  if (!isTauri()) return [];
  return invoke<RecentProject[]>("recent_list");
}

export async function touchRecentProject(path: string, name: string): Promise<RecentProject[]> {
  if (!isTauri()) return [];
  return invoke<RecentProject[]>("recent_touch", { path, name });
}

export async function removeRecentProject(path: string): Promise<RecentProject[]> {
  if (!isTauri()) return [];
  return invoke<RecentProject[]>("recent_remove", { path });
}

export async function createProjectDir(name: string): Promise<string> {
  if (!isTauri()) {
    throw new Error("프로젝트 생성은 데스크탑 앱에서만 가능합니다.");
  }
  return invoke<string>("project_create_dir", { name });
}

export async function lockProject(root: string): Promise<boolean> {
  if (!isTauri()) return true;
  return invoke<boolean>("project_lock", { root });
}

export async function unlockProject(root: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("project_unlock", { root });
}

export async function copyProjectAssets(fromRoot: string, toRoot: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("project_copy_assets", { fromRoot, toRoot });
}

export async function chooseProjectFolder(
  title = "프로젝트 폴더 열기",
): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  });
  return typeof selected === "string" ? selected : null;
}
