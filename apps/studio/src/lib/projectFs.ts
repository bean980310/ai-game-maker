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

/**
 * Creates a store for a project root. Browser sessions get an independent
 * in-memory filesystem; the editor only uses it for the demo project.
 */
export function createProjectStore(
  mode: ProjectMode = isTauri() ? "tauri" : "memory",
): ProjectStore {
  return new ProjectStore(mode === "tauri" ? tauriProjectFs : createMemoryProjectFs());
}
