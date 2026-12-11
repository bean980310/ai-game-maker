import type { Flow } from "@aigm/schema";

/** Key under `world.resources` that holds the VN runtime. */
export const VN_RESOURCE = "kit.vn";

export const VN_COMPONENT = {
  background: "vn.background",
  sprite: "vn.sprite",
} as const;

export type VnStatus = "idle" | "line" | "choice" | "ended";

export interface VnLine {
  nodeId: string;
  speakerId: string | null;
  speakerName: string;
  text: string;
  voiceAssetId: string | null;
  sfxAssetId: string | null;
}

export interface VnChoice {
  edgeId: string;
  targetId: string;
  label: string;
}

export interface VnBacklogEntry {
  nodeId: string;
  speakerName: string;
  text: string;
}

export interface VnState {
  status: VnStatus;
  flowId: string | null;
  nodeId: string | null;
  line: VnLine | null;
  prompt: string | null;
  choices: VnChoice[];
  backgroundId: string | null;
  history: string[];
  backlog: VnBacklogEntry[];
  vars: Record<string, unknown>;
  error: string | null;
}

export interface VnResource {
  /** Flow graphs are part of world state so replay needs no external input. */
  flows: Record<string, Flow>;
  state: VnState;
}

export interface VnBackgroundView {
  entityId: string | null;
  label: string;
  color: string;
  imageAssetId: string | null;
  musicAssetId: string | null;
}

export interface VnSpriteView {
  entityId: string;
  name: string;
  color: string;
  expression: string;
  speaking: boolean;
  imageAssetId: string | null;
}

/** Presentation-ready snapshot consumed by the renderer. */
export interface VnView {
  status: VnStatus;
  flowId: string | null;
  nodeId: string | null;
  speaker: { id: string; name: string } | null;
  text: string | null;
  voiceAssetId: string | null;
  sfxAssetId: string | null;
  prompt: string | null;
  choices: VnChoice[];
  background: VnBackgroundView | null;
  sprites: VnSpriteView[];
  history: string[];
  backlog: VnBacklogEntry[];
  error: string | null;
}
