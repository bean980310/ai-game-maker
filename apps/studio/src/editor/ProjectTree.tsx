import type { Project } from "@aigm/schema";
import type { ReactNode } from "react";
import type { Selection } from "./useProjectEditor";

const KIND_LABELS: Record<string, string> = {
  scene: "장면",
  character: "캐릭터",
  prop: "소품",
  other: "기타",
};

const KIND_ICONS: Record<string, string> = {
  scene: "▣",
  character: "◉",
  prop: "✦",
  other: "•",
};

const ASSET_ICONS: Record<string, string> = {
  image: "▣",
  voice: "◍",
  music: "♪",
  sfx: "◇",
  font: "A",
  other: "•",
};

interface TreeSectionProps {
  title: string;
  count: number;
  onAdd?: () => void;
  children: ReactNode;
}

function TreeSection({ title, count, onAdd, children }: TreeSectionProps) {
  return (
    <div className="tree-section">
      <div className="tree-section-head">
        <span className="tree-section-title">{title}</span>
        <span className="tree-section-count">{count}</span>
        {onAdd && (
          <button type="button" className="tree-add" onClick={onAdd} title={`${title} 추가`}>
            +
          </button>
        )}
      </div>
      <div className="tree-items">{children}</div>
    </div>
  );
}

interface ProjectTreeProps {
  project: Project;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onAddEntity: (kind: string) => void;
  onAddFlow: () => void;
  onAddAsset: () => void;
}

export function ProjectTree({
  project,
  selection,
  onSelect,
  onAddEntity,
  onAddFlow,
  onAddAsset,
}: ProjectTreeProps) {
  const groups = ["scene", "character", "prop"] as const;
  const otherEntities = project.entities.filter(
    (entity) => !groups.includes(entity.kind as (typeof groups)[number]),
  );

  return (
    <aside className="tree" aria-label="프로젝트 트리">
      {groups.map((kind) => {
        const entities = project.entities.filter((entity) => entity.kind === kind);
        return (
          <TreeSection
            key={kind}
            title={KIND_LABELS[kind] ?? kind}
            count={entities.length}
            onAdd={() => onAddEntity(kind)}
          >
            {entities.map((entity) => {
              const selected = selection?.kind === "entity" && selection.id === entity.id;
              return (
                <button
                  key={entity.id}
                  type="button"
                  className={`tree-item${selected ? " selected" : ""}`}
                  onClick={() => onSelect({ kind: "entity", id: entity.id })}
                >
                  <span className="tree-icon">{KIND_ICONS[kind] ?? "•"}</span>
                  <span className="tree-name">{entity.name}</span>
                  <code>{entity.id}</code>
                </button>
              );
            })}
          </TreeSection>
        );
      })}

      {otherEntities.length > 0 && (
        <TreeSection title="기타" count={otherEntities.length}>
          {otherEntities.map((entity) => (
            <button
              key={entity.id}
              type="button"
              className={`tree-item${
                selection?.kind === "entity" && selection.id === entity.id ? " selected" : ""
              }`}
              onClick={() => onSelect({ kind: "entity", id: entity.id })}
            >
              <span className="tree-icon">•</span>
              <span className="tree-name">{entity.name}</span>
              <code>{entity.kind}</code>
            </button>
          ))}
        </TreeSection>
      )}

      <TreeSection title="플로우" count={project.flows.length} onAdd={onAddFlow}>
        {project.flows.map((flow) => {
          const selected = selection?.kind === "flow" && selection.id === flow.id;
          return (
            <button
              key={flow.id}
              type="button"
              className={`tree-item${selected ? " selected" : ""}`}
              onClick={() => onSelect({ kind: "flow", id: flow.id })}
            >
              <span className="tree-icon">⇥</span>
              <span className="tree-name">{flow.name}</span>
              <code>{flow.nodes.length}</code>
            </button>
          );
        })}
      </TreeSection>

      <TreeSection title="에셋" count={project.assets.length} onAdd={onAddAsset}>
        {project.assets.map((asset) => {
          const selected = selection?.kind === "asset" && selection.id === asset.id;
          const fileName = asset.logicalPath.split("/").pop() ?? asset.logicalPath;
          return (
            <button
              key={asset.id}
              type="button"
              className={`tree-item${selected ? " selected" : ""}`}
              onClick={() => onSelect({ kind: "asset", id: asset.id })}
            >
              <span className="tree-icon">{ASSET_ICONS[asset.kind] ?? "•"}</span>
              <span className="tree-name">{fileName}</span>
              <code>{asset.kind}</code>
            </button>
          );
        })}
      </TreeSection>
    </aside>
  );
}
