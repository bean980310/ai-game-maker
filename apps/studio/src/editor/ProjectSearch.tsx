import type { Project } from "@aigm/schema";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Selection } from "./useProjectEditor";

interface SearchItem {
  key: string;
  group: "엔티티" | "플로우" | "에셋";
  label: string;
  detail: string;
  selection: Selection;
}

function matches(query: string, values: readonly string[]): boolean {
  if (!query) return true;
  const haystack = values.join(" ").toLowerCase();
  return haystack.includes(query);
}

function collect(project: Project, query: string): SearchItem[] {
  const items: SearchItem[] = [];

  for (const entity of project.entities) {
    if (!matches(query, [entity.name, entity.id, entity.kind, ...entity.tags])) {
      continue;
    }
    items.push({
      key: `entity:${entity.id}`,
      group: "엔티티",
      label: entity.name,
      detail: `${entity.kind} · ${entity.id}`,
      selection: { kind: "entity", id: entity.id },
    });
  }

  for (const flow of project.flows) {
    if (!matches(query, [flow.name, flow.id])) continue;
    items.push({
      key: `flow:${flow.id}`,
      group: "플로우",
      label: flow.name,
      detail: `${flow.nodes.length} nodes · ${flow.id}`,
      selection: { kind: "flow", id: flow.id },
    });
  }

  for (const asset of project.assets) {
    if (!matches(query, [asset.id, asset.logicalPath, asset.kind, ...asset.tags])) {
      continue;
    }
    items.push({
      key: `asset:${asset.id}`,
      group: "에셋",
      label: asset.id,
      detail: `${asset.kind} · ${asset.logicalPath}`,
      selection: { kind: "asset", id: asset.id },
    });
  }

  return items.slice(0, 40);
}

export function ProjectSearch({
  open,
  project,
  onSelect,
  onClose,
}: {
  open: boolean;
  project: Project;
  onSelect: (selection: Selection) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActive(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo(
    () => (open ? collect(project, query.trim().toLowerCase()) : []),
    [open, project, query],
  );

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const choose = (item: SearchItem | undefined) => {
    if (!item) return;
    onSelect(item.selection);
    onClose();
  };

  return (
    <>
      <div className="backup-backdrop" role="presentation" onClick={onClose} />
      <div className="search-dialog" role="dialog" aria-modal="true" aria-label="프로젝트 검색">
        <input
          ref={inputRef}
          className="text-input search-input"
          placeholder="엔티티, 플로우, 에셋 검색…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((index) => Math.min(items.length - 1, index + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => Math.max(0, index - 1));
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(items[active]);
            }
          }}
        />

        <ul className="search-results">
          {items.length === 0 && <li className="card-note">일치하는 항목이 없습니다.</li>}
          {items.map((item, index) => (
            <li key={item.key}>
              <button
                type="button"
                className={`search-result${index === active ? " active" : ""}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(item)}
              >
                <span className="search-group">{item.group}</span>
                <strong>{item.label}</strong>
                <span className="search-detail">{item.detail}</span>
              </button>
            </li>
          ))}
        </ul>

        <p className="search-hint">↑↓ 이동 · Enter 열기 · Esc 닫기</p>
      </div>
    </>
  );
}
