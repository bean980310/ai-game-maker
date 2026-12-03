import type { Flow, Project } from "@aigm/schema";

/**
 * Pure draft mutators shared by the editor and (later) AI patch application.
 * They operate on an already-cloned Project and never touch the filesystem.
 */

const KIND_DEFAULTS: Record<string, { name: string; components: Record<string, unknown> }> = {
  scene: {
    name: "새 장면",
    components: { "vn.background": { color: "#1a2430", description: "새 장면" } },
  },
  character: {
    name: "새 캐릭터",
    components: { "vn.sprite": { color: "#8fb8ff", expression: "neutral" } },
  },
  prop: {
    name: "새 소품",
    components: { "vn.prop": { label: "소품", color: "#ffd76b" } },
  },
};

function uniqueId(existing: readonly string[], base: string): string {
  let index = 1;
  while (existing.includes(`${base}-${index}`)) {
    index += 1;
  }
  return `${base}-${index}`;
}

function numericSuffixes(ids: readonly string[], prefix: string): number[] {
  return ids
    .map((id) => {
      const match = new RegExp(`^${prefix}-(\\d+)$`).exec(id);
      return match ? Number.parseInt(match[1] ?? "", 10) : 0;
    })
    .filter((value) => Number.isFinite(value) && value > 0);
}

function nextNodeId(flow: Flow): string {
  const suffixes = numericSuffixes(
    flow.nodes.map((node) => node.id),
    "n",
  );
  return `n-${(suffixes.length > 0 ? Math.max(...suffixes) : 0) + 1}`;
}

function nextEdgeId(flow: Flow): string {
  const suffixes = numericSuffixes(
    flow.edges.map((edge) => edge.id),
    "e",
  );
  return `e-${(suffixes.length > 0 ? Math.max(...suffixes) : 0) + 1}`;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function addEntity(draft: Project, kind: string): string {
  const id = uniqueId(
    draft.entities.map((entity) => entity.id),
    kind,
  );
  const defaults = KIND_DEFAULTS[kind] ?? { name: "새 항목", components: {} };
  draft.entities.push({
    id,
    kind,
    name: defaults.name,
    tags: [],
    components: cloneJson(defaults.components),
  });
  return id;
}

export function addFlow(draft: Project, name = "새 플로우"): string {
  const id = uniqueId(
    draft.flows.map((flow) => flow.id),
    "flow",
  );
  draft.flows.push({
    id,
    name,
    entryNodeId: "n-1",
    nodes: [
      { id: "n-1", type: "line", data: { text: "첫 대사" } },
      { id: "n-2", type: "end", data: {} },
    ],
    edges: [{ id: "e-1", from: "n-1", to: "n-2" }],
  });
  return id;
}

/**
 * Inserts a line node just before the terminal (`end`) node and rewires the
 * incoming edge. If the terminal is the entry node, the new node becomes the
 * new entry so the flow stays reachable.
 */
function nodeData(type: string): Record<string, unknown> {
  switch (type) {
    case "line":
      return { text: "" };
    case "choice":
      return { prompt: "" };
    case "bg":
      return { background: "" };
    case "set":
      return { key: "", value: "" };
    case "jump":
      return { flowId: "", nodeId: "" };
    case "end":
      return {};
    default:
      return { text: "" };
  }
}

export function addNode(flow: Flow, type: string): string {
  return insertNodeBeforeTerminal(flow, type);
}

export function addLineNode(flow: Flow): string {
  return insertNodeBeforeTerminal(flow, "line");
}

function insertNodeBeforeTerminal(flow: Flow, type: string): string {
  const id = nextNodeId(flow);
  const newNode = { id, type, data: nodeData(type) };

  const terminal =
    flow.nodes.find((node) => node.type === "end") ??
    flow.nodes.find((node) => !flow.edges.some((edge) => edge.from === node.id));

  if (!terminal) {
    flow.nodes.push(newNode);
    const first = flow.nodes[0];
    if (first && first.id !== newNode.id) {
      flow.edges.push({ id: nextEdgeId(flow), from: first.id, to: newNode.id });
    }
    return id;
  }

  const terminalIndex = flow.nodes.findIndex((node) => node.id === terminal.id);
  flow.nodes.splice(terminalIndex, 0, newNode);

  for (const incoming of flow.edges.filter((edge) => edge.to === terminal.id)) {
    incoming.to = newNode.id;
  }
  flow.edges.push({ id: nextEdgeId(flow), from: newNode.id, to: terminal.id });

  if (flow.entryNodeId === terminal.id || !flow.entryNodeId) {
    flow.entryNodeId = newNode.id;
  }
  return id;
}

export function deleteNode(flow: Flow, nodeId: string): boolean {
  if (flow.nodes.length <= 1) return false;
  const node = flow.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) return false;

  const incoming = flow.edges.find((edge) => edge.to === nodeId);
  const outgoing = flow.edges.find((edge) => edge.from === nodeId);

  flow.nodes = flow.nodes.filter((candidate) => candidate.id !== nodeId);
  flow.edges = flow.edges.filter((edge) => edge.from !== nodeId && edge.to !== nodeId);

  if (incoming && outgoing) {
    flow.edges.push({
      id: nextEdgeId(flow),
      from: incoming.from,
      to: outgoing.to,
      label: incoming.label,
    });
  }

  if (flow.entryNodeId === nodeId) {
    flow.entryNodeId = flow.nodes[0]?.id;
  }
  return true;
}

export function addAsset(draft: Project): string {
  const id = uniqueId(
    draft.assets.map((asset) => asset.id),
    "asset",
  );
  draft.assets.push({
    id,
    kind: "image",
    logicalPath: `assets/images/${id}.png`,
    tags: [],
  });
  return id;
}
