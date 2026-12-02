import {
  ProjectStore,
  createMemoryProjectFs,
  type ProjectFiles,
  type ProjectFs,
} from "@aigm/project";
import { invoke, isTauri } from "@tauri-apps/api/core";

export type ProjectMode = "tauri" | "memory";

export const tauriProjectFs: ProjectFs = {
  read: (root) => invoke<ProjectFiles>("project_read", { root }),
  write: (root, files) => invoke<void>("project_write", { root, files }),
  exists: (root) => invoke<boolean>("project_exists", { root }),
};

export interface ProjectContext {
  store: ProjectStore;
  root: string;
  mode: ProjectMode;
}

/**
 * Opens the demo project location. Tauri writes through the Rust file layer;
 * a browser session gets an in-memory store so the editor stays usable there.
 */
export async function openProjectContext(): Promise<ProjectContext> {
  if (isTauri()) {
    const root = await invoke<string>("project_default_root");
    return { store: new ProjectStore(tauriProjectFs), root, mode: "tauri" };
  }
  return {
    store: new ProjectStore(createMemoryProjectFs()),
    root: "memory://demo-vn",
    mode: "memory",
  };
}
