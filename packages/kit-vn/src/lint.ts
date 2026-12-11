import type { Project } from "@aigm/schema";
import { readLineData } from "./components";

export type VnLintSeverity = "error" | "warning";

export interface VnLintIssue {
  severity: VnLintSeverity;
  code: string;
  message: string;
  flowId: string;
  nodeId?: string;
}

export interface VnLintReport {
  issues: VnLintIssue[];
  errors: VnLintIssue[];
  warnings: VnLintIssue[];
}

function issue(
  severity: VnLintSeverity,
  code: string,
  message: string,
  flowId: string,
  nodeId?: string,
): VnLintIssue {
  return { severity, code, message, flowId, ...(nodeId ? { nodeId } : {}) };
}

/**
 * Static checks for VN flows: entry points, dangling edges, missing speakers
 * and assets, unreachable nodes and incomplete choice nodes.
 */
export function lintVnProject(project: Project): VnLintReport {
  const issues: VnLintIssue[] = [];
  const entityById = new Map(project.entities.map((entity) => [entity.id, entity]));
  const assetById = new Map(project.assets.map((asset) => [asset.id, asset]));
  const flowById = new Map(project.flows.map((flow) => [flow.id, flow]));

  for (const flow of project.flows) {
    const nodeById = new Map(flow.nodes.map((node) => [node.id, node]));
    if (nodeById.size !== flow.nodes.length) {
      issues.push(
        issue("error", "duplicate-nodes", "같은 id의 노드가 중복되었습니다.", flow.id),
      );
    }

    if (!flow.entryNodeId) {
      issues.push(issue("error", "missing-entry", "엔트리 노드가 없습니다.", flow.id));
    } else if (!nodeById.has(flow.entryNodeId)) {
      issues.push(
        issue(
          "error",
          "invalid-entry",
          `엔트리 노드 "${flow.entryNodeId}"를 찾을 수 없습니다.`,
          flow.id,
        ),
      );
    }

    for (const edge of flow.edges) {
      if (!nodeById.has(edge.from)) {
        issues.push(
          issue(
            "error",
            "dangling-edge",
            `엣지 ${edge.id}의 출발 노드 ${edge.from}가 없습니다.`,
            flow.id,
          ),
        );
      }
      if (!nodeById.has(edge.to)) {
        issues.push(
          issue(
            "error",
            "dangling-edge",
            `엣지 ${edge.id}의 도착 노드 ${edge.to}가 없습니다.`,
            flow.id,
          ),
        );
      }
    }

    for (const node of flow.nodes) {
      if (node.type === "line") {
        const data = readLineData(node);
        if (!data.text.trim()) {
          issues.push(
            issue("warning", "empty-line", "대사가 비어 있습니다.", flow.id, node.id),
          );
        }
        if (data.speaker) {
          const speaker = entityById.get(data.speaker);
          if (!speaker) {
            issues.push(
              issue(
                "error",
                "missing-speaker",
                `화자 "${data.speaker}"를 찾을 수 없습니다.`,
                flow.id,
                node.id,
              ),
            );
          } else if (speaker.kind !== "character") {
            issues.push(
              issue(
                "warning",
                "speaker-kind",
                `"${speaker.name}"는 character 엔티티가 아닙니다.`,
                flow.id,
                node.id,
              ),
            );
          }
        }
        if (data.background && !entityById.has(data.background)) {
          issues.push(
            issue(
              "warning",
              "missing-background",
              `배경 "${data.background}"를 찾을 수 없습니다.`,
              flow.id,
              node.id,
            ),
          );
        }
        if (data.voiceAssetId && !assetById.has(data.voiceAssetId)) {
          issues.push(
            issue(
              "warning",
              "missing-voice",
              `보이스 에셋 "${data.voiceAssetId}"를 찾을 수 없습니다.`,
              flow.id,
              node.id,
            ),
          );
        }
        if (data.sfxAssetId && !assetById.has(data.sfxAssetId)) {
          issues.push(
            issue(
              "warning",
              "missing-sfx",
              `SFX 에셋 "${data.sfxAssetId}"를 찾을 수 없습니다.`,
              flow.id,
              node.id,
            ),
          );
        }
        for (const spriteId of data.sprites ?? []) {
          if (!entityById.has(spriteId)) {
            issues.push(
              issue(
                "warning",
                "missing-sprite",
                `스프라이트 "${spriteId}"를 찾을 수 없습니다.`,
                flow.id,
                node.id,
              ),
            );
          }
        }
      } else if (node.type === "choice") {
        const outgoing = flow.edges.filter((edge) => edge.from === node.id);
        if (outgoing.length === 0) {
          issues.push(
            issue(
              "error",
              "choice-without-branches",
              "선택지 노드에 나가는 엣지가 없습니다.",
              flow.id,
              node.id,
            ),
          );
        }
        if (outgoing.some((edge) => !edge.label?.trim())) {
          issues.push(
            issue(
              "warning",
              "choice-label",
              "선택지 엣지에 라벨이 없습니다.",
              flow.id,
              node.id,
            ),
          );
        }
      } else if (node.type === "bg") {
        const background = node.data["background"];
        if (typeof background !== "string" || !background) {
          issues.push(
            issue("warning", "bg-empty", "배경 노드에 배경이 없습니다.", flow.id, node.id),
          );
        } else if (!entityById.has(background)) {
          issues.push(
            issue(
              "warning",
              "bg-missing",
              `배경 "${background}"를 찾을 수 없습니다.`,
              flow.id,
              node.id,
            ),
          );
        }
      } else if (node.type === "set") {
        if (typeof node.data["key"] !== "string" || !node.data["key"]) {
          issues.push(
            issue("warning", "set-empty", "set 노드에 key가 없습니다.", flow.id, node.id),
          );
        }
      } else if (node.type === "jump") {
        const targetFlowId = node.data["flowId"];
        const targetNodeId = node.data["nodeId"];
        if (typeof targetFlowId !== "string" || !flowById.has(targetFlowId)) {
          issues.push(
            issue(
              "error",
              "jump-flow",
              `이동할 플로우 "${String(targetFlowId ?? "")}"가 없습니다.`,
              flow.id,
              node.id,
            ),
          );
        } else if (
          typeof targetNodeId !== "string" ||
          !flowById.get(targetFlowId)?.nodes.some((candidate) => candidate.id === targetNodeId)
        ) {
          issues.push(
            issue(
              "error",
              "jump-node",
              `이동할 노드 "${String(targetNodeId ?? "")}"가 없습니다.`,
              flow.id,
              node.id,
            ),
          );
        }
      }
    }

    if (!flow.nodes.some((node) => node.type === "end")) {
      issues.push(issue("warning", "no-end", "end 노드가 없습니다.", flow.id));
    }
    if (!flow.nodes.some((node) => node.type === "line")) {
      issues.push(issue("warning", "no-lines", "line 노드가 없습니다.", flow.id));
    }

    if (flow.entryNodeId && nodeById.has(flow.entryNodeId)) {
      const reachable = new Set<string>();
      const queue = [flow.entryNodeId];
      while (queue.length > 0) {
        const current = queue.shift() as string;
        if (reachable.has(current)) continue;
        reachable.add(current);
        for (const edge of flow.edges) {
          if (edge.from === current && nodeById.has(edge.to)) {
            queue.push(edge.to);
          }
        }
      }
      for (const node of flow.nodes) {
        if (!reachable.has(node.id)) {
          issues.push(
            issue(
              "warning",
              "unreachable",
              `노드 "${node.id}"에 엔트리에서 도달할 수 없습니다.`,
              flow.id,
              node.id,
            ),
          );
        }
      }
    }
  }

  const errors = issues.filter((entry) => entry.severity === "error");
  const warnings = issues.filter((entry) => entry.severity === "warning");
  return { issues, errors, warnings };
}
