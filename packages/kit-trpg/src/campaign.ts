/** Component keys for campaign data stored on project entities. */
export const TRPG_SCENE_COMPONENT = "trpg.scene";
export const TRPG_NPC_COMPONENT = "trpg.npc";

export interface TrpgCampaignSource {
  id: string;
  name: string;
  components?: Record<string, unknown>;
}

export interface TrpgSceneView {
  id: string;
  name: string;
  summary: string;
}

export interface TrpgNpcView {
  id: string;
  name: string;
  role: string;
  notes: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function component(source: TrpgCampaignSource, key: string): Record<string, unknown> {
  const raw = source.components?.[key];
  return isRecord(raw) ? raw : {};
}

export function readTrpgScene(source: TrpgCampaignSource): TrpgSceneView {
  const data = component(source, TRPG_SCENE_COMPONENT);
  return {
    id: source.id,
    name: source.name.trim().slice(0, 80) || source.id,
    summary: text(data["summary"], 600),
  };
}

export function readTrpgNpc(source: TrpgCampaignSource): TrpgNpcView {
  const data = component(source, TRPG_NPC_COMPONENT);
  return {
    id: source.id,
    name: source.name.trim().slice(0, 80) || source.id,
    role: text(data["role"], 80),
    notes: text(data["notes"], 600),
  };
}
