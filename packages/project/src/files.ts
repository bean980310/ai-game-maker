import {
  AssetSchema,
  EntitySchema,
  FlowSchema,
  ProjectSchema,
  type Project,
  type ProjectManifest,
} from "@aigm/schema";
import { parseProject } from "@aigm/schema/migrations";
import { z } from "zod";

/**
 * Directory-based project layout. Keys are POSIX-style paths relative to the
 * project root; the Rust file layer only understands this shape, never the
 * game schema itself.
 */
export type ProjectFiles = Record<string, string>;

export const PROJECT_FILE = "project.json";
export const ASSET_MANIFEST_FILE = "assets/manifest.json";
export const ENTITY_DIR = "entities/";
export const FLOW_DIR = "flows/";

const AssetManifestSchema = z.object({
  assets: z.array(AssetSchema).default([]),
});

export class ProjectStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectStoreError";
  }
}

export function entityPath(id: string): string {
  return `${ENTITY_DIR}${id}.json`;
}

export function flowPath(id: string): string {
  return `${FLOW_DIR}${id}.json`;
}

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function assertUniqueIds(ids: readonly string[], label: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      throw new ProjectStoreError(`duplicate ${label} id: ${id}`);
    }
    seen.add(id);
  }
}

function jsonFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(path: string, contents: string): unknown {
  try {
    return JSON.parse(contents);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ProjectStoreError(`${path} contains invalid JSON: ${detail}`);
  }
}

/** Serializes a project into deterministic, git-friendly files. */
export function projectToFiles(project: Project): ProjectFiles {
  const normalized = ProjectSchema.parse(project);
  const entities = [...normalized.entities].sort(byId);
  const flows = [...normalized.flows].sort(byId);
  const assets = [...normalized.assets].sort(byId);

  assertUniqueIds(
    entities.map((entity) => entity.id),
    "entity",
  );
  assertUniqueIds(
    flows.map((flow) => flow.id),
    "flow",
  );
  assertUniqueIds(
    assets.map((asset) => asset.id),
    "asset",
  );

  const manifest: ProjectManifest = {
    meta: normalized.meta,
    settings: normalized.settings,
  };

  const files: ProjectFiles = {
    [PROJECT_FILE]: jsonFile(manifest),
    [ASSET_MANIFEST_FILE]: jsonFile({ assets }),
  };

  for (const entity of entities) {
    files[entityPath(entity.id)] = jsonFile(entity);
  }
  for (const flow of flows) {
    files[flowPath(flow.id)] = jsonFile(flow);
  }

  return files;
}

/** Reads the directory file map back into a validated project. */
export function projectFromFiles(files: ProjectFiles): Project {
  const manifestContents = files[PROJECT_FILE];
  if (manifestContents === undefined) {
    throw new ProjectStoreError(`${PROJECT_FILE} is missing`);
  }
  const manifest = parseJson(PROJECT_FILE, manifestContents);
  if (!isPlainObject(manifest)) {
    throw new ProjectStoreError(`${PROJECT_FILE} must contain a JSON object`);
  }

  const entities = [];
  const flows = [];
  for (const [path, contents] of Object.entries(files)) {
    if (path.startsWith(ENTITY_DIR) && path.endsWith(".json")) {
      const name = path.slice(ENTITY_DIR.length, -".json".length);
      if (name.includes("/") || name.includes("\\")) {
        throw new ProjectStoreError(`unexpected nested entity file: ${path}`);
      }
      entities.push(EntitySchema.parse(parseJson(path, contents)));
    } else if (path.startsWith(FLOW_DIR) && path.endsWith(".json")) {
      const name = path.slice(FLOW_DIR.length, -".json".length);
      if (name.includes("/") || name.includes("\\")) {
        throw new ProjectStoreError(`unexpected nested flow file: ${path}`);
      }
      flows.push(FlowSchema.parse(parseJson(path, contents)));
    }
  }

  entities.sort(byId);
  flows.sort(byId);

  assertUniqueIds(
    entities.map((entity) => entity.id),
    "entity",
  );
  assertUniqueIds(
    flows.map((flow) => flow.id),
    "flow",
  );

  const assetContents = files[ASSET_MANIFEST_FILE];
  const assets =
    assetContents === undefined
      ? []
      : AssetManifestSchema.parse(parseJson(ASSET_MANIFEST_FILE, assetContents)).assets;
  assertUniqueIds(
    assets.map((asset) => asset.id),
    "asset",
  );

  return parseProject({
    ...manifest,
    entities,
    flows,
    assets,
  });
}
