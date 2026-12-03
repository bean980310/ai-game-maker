import type { Project } from "@aigm/schema";

export type ProjectSearchKind = "entity" | "flow" | "node" | "asset";

export interface ProjectSearchResult {
  kind: ProjectSearchKind;
  id: string;
  nodeId?: string;
  label: string;
  detail: string;
  group: string;
}

function includes(query: string, values: readonly (string | undefined)[]): boolean {
  if (!query) return true;
  return values
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase()
    .includes(query);
}

function text(value: unknown, max = 80): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Searches entities, flows, flow nodes/dialogue and assets. */
export function searchProject(
  project: Project,
  query: string,
  limit = 40,
): ProjectSearchResult[] {
  const needle = query.trim().toLowerCase();
  const results: ProjectSearchResult[] = [];

  for (const entity of project.entities) {
    if (!includes(needle, [entity.name, entity.id, entity.kind, ...entity.tags])) {
      continue;
    }
    results.push({
      kind: "entity",
      id: entity.id,
      label: entity.name,
      detail: `${entity.kind} · ${entity.id}`,
      group: "엔티티",
    });
  }

  for (const flow of project.flows) {
    if (includes(needle, [flow.name, flow.id])) {
      results.push({
        kind: "flow",
        id: flow.id,
        label: flow.name,
        detail: `${flow.nodes.length} nodes · ${flow.id}`,
        group: "플로우",
      });
    }
  }

  for (const flow of project.flows) {
    for (const node of flow.nodes) {
      const line = text(node.data["text"]);
      const prompt = text(node.data["prompt"]);
      const speaker = text(node.data["speaker"]);
      if (
        !includes(needle, [
          flow.name,
          flow.id,
          node.id,
          node.type,
          node.label,
          line,
          prompt,
          speaker,
        ])
      ) {
        continue;
      }
      const dialogue = node.type === "line" || node.type === "choice";
      results.push({
        kind: "node",
        id: flow.id,
        nodeId: node.id,
        label: line || prompt || node.label || `${node.type} ${node.id}`,
        detail: `${flow.name} · ${node.type} · ${node.id}`,
        group: dialogue ? "대사" : "노드",
      });
    }
  }

  for (const asset of project.assets) {
    if (!includes(needle, [asset.id, asset.logicalPath, asset.kind, ...asset.tags])) {
      continue;
    }
    results.push({
      kind: "asset",
      id: asset.id,
      label: asset.id,
      detail: `${asset.kind} · ${asset.logicalPath}`,
      group: "에셋",
    });
  }

  return results.slice(0, limit);
}
