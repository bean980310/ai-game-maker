import type { Project, ScriptPatch } from "@aigm/schema";

export interface ApplyScriptPatchResult {
  flowId: string;
  addedEntities: string[];
  skippedEntities: string[];
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isFileSafeId(value: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value);
}

/** Picks a non-colliding flow id from the AI hint. */
export function nextScriptFlowId(project: Project, hint = "flow-ai"): string {
  const base = isFileSafeId(hint) ? hint : "flow-ai";
  let candidate = base;
  let index = 2;
  while (project.flows.some((flow) => flow.id === candidate)) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  return candidate;
}

/**
 * Applies a validated AI patch to a draft project.
 *
 * - Entities whose id already exists are skipped (the AI is told to reuse them).
 * - Node/edge ids are kept; the schema already guaranteed graph consistency.
 * - If the caller passes a flow id that collides, a suffixed id is chosen.
 */
export function applyScriptPatch(
  draft: Project,
  patch: ScriptPatch,
  flowId?: string,
): ApplyScriptPatchResult {
  const addedEntities: string[] = [];
  const skippedEntities: string[] = [];

  for (const entity of patch.entities) {
    if (draft.entities.some((existing) => existing.id === entity.id)) {
      skippedEntities.push(entity.id);
      continue;
    }
    draft.entities.push({
      id: entity.id,
      kind: entity.kind,
      name: entity.name,
      tags: [...entity.tags],
      components: cloneJson(entity.components),
    });
    addedEntities.push(entity.id);
  }

  const resolvedFlowId = nextScriptFlowId(draft, flowId ?? patch.flow.idHint);
  const nodes = patch.flow.nodes.map((node) => ({
    id: node.id,
    type: node.type,
    ...(node.label == null ? {} : { label: node.label }),
    data: cloneJson(node.data),
  }));
  const edges = patch.flow.edges.map((edge) => ({
    id: edge.id,
    from: edge.from,
    to: edge.to,
    ...(edge.label == null ? {} : { label: edge.label }),
  }));
  const entryNodeId = nodes.some((node) => node.id === patch.flow.entryNodeId)
    ? patch.flow.entryNodeId
    : (nodes[0]?.id ?? patch.flow.entryNodeId);

  draft.flows.push({
    id: resolvedFlowId,
    name: patch.flow.name,
    entryNodeId,
    nodes,
    edges,
  });

  return { flowId: resolvedFlowId, addedEntities, skippedEntities };
}
