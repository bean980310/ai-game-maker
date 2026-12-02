import { describe, expect, it } from "vitest";
import { ScriptPatchSchema, ScriptResponseSchema, type ScriptPatch } from "../src";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const validPatch: ScriptPatch = {
  summary: "테스트 장면",
  locale: "ko",
  entities: [
    {
      id: "char-ai",
      kind: "character",
      name: "아린",
      tags: ["ai"],
      components: { "vn.sprite": { color: "#8fb8ff" } },
    },
  ],
  flow: {
    idHint: "flow-ai",
    name: "테스트 (AI)",
    entryNodeId: "n1",
    nodes: [
      { id: "n1", type: "line", data: { speaker: "char-ai", text: "안녕" } },
      { id: "n2", type: "choice", data: { prompt: "선택" } },
      { id: "n3", type: "end", data: {} },
    ],
    edges: [
      { id: "e1", from: "n1", to: "n2" },
      { id: "e2", from: "n2", to: "n3", label: "끝" },
    ],
  },
};

describe("ScriptPatchSchema", () => {
  it("parses a valid patch", () => {
    const patch = ScriptPatchSchema.parse(validPatch);
    expect(patch.flow.entryNodeId).toBe("n1");
    expect(patch.entities).toHaveLength(1);
  });

  it("applies defaults", () => {
    const patch = ScriptPatchSchema.parse({
      summary: "s",
      flow: {
        name: "f",
        entryNodeId: "n1",
        nodes: [{ id: "n1", type: "end" }],
      },
    });
    expect(patch.locale).toBe("ko");
    expect(patch.flow.idHint).toBe("flow-ai");
    expect(patch.flow.edges).toEqual([]);
  });

  it("rejects duplicate node ids", () => {
    const invalid = clone(validPatch) as any;
    invalid.flow.nodes[1] = { ...invalid.flow.nodes[1], id: "n1" };
    expect(() => ScriptPatchSchema.parse(invalid)).toThrow(/duplicate node ids/);
  });

  it("rejects edges with unknown endpoints", () => {
    const invalid = clone(validPatch) as any;
    invalid.flow.edges[0] = { ...invalid.flow.edges[0], to: "nope" };
    expect(() => ScriptPatchSchema.parse(invalid)).toThrow(/unknown target/);
  });

  it("rejects an unsafe entity id", () => {
    const invalid = clone(validPatch) as any;
    invalid.entities[0] = { ...invalid.entities[0], id: "../evil" };
    expect(() => ScriptPatchSchema.parse(invalid)).toThrow();
  });

  it("accepts null optional labels from Python", () => {
    const withNull = clone(validPatch) as any;
    withNull.flow.nodes[1].label = null;
    withNull.flow.edges[0].label = null;
    expect(() => ScriptPatchSchema.parse(withNull)).not.toThrow();
  });

  it("validates the response wrapper", () => {
    const response = ScriptResponseSchema.parse({
      provider: "mock",
      model: "placeholder-script-v1",
      patch: validPatch,
    });
    expect(response.provider).toBe("mock");
  });
});
