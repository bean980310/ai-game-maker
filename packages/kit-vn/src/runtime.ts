import { Kernel, type CommandContext, type Reducer, type WorldState } from "@aigm/engine";
import type { Flow, Project } from "@aigm/schema";
import { readLineData } from "./components";
import { normalizeVnSave } from "./save";
import { VN_RESOURCE, type VnResource, type VnState } from "./types";

const MAX_TRANSITIONS = 64;
const MAX_HISTORY = 256;

export function createInitialVnState(): VnState {
  return {
    status: "idle",
    flowId: null,
    nodeId: null,
    line: null,
    prompt: null,
    choices: [],
    backgroundId: null,
    history: [],
    backlog: [],
    vars: {},
    error: null,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isVnResource(value: unknown): value is VnResource {
  return isRecord(value) && isRecord(value["flows"]) && isRecord(value["state"]);
}

export function getVnResource(world: WorldState): VnResource {
  const value = world.resources[VN_RESOURCE];
  if (!isVnResource(value)) {
    throw new Error(`world is missing the "${VN_RESOURCE}" resource`);
  }
  return value;
}

/** Flow graphs live inside world state so replay needs no outside input. */
export function createVnResources(project: Project): Record<string, unknown> {
  const flows: Record<string, Flow> = {};
  for (const flow of project.flows) {
    flows[flow.id] = structuredClone(flow);
  }
  return { [VN_RESOURCE]: { flows, state: createInitialVnState() } };
}

function pushHistory(state: VnState, nodeId: string): void {
  state.history.push(nodeId);
  if (state.history.length > MAX_HISTORY) {
    state.history.splice(0, state.history.length - MAX_HISTORY);
  }
}

function pushBacklog(
  state: VnState,
  entry: { nodeId: string; speakerName: string; text: string },
): void {
  state.backlog.push(entry);
  if (state.backlog.length > MAX_HISTORY) {
    state.backlog.splice(0, state.backlog.length - MAX_HISTORY);
  }
}

function fail(ctx: CommandContext, runtime: VnResource, message: string): void {
  const state = runtime.state;
  state.status = "ended";
  state.line = null;
  state.prompt = null;
  state.choices = [];
  state.error = message;
  ctx.emit("vn.error", { message });
}

function findNextNodeId(flow: Flow, nodeId: string): string | null {
  const edge = flow.edges.find((candidate) => candidate.from === nodeId);
  return edge?.to ?? null;
}

function advanceTransient(
  ctx: CommandContext,
  runtime: VnResource,
  flow: Flow,
  nodeId: string,
  depth: number,
): void {
  const nextNodeId = findNextNodeId(flow, nodeId);
  if (!nextNodeId) {
    const state = runtime.state;
    state.status = "ended";
    state.line = null;
    state.choices = [];
    ctx.emit("vn.ended", { nodeId });
    return;
  }
  enterNode(ctx, runtime, flow, nextNodeId, depth + 1);
}

function enterNode(
  ctx: CommandContext,
  runtime: VnResource,
  flow: Flow,
  nodeId: string,
  depth: number,
): void {
  const state = runtime.state;
  if (depth > MAX_TRANSITIONS) {
    fail(ctx, runtime, `transition limit exceeded at node "${nodeId}"`);
    return;
  }

  const node = flow.nodes.find((candidate) => candidate.id === nodeId);
  if (!node) {
    fail(ctx, runtime, `node "${nodeId}" not found in flow "${flow.id}"`);
    return;
  }

  state.flowId = flow.id;
  state.nodeId = node.id;
  state.error = null;
  pushHistory(state, node.id);

  switch (node.type) {
    case "line": {
      const data = readLineData(node);
      const speakerEntity = data.speaker ? ctx.world.entities[data.speaker] : undefined;
      state.status = "line";
      state.line = {
        nodeId: node.id,
        speakerId: data.speaker ?? null,
        speakerName: speakerEntity?.name ?? data.speaker ?? "나레이션",
        text: data.text,
        voiceAssetId: data.voiceAssetId ?? null,
        sfxAssetId: data.sfxAssetId ?? null,
      };
      state.prompt = null;
      state.choices = [];
      if (data.background) {
        state.backgroundId = data.background;
      }
      pushBacklog(state, {
        nodeId: node.id,
        speakerName: state.line.speakerName,
        text: data.text,
      });
      ctx.emit("vn.line", state.line);
      break;
    }
    case "choice": {
      const data = readLineData(node);
      state.status = "choice";
      state.line = null;
      state.prompt = data.prompt ?? node.label ?? "선택";
      state.choices = flow.edges
        .filter((edge) => edge.from === node.id)
        .map((edge, index) => ({
          edgeId: edge.id,
          targetId: edge.to,
          label: edge.label ?? `선택 ${index + 1}`,
        }));
      if (state.choices.length === 0) {
        fail(ctx, runtime, `choice node "${node.id}" has no outgoing edges`);
        break;
      }
      ctx.emit("vn.choice", { prompt: state.prompt, choices: state.choices });
      break;
    }
    case "end": {
      state.status = "ended";
      state.line = null;
      state.prompt = null;
      state.choices = [];
      ctx.emit("vn.ended", { nodeId: node.id });
      break;
    }
    case "bg": {
      state.backgroundId =
        typeof node.data["background"] === "string" ? node.data["background"] : null;
      advanceTransient(ctx, runtime, flow, node.id, depth);
      break;
    }
    case "set": {
      const key = node.data["key"];
      if (typeof key === "string") {
        state.vars[key] = node.data["value"];
      }
      advanceTransient(ctx, runtime, flow, node.id, depth);
      break;
    }
    case "jump": {
      const targetFlowId =
        typeof node.data["flowId"] === "string" ? node.data["flowId"] : flow.id;
      const targetNodeId = typeof node.data["nodeId"] === "string" ? node.data["nodeId"] : null;
      const targetFlow = runtime.flows[targetFlowId];
      if (!targetFlow) {
        fail(ctx, runtime, `jump target flow "${targetFlowId}" not found`);
        break;
      }
      if (!targetNodeId) {
        fail(ctx, runtime, `jump node "${node.id}" is missing a nodeId`);
        break;
      }
      enterNode(ctx, runtime, targetFlow, targetNodeId, depth + 1);
      break;
    }
    default: {
      fail(ctx, runtime, `unsupported node type "${node.type}"`);
      break;
    }
  }
}

function startFlow(
  ctx: CommandContext,
  runtime: VnResource,
  flowId?: string,
  nodeId?: string,
): void {
  const resolvedFlowId = flowId ?? Object.keys(runtime.flows)[0];
  if (!resolvedFlowId) {
    fail(ctx, runtime, "project has no flows");
    return;
  }
  const flow = runtime.flows[resolvedFlowId];
  if (!flow) {
    fail(ctx, runtime, `flow "${resolvedFlowId}" not found`);
    return;
  }
  const entryId = nodeId ?? flow.entryNodeId ?? flow.nodes[0]?.id;
  if (!entryId) {
    fail(ctx, runtime, `flow "${flow.id}" has no nodes`);
    return;
  }
  runtime.state = createInitialVnState();
  ctx.emit("vn.started", { flowId: flow.id, nodeId: entryId });
  enterNode(ctx, runtime, flow, entryId, 0);
}

export function createVnReducers(): Record<string, Reducer> {
  return {
    "vn.start": (payload, ctx) => {
      const { flowId, nodeId } = (payload ?? {}) as { flowId?: string; nodeId?: string };
      startFlow(ctx, getVnResource(ctx.world), flowId, nodeId);
    },

    "vn.advance": (_payload, ctx) => {
      const runtime = getVnResource(ctx.world);
      const state = runtime.state;
      if (state.status !== "line" || !state.nodeId) return;
      const flow = state.flowId ? runtime.flows[state.flowId] : undefined;
      if (!flow) {
        fail(ctx, runtime, `current flow "${state.flowId ?? "?"}" is missing`);
        return;
      }
      advanceTransient(ctx, runtime, flow, state.nodeId, 0);
    },

    "vn.choose": (payload, ctx) => {
      const runtime = getVnResource(ctx.world);
      const state = runtime.state;
      if (state.status !== "choice") return;
      const { targetId, edgeId } = (payload ?? {}) as {
        targetId?: string;
        edgeId?: string;
      };
      const choice = state.choices.find((candidate) =>
        edgeId ? candidate.edgeId === edgeId : candidate.targetId === targetId,
      );
      if (!choice) {
        ctx.emit("vn.invalidChoice", { targetId, edgeId });
        return;
      }
      const flow = state.flowId ? runtime.flows[state.flowId] : undefined;
      if (!flow) {
        fail(ctx, runtime, `current flow "${state.flowId ?? "?"}" is missing`);
        return;
      }
      state.vars["lastChoice"] = choice.label;
      ctx.emit("vn.chosen", { label: choice.label, targetId: choice.targetId });
      enterNode(ctx, runtime, flow, choice.targetId, 0);
    },

    "vn.restart": (_payload, ctx) => {
      const runtime = getVnResource(ctx.world);
      startFlow(ctx, runtime, runtime.state.flowId ?? undefined);
    },

    "vn.load": (payload, ctx) => {
      const runtime = getVnResource(ctx.world);
      const save = normalizeVnSave(payload);
      if (!save) {
        fail(ctx, runtime, "invalid VN save data");
        return;
      }
      runtime.state = save.state;
      ctx.emit("vn.loaded", { nodeId: save.state.nodeId, savedAt: save.savedAt });
    },
  };
}

export interface VnRuntime {
  kernel: Kernel;
  reducers: Record<string, Reducer>;
}

export function createVnRuntime(project: Project, options: { seed?: number } = {}): VnRuntime {
  const reducers = createVnReducers();
  const kernel = Kernel.create({
    seed: options.seed ?? 1,
    entities: project.entities,
    resources: createVnResources(project),
    reducers,
  });
  return { kernel, reducers };
}
