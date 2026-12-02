import {
  ScriptResponseSchema,
  type Project,
  type ScriptNode,
  type ScriptResponse,
} from "@aigm/schema";
import { isTauri } from "@tauri-apps/api/core";
import { useState } from "react";
import { isScriptResult } from "../lib/jobs";
import { useGenerationJob } from "./useGenerationJob";

interface AiStoryPanelProps {
  project: Project;
  onApply: (response: ScriptResponse) => void;
}

function nodeSummary(node: ScriptNode, entityNames: Map<string, string>): string {
  if (node.type === "line") {
    const speaker =
      typeof node.data["speaker"] === "string"
        ? (entityNames.get(node.data["speaker"]) ?? node.data["speaker"])
        : "나레이션";
    const text = typeof node.data["text"] === "string" ? node.data["text"] : "";
    return `${speaker}: ${text}`;
  }
  if (node.type === "choice") {
    return `질문 · ${String(node.data["prompt"] ?? "")}`;
  }
  if (node.type === "end") return "종료";
  if (node.type === "bg") return `배경 → ${String(node.data["background"] ?? "—")}`;
  if (node.type === "jump") return `점프 → ${String(node.data["nodeId"] ?? "—")}`;
  return node.type;
}

function ScriptPreview({
  project,
  response,
  onApply,
}: {
  project: Project;
  response: ScriptResponse;
  onApply: (response: ScriptResponse) => void;
}) {
  const { patch } = response;
  const entityNames = new Map(
    [...project.entities, ...patch.entities].map((entity) => [entity.id, entity.name]),
  );
  const existingIds = new Set(project.entities.map((entity) => entity.id));
  const added = patch.entities.filter((entity) => !existingIds.has(entity.id));
  const skipped = patch.entities.length - added.length;

  return (
    <div className="ai-result">
      <div className="ai-result-head">
        <div>
          <span className="inspector-kicker">PATCH PREVIEW</span>
          <h3>{patch.summary}</h3>
          <p className="panel-sub">
            {response.provider} · {response.model} · {patch.flow.nodes.length} nodes ·{" "}
            {patch.flow.edges.length} edges
          </p>
        </div>
        <button
          type="button"
          className="toolbar-button primary"
          onClick={() => onApply(response)}
        >
          프로젝트에 적용
        </button>
      </div>

      <p className="ai-diff-note">
        적용 시 새 플로우 <strong>1</strong>개, 새 엔티티 <strong>{added.length}</strong>개가
        추가됩니다. {skipped > 0 && `기존 id ${skipped}개는 건너뜁니다.`} 적용 전에는 프로젝트가
        바뀌지 않습니다.
      </p>

      <div className="ai-section">
        <h4>
          새 엔티티 <span className="count">{patch.entities.length}</span>
        </h4>
        {patch.entities.length === 0 ? (
          <p className="inspector-hint">기존 엔티티만 사용합니다.</p>
        ) : (
          <ul className="entity-list">
            {patch.entities.map((entity) => {
              const collision = existingIds.has(entity.id);
              return (
                <li key={entity.id} className="entity-chip">
                  <code>{entity.id}</code>
                  <span>{entity.name}</span>
                  <em>{collision ? "기존 id · 건너뜀" : entity.kind}</em>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="ai-section">
        <h4>
          플로우 <span className="count">{patch.flow.nodes.length}</span>
        </h4>
        <div className="ai-flow-meta">
          <code>{patch.flow.idHint}</code>
          <span>{patch.flow.name}</span>
          <span>entry {patch.flow.entryNodeId}</span>
        </div>
        <table className="story-table ai-node-table">
          <thead>
            <tr>
              <th className="cell-index">#</th>
              <th className="cell-type">type</th>
              <th>content</th>
              <th className="cell-label">label</th>
            </tr>
          </thead>
          <tbody>
            {patch.flow.nodes.map((node, index) => (
              <tr key={node.id}>
                <td className="cell-index">{index + 1}</td>
                <td>
                  <span className={`node-type node-type-${node.type}`}>{node.type}</span>
                </td>
                <td className="ai-node-content">{nodeSummary(node, entityNames)}</td>
                <td>{node.label ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AiStoryPanel({ project, onApply }: AiStoryPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<ScriptResponse | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const job = useGenerationJob();
  const canGenerate = isTauri();

  const generate = async () => {
    setValidationError(null);
    setResult(null);
    const final = await job.run("script", {
      prompt: prompt.trim(),
      locale: project.meta.defaultLocale,
      existing: {
        entities: project.entities.map((entity) => ({
          id: entity.id,
          name: entity.name,
          kind: entity.kind,
        })),
        flows: project.flows.map((flow) => ({ id: flow.id, name: flow.name })),
      },
    });
    if (final?.status !== "succeeded") return;
    if (!isScriptResult(final.result)) {
      setValidationError("생성 결과가 스크립트 패치가 아닙니다.");
      return;
    }

    // Defense in depth: validate the Rust-side JSON before touching the project.
    const parsed = ScriptResponseSchema.safeParse(final.result);
    if (!parsed.success) {
      setValidationError(
        parsed.error.issues
          .map((issue) => `${issue.path.join(".") || "patch"}: ${issue.message}`)
          .join("\n"),
      );
      return;
    }
    setResult(parsed.data);
  };

  return (
    <div className="ai-layout">
      <section className="ai-panel">
        <div className="panel-head">
          <div>
            <h2>AI 스토리</h2>
            <p className="panel-sub">
              구조화된 패치를 생성하고, 미리 본 뒤에만 프로젝트에 적용합니다.
            </p>
          </div>
        </div>

        {!canGenerate && (
          <p className="inspector-hint">
            브라우저 모드에서는 생성할 수 없습니다. `pnpm dev`로 데스크탑 앱을 여세요.
          </p>
        )}

        <div className="field">
          <span className="field-label">프롬프트</span>
          <textarea
            className="textarea-input ai-prompt"
            value={prompt}
            placeholder="예: 별빛 우체국에서 리나와 노아가 주소 없는 편지를 발견하는 첫 장면"
            onChange={(event) => setPrompt(event.target.value)}
          />
        </div>

        <div className="ai-actions">
          <button
            type="button"
            className="toolbar-button primary"
            disabled={!canGenerate || job.busy || prompt.trim().length === 0}
            onClick={() => void generate()}
          >
            {job.busy
              ? `생성 중 ${Math.round((job.job?.progress ?? 0) * 100)}%`
              : "스토리 생성"}
          </button>
          <button
            type="button"
            className="toolbar-button"
            disabled={!result}
            onClick={() => setResult(null)}
          >
            미리보기 지우기
          </button>
        </div>

        {job.error && <p className="generation-error">{job.error}</p>}
        {validationError && <pre className="generation-error">{validationError}</pre>}

        <div className="ai-hint-block">
          <span className="field-label">동작 방식</span>
          <p className="inspector-hint">
            Python이 LLM(OpenAI-compatible) 또는 mock provider로 패치를 만들고, Rust 큐가 결과를
            검증해 전달합니다. 적용은 Undo 가능한 편집 연산으로 처리됩니다.
          </p>
        </div>
      </section>

      <section className="ai-panel ai-preview-panel">
        {result ? (
          <ScriptPreview project={project} response={result} onApply={onApply} />
        ) : (
          <div className="ai-empty">
            <span className="inspector-kicker">PATCH PREVIEW</span>
            <p>생성 결과가 여기에 표시됩니다.</p>
            <p className="inspector-hint">
              요약, 새 엔티티, 노드/엣지, id 충돌 여부를 확인한 뒤 적용하세요.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
