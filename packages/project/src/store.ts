import type { Project } from "@aigm/schema";
import { PROJECT_FILE, projectFromFiles, projectToFiles, type ProjectFiles } from "./files";

/**
 * Storage port. The studio binds this to Tauri commands (Rust writes files
 * atomically); tests bind it to an in-memory implementation.
 */
export interface ProjectFs {
  read(root: string): Promise<ProjectFiles>;
  write(root: string, files: ProjectFiles): Promise<void>;
  exists(root: string): Promise<boolean>;
}

export class ProjectStore {
  constructor(private readonly fs: ProjectFs) {}

  async load(root: string): Promise<Project> {
    return projectFromFiles(await this.fs.read(root));
  }

  /** Writes the project and returns the file map that was persisted. */
  async save(root: string, project: Project): Promise<ProjectFiles> {
    const files = projectToFiles(project);
    await this.fs.write(root, files);
    return files;
  }

  async exists(root: string): Promise<boolean> {
    return this.fs.exists(root);
  }
}

export interface MemoryProjectFs extends ProjectFs {
  files: ProjectFiles;
}

export function createMemoryProjectFs(initial: ProjectFiles = {}): MemoryProjectFs {
  const memory: MemoryProjectFs = {
    files: { ...initial },
    async read(): Promise<ProjectFiles> {
      return { ...memory.files };
    },
    async write(_root: string, files: ProjectFiles): Promise<void> {
      memory.files = { ...files };
    },
    async exists(): Promise<boolean> {
      return PROJECT_FILE in memory.files;
    },
  };
  return memory;
}
