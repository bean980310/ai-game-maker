import { ProjectSchema } from "@aigm/schema";
import { ProjectSchemaError, applyMigrations } from "@aigm/schema/migrations";
import { describe, expect, it } from "vitest";
import {
  ASSET_MANIFEST_FILE,
  PROJECT_FILE,
  ProjectStore,
  ProjectStoreError,
  createDemoProject,
  createMemoryProjectFs,
  entityPath,
  flowPath,
  projectFromFiles,
  projectToFiles,
  createBlankProject,
  addNode,
} from "../src";

const NOW = "2026-01-01T00:00:00.000Z";

describe("project files", () => {
  it("round-trips the demo project through the directory layout", () => {
    const project = createDemoProject(NOW);
    const files = projectToFiles(project);

    expect(files[PROJECT_FILE]).toBeDefined();
    expect(files[ASSET_MANIFEST_FILE]).toBeDefined();
    expect(files[entityPath("char-lina")]).toBeDefined();
    expect(files[flowPath("flow-intro")]).toBeDefined();

    const loaded = projectFromFiles(files);
    expect(loaded.meta).toEqual(project.meta);
    expect(projectToFiles(loaded)).toEqual(files);
  });

  it("creates a blank project with a safe id", () => {
    const blank = createBlankProject("별빛 우주선", NOW);
    expect(blank.meta.name).toBe("별빛 우주선");
    expect(blank.meta.id).toMatch(/^project-[a-z0-9-]+$/);
    expect(blank.entities).toEqual([]);
    expect(blank.flows).toEqual([]);
    const english = createBlankProject("My Game", NOW);
    expect(english.meta.id).toBe("my-game");
  });

  it("keeps project.json free of entities and flows", () => {
    const files = projectToFiles(createDemoProject(NOW));
    const manifest = JSON.parse(files[PROJECT_FILE] ?? "{}") as Record<string, unknown>;
    expect(Object.keys(manifest).sort()).toEqual(["meta", "settings"]);
  });

  it("serializes deterministically", () => {
    const project = createDemoProject(NOW);
    expect(projectToFiles(project)).toEqual(projectToFiles(project));
  });

  it("rejects duplicate entity ids", () => {
    const project = createDemoProject(NOW);
    const first = project.entities[0];
    if (!first) throw new Error("demo project is missing an entity");
    const duplicated = {
      ...project,
      entities: [...project.entities, { ...first }],
    };
    expect(() => projectToFiles(ProjectSchema.parse(duplicated))).toThrow(ProjectStoreError);
  });

  it("rejects a directory without project.json", () => {
    expect(() => projectFromFiles({})).toThrow(/project\.json is missing/);
  });

  it("reports invalid JSON with the file path", () => {
    expect(() => projectFromFiles({ [PROJECT_FILE]: "{ nope" })).toThrow(
      /project\.json contains invalid JSON/,
    );
  });
});

describe("schema v2", () => {
  const v1Manifest = {
    meta: {
      id: "legacy",
      name: "Legacy",
      description: "",
      schemaVersion: 1,
      createdAt: NOW,
      updatedAt: NOW,
      defaultLocale: "ko",
    },
    settings: { genre: "vn" },
  };

  it("migrates v1 project.json to v2", () => {
    const project = projectFromFiles({
      [PROJECT_FILE]: JSON.stringify(v1Manifest),
    });
    expect(project.meta.schemaVersion).toBe(2);
    expect(project.meta.appVersion).toBe("legacy");
    expect(project.settings.genre).toBe("vn");
  });

  it("writes the current schema version", () => {
    const files = projectToFiles(createDemoProject(NOW));
    const manifest = JSON.parse(files[PROJECT_FILE] ?? "{}");
    expect(manifest.meta.schemaVersion).toBe(2);
    expect(manifest.meta.appVersion).toBe("dev");
  });

  it("rejects projects from a newer schema", () => {
    const future = {
      ...v1Manifest,
      meta: { ...v1Manifest.meta, schemaVersion: 3 },
    };
    expect(() => projectFromFiles({ [PROJECT_FILE]: JSON.stringify(future) })).toThrow(
      /newer than this build/,
    );
  });
});

describe("ProjectStore", () => {
  it("saves and loads through the memory adapter", async () => {
    const fs = createMemoryProjectFs();
    const store = new ProjectStore(fs);
    const project = createDemoProject(NOW);

    expect(await store.exists("memory://demo")).toBe(false);
    await store.save("memory://demo", project);
    expect(await store.exists("memory://demo")).toBe(true);
    const loaded = await store.load("memory://demo");
    expect(projectToFiles(loaded)).toEqual(projectToFiles(project));
  });
});

describe("migrations", () => {
  it("applies a registered migration", () => {
    const raw = { meta: { schemaVersion: 1 }, value: 1 };
    const migrated = applyMigrations(
      raw,
      [{ from: 1, to: 2, migrate: (project) => ({ ...project, value: 2 }) }],
      2,
    );
    expect(migrated["value"]).toBe(2);
  });

  it("rejects projects newer than the build", () => {
    const raw = { meta: { schemaVersion: 99 } };
    expect(() => applyMigrations(raw, [], 1)).toThrow(ProjectSchemaError);
    expect(() => applyMigrations(raw, [], 1)).toThrow(/newer than this build/);
  });

  it("rejects a missing migration step", () => {
    const raw = { meta: { schemaVersion: 1 } };
    expect(() => applyMigrations(raw, [], 3)).toThrow(/no migration registered/);
  });

  it("rejects a migration that skips a version", () => {
    const raw = { meta: { schemaVersion: 1 } };
    expect(() =>
      applyMigrations(raw, [{ from: 1, to: 3, migrate: (project) => project }], 3),
    ).toThrow(/must target v2/);
  });
});

describe("flow editing", () => {
  it("inserts a typed node before the terminal node", () => {
    const project = createDemoProject(NOW);
    const flow = project.flows[0]!;
    const before = flow.nodes.length;
    const id = addNode(flow, "choice");
    const node = flow.nodes.find((candidate) => candidate.id === id);
    expect(node?.type).toBe("choice");
    expect(flow.nodes).toHaveLength(before + 1);
    expect(flow.edges.some((edge) => edge.from === id)).toBe(true);
  });
});
