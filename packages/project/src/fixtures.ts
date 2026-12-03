import { ProjectSchema, SCHEMA_VERSION, type Project } from "@aigm/schema";

/**
 * A tiny VN used by the S1 harness and tests. It exercises entities, flows,
 * choices, and component payloads without depending on generated assets.
 */
export function createDemoProject(now: string = new Date().toISOString()): Project {
  return ProjectSchema.parse({
    meta: {
      id: "demo-vn",
      name: "별빛 우체국",
      description: "주소 없는 편지를 둘러싼 짧은 비주얼 노벨 데모.",
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      defaultLocale: "ko",
      appVersion: "dev",
    },
    settings: {
      genre: "vn",
      resolution: { width: 1920, height: 1080 },
    },
    entities: [
      {
        id: "scene-rooftop",
        kind: "scene",
        name: "옥상",
        tags: ["night"],
        components: {
          "vn.background": {
            color: "#0f1720",
            description: "별이 보이는 밤의 옥상",
          },
        },
      },
      {
        id: "char-lina",
        kind: "character",
        name: "리나",
        tags: ["protagonist"],
        components: {
          "vn.sprite": { color: "#7cf5c4", expression: "smile", voice: "lina" },
        },
      },
      {
        id: "char-noah",
        kind: "character",
        name: "노아",
        tags: ["friend"],
        components: {
          "vn.sprite": { color: "#8fb8ff", expression: "neutral", voice: "noah" },
        },
      },
      {
        id: "prop-letter",
        kind: "prop",
        name: "별빛 편지",
        tags: [],
        components: {
          "vn.prop": { label: "별빛 편지", color: "#ffd76b" },
        },
      },
    ],
    flows: [
      {
        id: "flow-intro",
        name: "인트로",
        entryNodeId: "n-1",
        nodes: [
          {
            id: "n-1",
            type: "line",
            data: { speaker: "char-lina", text: "오늘도 별빛이 우체국에 내려앉았어." },
          },
          {
            id: "n-2",
            type: "line",
            data: { speaker: "char-noah", text: "이 편지... 주소가 없는데?" },
          },
          {
            id: "n-3",
            type: "choice",
            data: { prompt: "편지를 어떻게 할까?" },
          },
          {
            id: "n-4",
            type: "line",
            label: "뜯어본다",
            data: { speaker: "char-lina", text: "뜯어보자. 별빛이 답을 알려줄 거야." },
          },
          {
            id: "n-5",
            type: "line",
            label: "보낸다",
            data: { speaker: "char-noah", text: "아니, 주소를 찾아서 보내자." },
          },
          {
            id: "n-6",
            type: "end",
            data: {},
          },
        ],
        edges: [
          { id: "e-1", from: "n-1", to: "n-2" },
          { id: "e-2", from: "n-2", to: "n-3" },
          { id: "e-3", from: "n-3", to: "n-4", label: "뜯어본다" },
          { id: "e-4", from: "n-3", to: "n-5", label: "보낸다" },
          { id: "e-5", from: "n-4", to: "n-6" },
          { id: "e-6", from: "n-5", to: "n-6" },
        ],
      },
    ],
    assets: [
      {
        id: "asset-bg-rooftop",
        kind: "image",
        logicalPath: "assets/images/rooftop-night.png",
        tags: ["background", "night"],
        provenance: {
          provider: "placeholder",
          model: "none",
          prompt: "별이 보이는 밤의 옥상",
          seed: 11,
          license: "placeholder",
        },
      },
      {
        id: "asset-lina-neutral",
        kind: "image",
        logicalPath: "assets/images/lina-neutral.png",
        tags: ["character", "lina"],
        provenance: {
          provider: "placeholder",
          model: "none",
          prompt: "리나, 미소, 정면",
          seed: 12,
          license: "placeholder",
        },
      },
      {
        id: "asset-lina-voice",
        kind: "voice",
        logicalPath: "assets/voice/lina-intro.ogg",
        tags: ["lina", "intro"],
        provenance: {
          provider: "placeholder",
          model: "none",
          prompt: "리나 인트로 보이스",
          license: "placeholder",
        },
      },
    ],
  });
}

function shortHash(value: string): string {
  let hash = 5381;
  for (const character of value) {
    hash = (hash * 33 + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash.toString(36).slice(0, 6);
}

/** File-safe project id derived from a display name. */
export function projectIdFromName(
  name: string,
  now: string = new Date().toISOString(),
): string {
  const trimmed = name.trim() || "새 프로젝트";
  const slug = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    .slice(0, 48);
  return slug || `project-${now.replace(/\D/g, "").slice(0, 14)}-${shortHash(trimmed)}`;
}

/**
 * Blank VN project for the "new project" flow. Korean names fall back to a
 * timestamped id because project ids double as file names.
 */
export function createBlankProject(
  name: string,
  now: string = new Date().toISOString(),
): Project {
  const trimmed = name.trim() || "새 프로젝트";
  const id = projectIdFromName(trimmed, now);
  return ProjectSchema.parse({
    meta: {
      id,
      name: trimmed,
      description: "",
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      defaultLocale: "ko",
      appVersion: "dev",
    },
    settings: { genre: "vn" },
    entities: [],
    flows: [],
    assets: [],
  });
}
