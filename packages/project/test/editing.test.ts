import { ProjectSchema, type Flow } from "@aigm/schema";
import { describe, expect, it } from "vitest";
import {
  addAsset,
  addEntity,
  addFlow,
  addLineNode,
  createDemoProject,
  deleteNode,
} from "../src";

const NOW = "2026-01-01T00:00:00.000Z";

function demo() {
  return ProjectSchema.parse(createDemoProject(NOW));
}

describe("editor mutations", () => {
  it("adds entities with unique ids and kind defaults", () => {
    const project = demo();
    const first = addEntity(project, "character");
    const second = addEntity(project, "character");
    expect(first).toBe("character-1");
    expect(second).toBe("character-2");
    const added = project.entities.filter((entity) => entity.id === first)[0];
    expect(added?.name).toBe("새 캐릭터");
    expect(added?.components["vn.sprite"]).toBeDefined();
  });

  it("adds a flow with a line and an end", () => {
    const project = demo();
    const id = addFlow(project);
    const flow = project.flows.find((candidate) => candidate.id === id);
    expect(flow?.nodes.map((node) => node.type)).toEqual(["line", "end"]);
    expect(flow?.edges).toHaveLength(1);
  });

  it("inserts a line before the end node and rewires", () => {
    const project = demo();
    const flow = project.flows.find((candidate) => candidate.id === "flow-intro");
    if (!flow) throw new Error("missing flow");

    const id = addLineNode(flow);
    expect(id).toBe("n-7");

    const newNode = flow.nodes.find((node) => node.id === id);
    expect(newNode?.type).toBe("line");
    expect(flow.nodes.at(-1)?.type).toBe("end");

    const intoNew = flow.edges.filter((edge) => edge.to === id);
    const outOfNew = flow.edges.find((edge) => edge.from === id);
    expect(intoNew.map((edge) => edge.from).sort()).toEqual(["n-4", "n-5"]);
    expect(outOfNew?.to).toBe("n-6");
  });

  it("reconnects neighbours when deleting a node", () => {
    const project = demo();
    const flow = project.flows.find((candidate) => candidate.id === "flow-intro");
    if (!flow) throw new Error("missing flow");

    expect(deleteNode(flow, "n-2")).toBe(true);
    expect(flow.nodes.some((node) => node.id === "n-2")).toBe(false);
    expect(flow.edges.some((edge) => edge.from === "n-1" && edge.to === "n-3")).toBe(true);
  });

  it("moves the entry when the entry node is deleted", () => {
    const project = demo();
    const flow = project.flows.find((candidate) => candidate.id === "flow-intro");
    if (!flow) throw new Error("missing flow");

    expect(deleteNode(flow, "n-1")).toBe(true);
    expect(flow.entryNodeId).toBe("n-2");
  });

  it("keeps the new node reachable when the terminal is the entry", () => {
    const project = demo();
    const flow: Flow = {
      id: "flow-mini",
      name: "mini",
      entryNodeId: "n-1",
      nodes: [{ id: "n-1", type: "end", data: {} }],
      edges: [],
    };
    project.flows.push(flow);

    const id = addLineNode(flow);
    expect(flow.entryNodeId).toBe(id);
    expect(flow.edges.some((edge) => edge.from === id && edge.to === "n-1")).toBe(true);
  });

  it("adds metadata-only assets with unique ids", () => {
    const project = demo();
    const base = project.assets.length;
    expect(addAsset(project)).toBe("asset-1");
    expect(addAsset(project)).toBe("asset-2");
    expect(project.assets).toHaveLength(base + 2);
  });
});
