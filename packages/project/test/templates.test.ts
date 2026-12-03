import { describe, expect, it } from "vitest";
import {
  PROJECT_TEMPLATES,
  computeProjectStats,
  createProjectFromTemplate,
  duplicateProjectDocument,
  searchProject,
} from "../src";

const NOW = "2026-01-01T00:00:00.000Z";

describe("project templates", () => {
  it("exposes three templates", () => {
    expect(PROJECT_TEMPLATES.map((template) => template.id)).toEqual([
      "blank-vn",
      "demo-vn",
      "tcg-starter",
    ]);
  });

  it("creates a blank VN", () => {
    const project = createProjectFromTemplate("blank-vn", "새 이야기", NOW, "1.2.3");
    expect(project.settings.genre).toBe("vn");
    expect(project.meta.name).toBe("새 이야기");
    expect(project.meta.schemaVersion).toBe(2);
    expect(project.meta.appVersion).toBe("1.2.3");
    expect(project.entities).toHaveLength(0);
  });

  it("clones the demo content with a new identity", () => {
    const project = createProjectFromTemplate("demo-vn", "우체국 2", NOW);
    expect(project.meta.name).toBe("우체국 2");
    expect(project.meta.id).toBe("2");
    expect(project.entities.length).toBeGreaterThan(0);
    expect(project.flows[0]?.name).toBe("인트로");
  });

  it("creates a TCG starter with a custom card", () => {
    const project = createProjectFromTemplate("tcg-starter", "카드 대전", NOW);
    expect(project.settings.genre).toBe("tcg");
    expect(project.entities).toHaveLength(1);
    expect(project.entities[0]?.kind).toBe("card");
    expect((project.entities[0]?.components["tcg.card"] as { cost: number }).cost).toBe(4);
  });

  it("duplicates a project with a fresh identity", () => {
    const source = createProjectFromTemplate("demo-vn", "원본", NOW);
    const clone = duplicateProjectDocument(source, "복사본", NOW, "9.9.9");
    expect(clone.meta.name).toBe("복사본");
    expect(clone.meta.id).not.toBe(source.meta.id);
    expect(clone.meta.createdAt).toBe(NOW);
    expect(clone.meta.appVersion).toBe("9.9.9");
    expect(clone.entities).toEqual(source.entities);
    expect(source.meta.name).toBe("원본");
  });

  it("rejects unknown templates", () => {
    expect(() => createProjectFromTemplate("nope", "x", NOW)).toThrow(
      /unknown project template/,
    );
  });
});

describe("project statistics", () => {
  it("counts demo entities, flows and words", () => {
    const project = createProjectFromTemplate("demo-vn", "통계", NOW);
    const stats = computeProjectStats(project);
    expect(stats.entities).toBe(4);
    expect(stats.flows).toBe(1);
    expect(stats.nodes).toBe(6);
    expect(stats.edges).toBe(6);
    expect(stats.lineNodes).toBe(4);
    expect(stats.choiceNodes).toBe(1);
    expect(stats.words).toBeGreaterThan(0);
    expect(stats.estimatedMinutes).toBeGreaterThanOrEqual(1);
    expect(stats.assets).toBe(3);
    expect(stats.assetsByKind["image"]).toBe(2);
    expect(stats.assetsByKind["voice"]).toBe(1);
    expect(stats.cards).toBe(0);
  });

  it("counts kit entities and asset bytes", () => {
    const project = createProjectFromTemplate("tcg-starter", "카드", NOW);
    project.assets.push({
      id: "asset-1",
      kind: "image",
      logicalPath: "assets/a.png",
      tags: [],
      bytes: 2048,
    });
    const stats = computeProjectStats(project);
    expect(stats.cards).toBe(1);
    expect(stats.assetBytes).toBe(2048);
    expect(stats.estimatedMinutes).toBe(0);
  });
});

describe("project search", () => {
  const project = createProjectFromTemplate("demo-vn", "검색", NOW);

  it("finds entities and flows", () => {
    const entities = searchProject(project, "리나");
    expect(entities.some((result) => result.kind === "entity")).toBe(true);
    const flows = searchProject(project, "인트로");
    expect(flows.some((result) => result.kind === "flow")).toBe(true);
  });

  it("finds dialogue and nodes", () => {
    const dialogue = searchProject(project, "편지");
    expect(dialogue.some((result) => result.kind === "node" && result.group === "대사")).toBe(
      true,
    );

    const node = searchProject(project, "n-3");
    expect(node.some((result) => result.nodeId === "n-3")).toBe(true);
  });

  it("finds assets and respects the limit", () => {
    const assets = searchProject(project, "rooftop");
    expect(assets.some((result) => result.kind === "asset")).toBe(true);
    expect(searchProject(project, "", 2)).toHaveLength(2);
  });
});
