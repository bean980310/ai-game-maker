import { invoke } from "@tauri-apps/api/core";

export interface LlmSettings {
  provider: string;
  url: string;
  model: string;
  apiKey: string;
}

export interface ImageSettings {
  provider: string;
  url: string;
  workflow: string;
}

export interface TtsSettings {
  provider: string;
  url: string;
  model: string;
  voice: string;
  apiKey: string;
}

export interface GenerationSettings {
  baseUrl: string;
  autoStartSidecar: boolean;
  llm: LlmSettings;
  image: ImageSettings;
  tts: TtsSettings;
}

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = {
  baseUrl: "http://127.0.0.1:8787",
  autoStartSidecar: true,
  llm: { provider: "auto", url: "", model: "", apiKey: "" },
  image: { provider: "auto", url: "", workflow: "" },
  tts: { provider: "auto", url: "", model: "", voice: "alloy", apiKey: "" },
};

export interface HealthResponse {
  status: string;
  service: string;
  version: string;
  python: string;
  startedAt: string;
  uptimeS: number;
}

export interface Capability {
  id: string;
  kind: string;
  available: boolean;
  detail: string;
}

export interface CapabilitiesResponse {
  service: string;
  version: string;
  capabilities: Capability[];
}

export function getGenerationSettings(): Promise<GenerationSettings> {
  return invoke<GenerationSettings>("generation_settings_get");
}

export function saveGenerationSettings(
  settings: GenerationSettings,
): Promise<GenerationSettings> {
  return invoke<GenerationSettings>("generation_settings_set", { settings });
}

export function generationHealth(): Promise<HealthResponse> {
  return invoke<HealthResponse>("generation_health");
}

export function generationCapabilities(): Promise<CapabilitiesResponse> {
  return invoke<CapabilitiesResponse>("generation_capabilities");
}
