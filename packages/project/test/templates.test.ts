import { describe, expect, it } from "vitest";
import { PROJECT_TEMPLATES, createProjectFromTemplate, duplicateProjectDocument } from "../src";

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
