import type { WorldState } from "@aigm/engine";
import {
  VN_RESOURCE,
  type VnBacklogEntry,
  type VnChoice,
  type VnLine,
  type VnState,
  type VnStatus,
} from "./types";

export const VN_SAVE_VERSION = 1;
const MAX_SAVE_ENTRIES = 256;
const MAX_CHOICES = 64;
const MAX_TEXT = 4000;

export interface VnSave {
  version: number;
  savedAt: number;
  state: VnState;
}

/** localStorage key shared by the studio preview and the exported player. */
export function vnSaveKey(projectId: string): string {
  return `aigm.vn.save.v1:${projectId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.slice(0, MAX_TEXT) : fallback;
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value.slice(0, MAX_TEXT) : null;
}

function isStatus(value: unknown): value is VnStatus {
  return value === "idle" || value === "line" || value === "choice" || value === "ended";
}

function emptyState(): VnState {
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

function normalizeLine(value: unknown): VnLine | null {
  if (!isRecord(value)) return null;
  const nodeId = nullableText(value["nodeId"]);
  if (!nodeId) return null;
  return {
    nodeId,
    speakerId: nullableText(value["speakerId"]),
    speakerName: text(value["speakerName"], "나레이션"),
    text: text(value["text"]),
    voiceAssetId: nullableText(value["voiceAssetId"]),
    sfxAssetId: nullableText(value["sfxAssetId"]),
  };
}

function normalizeChoices(value: unknown): VnChoice[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): VnChoice[] => {
      if (!isRecord(entry)) return [];
      const edgeId = nullableText(entry["edgeId"]);
      const targetId = nullableText(entry["targetId"]);
      if (!edgeId || !targetId) return [];
      return [{ edgeId, targetId, label: text(entry["label"], targetId) }];
    })
    .slice(0, MAX_CHOICES);
}

function normalizeBacklog(value: unknown): VnBacklogEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): VnBacklogEntry[] => {
      if (!isRecord(entry)) return [];
      const nodeId = nullableText(entry["nodeId"]);
      if (!nodeId) return [];
      return [
        {
          nodeId,
          speakerName: text(entry["speakerName"], "나레이션"),
          text: text(entry["text"]),
        },
      ];
    })
    .slice(-MAX_SAVE_ENTRIES);
}

export function normalizeVnState(value: unknown): VnState | null {
  if (!isRecord(value)) return null;
  const vars = isRecord(value["vars"]) ? { ...value["vars"] } : {};
  return {
    status: isStatus(value["status"]) ? value["status"] : "idle",
    flowId: nullableText(value["flowId"]),
    nodeId: nullableText(value["nodeId"]),
    line: normalizeLine(value["line"]),
    prompt: nullableText(value["prompt"]),
    choices: normalizeChoices(value["choices"]),
    backgroundId: nullableText(value["backgroundId"]),
    history: Array.isArray(value["history"])
      ? value["history"]
          .filter((entry): entry is string => typeof entry === "string")
          .slice(-MAX_SAVE_ENTRIES)
      : [],
    backlog: normalizeBacklog(value["backlog"]),
    vars,
    error: nullableText(value["error"]),
  };
}

export function normalizeVnSave(value: unknown): VnSave | null {
  if (!isRecord(value) || value["version"] !== VN_SAVE_VERSION) return null;
  const state = normalizeVnState(value["state"]);
  if (!state) return null;
  const savedAt =
    typeof value["savedAt"] === "number" && Number.isFinite(value["savedAt"])
      ? value["savedAt"]
      : Date.now();
  return { version: VN_SAVE_VERSION, savedAt, state };
}

export function snapshotVnSave(state: VnState, now = Date.now()): VnSave {
  return { version: VN_SAVE_VERSION, savedAt: now, state: structuredClone(state) };
}

export function snapshotVnSaveFromWorld(world: WorldState, now = Date.now()): VnSave {
  const resource = world.resources[VN_RESOURCE];
  const state =
    isRecord(resource) && isRecord(resource["state"])
      ? normalizeVnState(resource["state"])
      : null;
  return snapshotVnSave(state ?? emptyState(), now);
}
