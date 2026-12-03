import { ProjectSchema, SCHEMA_VERSION, type Project } from "@aigm/schema";
import { createBlankProject, createDemoProject, projectIdFromName } from "./fixtures";

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
}

export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  {
    id: "blank-vn",
    name: "빈 비주얼 노벨",
    description: "장면·캐릭터 없이 바로 시작하는 빈 프로젝트입니다.",
  },
  {
    id: "demo-vn",
    name: "별빛 우체국 데모",
    description: "장면, 캐릭터, 선택지 플로우가 들어 있는 VN 예제입니다.",
  },
  {
    id: "tcg-starter",
    name: "TCG 스타터",
    description: "기본 카드 4종과 커스텀 카드 1장이 있는 카드 게임 템플릿입니다.",
  },
];

export type ProjectTemplateId = "blank-vn" | "demo-vn" | "tcg-starter";

/**
 * Creates a project from a built-in template. The caller picks the directory;
 * this function only owns the document shape.
 */
export function createProjectFromTemplate(
  templateId: string,
  name: string,
  now: string = new Date().toISOString(),
  appVersion = "dev",
): Project {
  const trimmed = name.trim() || "새 프로젝트";

  if (templateId === "blank-vn") {
    const project = createBlankProject(trimmed, now);
    project.meta.appVersion = appVersion;
    return project;
  }

  if (templateId === "demo-vn") {
    const project = createDemoProject(now);
    project.meta.id = projectIdFromName(trimmed, now);
    project.meta.name = trimmed;
    project.meta.createdAt = now;
    project.meta.updatedAt = now;
    project.meta.appVersion = appVersion;
    return ProjectSchema.parse(project);
  }

  if (templateId === "tcg-starter") {
    return ProjectSchema.parse({
      meta: {
        id: projectIdFromName(trimmed, now),
        name: trimmed,
        description: "기본 카드와 커스텀 카드가 있는 TCG 프로젝트.",
        schemaVersion: SCHEMA_VERSION,
        createdAt: now,
        updatedAt: now,
        defaultLocale: "ko",
        appVersion,
      },
      settings: { genre: "tcg" },
      entities: [
        {
          id: "card-1",
          kind: "card",
          name: "별빛 수호자",
          tags: ["custom"],
          components: {
            "tcg.card": {
              cost: 4,
              attack: 5,
              health: 5,
              text: "별빛으로 아군을 지킨다.",
              artAssetId: null,
              rarity: "rare",
              keywords: ["taunt"],
            },
          },
        },
        {
          id: "card-2",
          kind: "card",
          name: "별빛 화살",
          tags: ["custom"],
          components: {
            "tcg.card": {
              cost: 1,
              attack: 0,
              health: 1,
              text: "적 영웅에게 2 피해.",
              artAssetId: null,
              kind: "spell",
              spell: { kind: "damage", amount: 2 },
              rarity: "common",
            },
          },
        },
      ],
      flows: [],
      assets: [],
    });
  }

  throw new Error(`unknown project template: ${templateId}`);
}

/** Clones a project with a fresh identity for the duplicate flow. */
export function duplicateProjectDocument(
  project: Project,
  name: string,
  now: string = new Date().toISOString(),
  appVersion = "dev",
): Project {
  const trimmed = name.trim() || `${project.meta.name} 복사본`;
  return ProjectSchema.parse({
    ...project,
    meta: {
      ...project.meta,
      id: projectIdFromName(trimmed, now),
      name: trimmed,
      createdAt: now,
      updatedAt: now,
      appVersion,
    },
  });
}
