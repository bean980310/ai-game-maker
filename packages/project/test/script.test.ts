import { ScriptPatchSchema, type ScriptPatch } from "@aigm/schema";
import { describe, expect, it } from "vitest";
import { ProjectSchema } from "@aigm/schema";
import {
  applyScriptPatch,
  createDemoProject,
  nextScriptFlowId,
} from "../src";

const NOW = "2026-01-01T00:00:00.000Z";

function demo() {
  return ProjectSchema.parse(createDemoProject(NOW));
}

function patch(overrides: Partial<ScriptPatch> = {}): ScriptPatch {
  return ScriptPatchSchema.parse({
    summary: "AI 씬",
    locale: "ko",
    entities: [
      {
        id: "char-ai-arin",
        kind: "character",
        name: "아린",
        tags: ["ai"],
        components: { "vn.sprite": { color: "#8fb8ff" } },
      },
    ],
    flow: {
      idHint: "flow-ai",
      name: "AI 씬",
      entryNodeId: "n1",
      nodes: [
        { id: "n1", type: "line", data: { text: "시작" } },
        { id: "n2", type: "end", data: {} },
      ],
      edges: [{ id: "e1", from: "n1", to: "n2" }],
    },
    ...overrides,
  });
}

describe("applyScriptPatch", () => {
  it("adds entities and a flow", () => {
    const project = demo();
    const result = applyScriptPatch(project, patch());

    expect(result.addedEntities).toEqual(["char-ai-arin"]);
    expect(result.skippedEntities).toEqual([]);
    expect(project.entities.some((entity) => entity.id === "char-ai-arin")).toBe(true);

    const flow = project.flows.find((candidate) => candidate.id === result.flowId);
    expect(flow?.name).toBe("AI 씬");
    expect(flow?.entryNodeId).toBe("n1");
    expect(flow?.edges).toHaveLength(1);
  });

  it("skips entities that already exist", () => {
    const project = demo();
    const existing = patch({
      entities: [
        {
          id: "char-lina",
          kind: "character",
          name: "리나",
          tags: [],
          components: {},
        },
      ],
    });
    const result = applyScriptPatch(project, existing);
    expect(result.addedEntities).toEqual([]);
    expect(result.skippedEntities).toEqual(["char-lina"]);
    expect(project.entities.filter((entity) => entity.id === "char-lina")).toHaveLength(1);
  });

  it("generates non-colliding flow ids", () => {
    const project = demo();
    const first = applyScriptPatch(project, patch());
    const second = applyScriptPatch(project, patch());
    expect(first.flowId).toBe("flow-ai");
    expect(second.flowId).toBe("flow-ai-2");
  });

  it("normalizes null labels away", () => {
    const project = demo();
    const withNull = patch();
    withNull.flow.nodes[0] = { ...withNull.flow.nodes[0]!, label: null };
    withNull.flow.edges[0] = { ...withNull.flow.edges[0]!, label: null };
    const result = applyScriptPatch(project, withNull);
    const flow = project.flows.find((candidate) => candidate.id === result.flowId);
    expect(flow?.nodes[0]).not.toHaveProperty("label");
    expect(flow?.edges[0]).not.toHaveProperty("label");
  });

  it("falls back to the first node when the entry is missing", () => {
    const project = demo();
    const broken = patch();
    broken.flow.entryNodeId = "does-not-exist";
    const result = applyScriptPatch(project, broken);
    const flow = project.flows.find((candidate) => candidate.id === result.flowId);
    expect(flow?.entryNodeId).toBe("n1");
  });
});

describe("nextScriptFlowId", () => {
  it("sanitizes unsafe hints", () => {
    const project = demo();
    expect(nextScriptFlowId(project, "../evil")).toBe("flow-ai");
  });
});
