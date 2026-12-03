import type { Project } from "@aigm/schema";

export interface ProjectStats {
  entities: number;
  entitiesByKind: Record<string, number>;
  flows: number;
  nodes: number;
  edges: number;
  lineNodes: number;
  choiceNodes: number;
  words: number;
  estimatedMinutes: number;
  assets: number;
  assetsByKind: Record<string, number>;
  assetBytes: number;
  cards: number;
  scenes: number;
  npcs: number;
  sessions: number;
}

function add(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/** Lightweight, read-only project statistics used by the system panel. */
export function computeProjectStats(project: Project): ProjectStats {
  const entitiesByKind: Record<string, number> = {};
  for (const entity of project.entities) add(entitiesByKind, entity.kind);

  const assetsByKind: Record<string, number> = {};
  let assetBytes = 0;
  for (const asset of project.assets) {
    add(assetsByKind, asset.kind);
    assetBytes += asset.bytes ?? 0;
  }

  let nodes = 0;
  let edges = 0;
  let lineNodes = 0;
  let choiceNodes = 0;
  let words = 0;
  for (const flow of project.flows) {
    nodes += flow.nodes.length;
    edges += flow.edges.length;
    for (const node of flow.nodes) {
      if (node.type === "line") {
        lineNodes += 1;
        const text = node.data["text"];
        if (typeof text === "string") {
          words += text.trim().split(/\s+/).filter(Boolean).length;
        }
      } else if (node.type === "choice") {
        choiceNodes += 1;
        const prompt = node.data["prompt"];
        if (typeof prompt === "string") {
          words += prompt.trim().split(/\s+/).filter(Boolean).length;
        }
      }
    }
  }

  return {
    entities: project.entities.length,
    entitiesByKind,
    flows: project.flows.length,
    nodes,
    edges,
    lineNodes,
    choiceNodes,
    words,
    estimatedMinutes: words > 0 ? Math.max(1, Math.round(words / 150)) : 0,
    assets: project.assets.length,
    assetsByKind,
    assetBytes,
    cards: entitiesByKind["card"] ?? 0,
    scenes: entitiesByKind["trpg.scene"] ?? 0,
    npcs: entitiesByKind["trpg.npc"] ?? 0,
    sessions: entitiesByKind["trpg.session"] ?? 0,
  };
}
