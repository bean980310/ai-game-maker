import { invoke } from "@tauri-apps/api/core";
import type { ScriptPatch, ScriptResponse } from "@aigm/schema";

export type JobKind = "image" | "voice" | "music" | "script";
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface GeneratedAssetResult {
  assetId: string;
  kind: Exclude<JobKind, "script">;
  mime: string;
  logicalPath: string;
  hash: string;
  bytes: number;
  provider: string;
  model: string;
  prompt: string;
  seed: number | null;
}

export type JobResult = GeneratedAssetResult | ScriptResponse;

export interface JobRecord {
  id: string;
  kind: JobKind;
  status: JobStatus;
  payload: Record<string, unknown>;
  result: JobResult | null;
  error: string | null;
  progress: number;
  createdAt: number;
  updatedAt: number;
}

export function isAssetResult(
  result: JobResult | null,
): result is GeneratedAssetResult {
  return result !== null && "logicalPath" in result;
}

export function isScriptResult(result: JobResult | null): result is ScriptResponse {
  return result !== null && "patch" in result;
}

export type { ScriptPatch, ScriptResponse };

export function enqueueJob(
  kind: JobKind,
  payload: Record<string, unknown>,
): Promise<JobRecord> {
  return invoke<JobRecord>("job_enqueue", { kind, payload });
}

export function getJob(id: string): Promise<JobRecord> {
  return invoke<JobRecord>("job_get", { id });
}

export function listJobs(limit = 20): Promise<JobRecord[]> {
  return invoke<JobRecord[]>("job_list", { limit });
}

export function cancelJob(id: string): Promise<JobRecord> {
  return invoke<JobRecord>("job_cancel", { id });
}

export function fetchAssetPreview(
  root: string,
  logicalPath: string,
): Promise<string | null> {
  return invoke<string | null>("project_asset_preview", { root, logicalPath });
}
