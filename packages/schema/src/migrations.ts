import { SCHEMA_VERSION, ProjectSchema, type Project } from "./index";

export class ProjectSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectSchemaError";
  }
}

export type RawProject = Record<string, unknown>;

export interface Migration {
  /** Source schema version. */
  from: number;
  /** Destination schema version (must be `from + 1`). */
  to: number;
  migrate: (project: RawProject) => RawProject;
}

function asRecord(value: unknown): RawProject {
  return isRecord(value) ? value : {};
}

/**
 * v2 records the app version that last wrote the project and normalizes
 * `meta.schemaVersion`. Existing v1 projects keep all their data.
 */
const V1_TO_V2: Migration = {
  from: 1,
  to: 2,
  migrate: (project) => {
    const meta = asRecord(project["meta"]);
    return {
      ...project,
      meta: {
        ...meta,
        schemaVersion: 2,
        appVersion:
          typeof meta["appVersion"] === "string" && meta["appVersion"]
            ? meta["appVersion"]
            : "legacy",
      },
    };
  },
};

/** Built-in migration registry, applied in order until `SCHEMA_VERSION`. */
export const MIGRATIONS: readonly Migration[] = [V1_TO_V2];

function isRecord(value: unknown): value is RawProject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readSchemaVersion(project: RawProject): number {
  const meta = project["meta"];
  if (!isRecord(meta)) {
    throw new ProjectSchemaError("project.meta is missing or not an object");
  }
  const version = meta["schemaVersion"];
  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new ProjectSchemaError("project.meta.schemaVersion must be an integer");
  }
  return version;
}

/**
 * Applies migrations until the project reaches `targetVersion`.
 * Pure function so it can be tested with synthetic migrations.
 */
export function applyMigrations(
  project: RawProject,
  migrations: readonly Migration[],
  targetVersion: number = SCHEMA_VERSION,
): RawProject {
  let current = project;
  let version = readSchemaVersion(current);

  if (version > targetVersion) {
    throw new ProjectSchemaError(
      `project schema v${version} is newer than this build supports (v${targetVersion})`,
    );
  }

  while (version < targetVersion) {
    const migration = migrations.find((candidate) => candidate.from === version);
    if (!migration) {
      throw new ProjectSchemaError(`no migration registered from schema v${version}`);
    }
    if (migration.to !== version + 1) {
      throw new ProjectSchemaError(
        `migration from v${version} must target v${version + 1}, got v${migration.to}`,
      );
    }
    current = migration.migrate(current);
    version = migration.to;
  }

  return current;
}

/** Migrates, validates, and returns a typed project. Throws `ProjectSchemaError` or `ZodError`. */
export function parseProject(raw: unknown): Project {
  if (!isRecord(raw)) {
    throw new ProjectSchemaError("project root must be an object");
  }
  const migrated = applyMigrations(raw, MIGRATIONS);
  return ProjectSchema.parse(migrated);
}
