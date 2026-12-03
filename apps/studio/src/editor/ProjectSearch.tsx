import { searchProject, type ProjectSearchResult } from "@aigm/project";
import type { Project } from "@aigm/schema";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Selection } from "./useProjectEditor";

function toSelection(item: ProjectSearchResult): Selection {
  if (item.kind === "node") {
    return { kind: "flow", id: item.id, nodeId: item.nodeId };
  }
  if (item.kind === "flow") return { kind: "flow", id: item.id };
  if (item.kind === "entity") return { kind: "entity", id: item.id };
  return { kind: "asset", id: item.id };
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
    () => (open ? searchProject(project, query, 40) : []),
    [open, project, query],
  );

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const choose = (item: ProjectSearchResult | undefined) => {
    if (!item) return;
    onSelect(toSelection(item));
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
            <li key={`${item.kind}:${item.id}:${item.nodeId ?? ""}`}>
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
