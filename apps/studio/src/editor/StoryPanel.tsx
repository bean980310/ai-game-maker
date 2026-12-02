import type { FlowNode, Project } from "@aigm/schema";
import type { Selection } from "./useProjectEditor";

interface StoryPanelProps {
  project: Project;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
  onAddFlow: () => void;
  onAddLine: (flowId: string) => void;
  onDeleteNode: (flowId: string, nodeId: string) => void;
}

function dataString(node: FlowNode, key: string): string {
  const value = node.data[key];
  return typeof value === "string" ? value : "";
}

export function StoryPanel({
  project,
  selection,
  onSelect,
  onUpdate,
  onAddFlow,
  onAddLine,
  onDeleteNode,
}: StoryPanelProps) {
  const selectedFlowId =
    selection?.kind === "flow" ? selection.id : (project.flows[0]?.id ?? null);
  const flow = project.flows.find((candidate) => candidate.id === selectedFlowId);
  const characters = project.entities.filter((entity) => entity.kind === "character");

  if (!flow) {
    return (
      <div className="story-panel">
        <div className="panel-empty">
          <h2>플로우가 없습니다</h2>
          <p>새 플로우를 만들고 라인 노드를 추가해 첫 장면을 작성하세요.</p>
          <button type="button" className="toolbar-button primary" onClick={onAddFlow}>
            + 새 플로우
          </button>
        </div>
      </div>
    );
  }

  const mutateFlow = (mutate: (draft: Project) => void, key?: string) => {
    onUpdate((draft) => mutate(draft), key);
  };

  const mutateNode = (
    nodeId: string,
    mutate: (node: FlowNode) => void,
    key?: string,
  ) => {
    onUpdate((draft) => {
      const targetFlow = draft.flows.find((candidate) => candidate.id === flow.id);
      const node = targetFlow?.nodes.find((candidate) => candidate.id === nodeId);
      if (node) mutate(node);
    }, key);
  };

  const isNodeSelected = (nodeId: string) =>
    selection?.kind === "flow" && selection.id === flow.id && selection.nodeId === nodeId;

  return (
    <div className="story-panel">
      <div className="panel-head">
        <div>
          <h2>스토리</h2>
          <p className="panel-sub">
            {flow.nodes.length} nodes · {flow.edges.length} edges · entry{" "}
            {flow.entryNodeId ?? "—"}
          </p>
        </div>
        <div className="panel-actions">
          <button type="button" className="toolbar-button" onClick={onAddFlow}>
            + 플로우
          </button>
          <button
            type="button"
            className="toolbar-button primary"
            onClick={() => onAddLine(flow.id)}
          >
            + 라인
          </button>
        </div>
      </div>

      <div className="flow-tabs" role="tablist" aria-label="플로우 선택">
        {project.flows.map((candidate) => (
          <button
            key={candidate.id}
            type="button"
            role="tab"
            aria-selected={candidate.id === flow.id}
            className={`flow-tab${candidate.id === flow.id ? " active" : ""}`}
            onClick={() => onSelect({ kind: "flow", id: candidate.id })}
          >
            {candidate.name}
          </button>
        ))}
      </div>

      <div className="flow-settings">
        <div className="field">
          <label htmlFor="flow-name">플로우 이름</label>
          <input
            id="flow-name"
            className="text-input"
            value={flow.name}
            onChange={(event) =>
              mutateFlow((draft) => {
                const target = draft.flows.find((candidate) => candidate.id === flow.id);
                if (target) target.name = event.target.value;
              }, `flow:${flow.id}:name`)
            }
          />
        </div>
        <div className="field">
          <label htmlFor="flow-entry">엔트리 노드</label>
          <select
            id="flow-entry"
            className="select-input"
            value={flow.entryNodeId ?? ""}
            onChange={(event) =>
              mutateFlow((draft) => {
                const target = draft.flows.find((candidate) => candidate.id === flow.id);
                if (target) target.entryNodeId = event.target.value || undefined;
              })
            }
          >
            <option value="">—</option>
            {flow.nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.id} · {node.type}
              </option>
            ))}
          </select>
        </div>
      </div>

      <table className="story-table">
        <thead>
          <tr>
            <th className="cell-index">#</th>
            <th className="cell-type">type</th>
            <th className="cell-speaker">speaker</th>
            <th>text</th>
            <th className="cell-label">label</th>
            <th className="cell-actions" />
          </tr>
        </thead>
        <tbody>
          {flow.nodes.map((node, index) => {
            const selected = isNodeSelected(node.id);
            const speaker = dataString(node, "speaker");
            return (
              <tr
                key={node.id}
                className={selected ? "selected" : ""}
                onClick={() =>
                  onSelect({ kind: "flow", id: flow.id, nodeId: node.id })
                }
              >
                <td className="cell-index">{index + 1}</td>
                <td>
                  <span className={`node-type node-type-${node.type}`}>{node.type}</span>
                </td>
                <td>
                  {node.type === "line" ? (
                    <select
                      className="cell-select"
                      value={speaker}
                      onChange={(event) =>
                        mutateNode(
                          node.id,
                          (target) => {
                            target.data.speaker = event.target.value || undefined;
                          },
                          `node:${node.id}:speaker`,
                        )
                      }
                    >
                      <option value="">—</option>
                      {characters.map((character) => (
                        <option key={character.id} value={character.id}>
                          {character.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="cell-muted">—</span>
                  )}
                </td>
                <td>
                  {node.type === "line" ? (
                    <input
                      className="cell-input"
                      value={dataString(node, "text")}
                      placeholder="대사"
                      onChange={(event) =>
                        mutateNode(
                          node.id,
                          (target) => {
                            target.data.text = event.target.value;
                          },
                          `node:${node.id}:text`,
                        )
                      }
                    />
                  ) : node.type === "choice" ? (
                    <input
                      className="cell-input"
                      value={dataString(node, "prompt")}
                      placeholder="선택지 질문"
                      onChange={(event) =>
                        mutateNode(
                          node.id,
                          (target) => {
                            target.data.prompt = event.target.value;
                          },
                          `node:${node.id}:prompt`,
                        )
                      }
                    />
                  ) : (
                    <span className="cell-static">{nodeSummary(node)}</span>
                  )}
                </td>
                <td>
                  <input
                    className="cell-input"
                    value={node.label ?? ""}
                    placeholder="—"
                    onChange={(event) =>
                      mutateNode(
                        node.id,
                        (target) => {
                          target.label = event.target.value || undefined;
                        },
                        `node:${node.id}:label`,
                      )
                    }
                  />
                </td>
                <td className="cell-actions">
                  <button
                    type="button"
                    className="icon-button"
                    title="노드 삭제"
                    disabled={flow.nodes.length <= 1}
                    onClick={(event) => {
                      event.stopPropagation();
                      onDeleteNode(flow.id, node.id);
                    }}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function nodeSummary(node: FlowNode): string {
  if (node.type === "bg") return `background → ${dataString(node, "background") || "—"}`;
  if (node.type === "set") {
    return `${dataString(node, "key") || "?"} = ${dataString(node, "value") || "?"}`;
  }
  if (node.type === "jump") {
    return `${dataString(node, "flowId") || "?"} → ${dataString(node, "nodeId") || "?"}`;
  }
  if (node.type === "end") return "종료";
  return "";
}
