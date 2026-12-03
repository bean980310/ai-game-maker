import { searchProject, type ProjectSearchResult } from "@aigm/project";
import type { Project } from "@aigm/schema";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Selection } from "./useProjectEditor";

type SearchScope = "all" | "entity" | "flow" | "dialogue" | "node" | "asset";

const SCOPES: { id: SearchScope; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "entity", label: "엔티티" },
  { id: "flow", label: "플로우" },
  { id: "dialogue", label: "대사" },
  { id: "node", label: "노드" },
  { id: "asset", label: "에셋" },
];

const RECENT_KEY = "aigm.search.recent.v1";

function loadRecent(): ProjectSearchResult[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is ProjectSearchResult =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { kind?: unknown }).kind === "string" &&
          typeof (entry as { id?: unknown }).id === "string" &&
          typeof (entry as { label?: unknown }).label === "string" &&
          typeof (entry as { detail?: unknown }).detail === "string" &&
          typeof (entry as { group?: unknown }).group === "string",
      )
      .slice(0, 8);
  } catch {
    return [];
  }
}

function remember(item: ProjectSearchResult): void {
  if (typeof localStorage === "undefined") return;
  const next = [
    item,
    ...loadRecent().filter(
      (entry) =>
        !(entry.kind === item.kind && entry.id === item.id && entry.nodeId === item.nodeId),
    ),
  ].slice(0, 8);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota/private mode.
  }
}

function inScope(item: ProjectSearchResult, scope: SearchScope): boolean {
  if (scope === "all") return true;
  if (scope === "dialogue") return item.group === "대사";
  if (scope === "node") return item.group === "노드";
  return item.kind === scope;
}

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
  const [scope, setScope] = useState<SearchScope>("all");
  const [recent, setRecent] = useState<ProjectSearchResult[]>([]);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setScope("all");
    setRecent(loadRecent());
    setActive(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo(() => {
    if (!open) return [];
    const base = query.trim() ? searchProject(project, query, 40) : recent;
    return base.filter((item) => inScope(item, scope)).slice(0, 40);
  }, [open, project, query, scope, recent]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const choose = (item: ProjectSearchResult | undefined) => {
    if (!item) return;
    remember(item);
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

        <div className="search-scopes" role="group" aria-label="검색 범위">
          {SCOPES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={scope === item.id}
              className={`search-scope${scope === item.id ? " active" : ""}`}
              onClick={() => setScope(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {!query.trim() && recent.length > 0 && <p className="search-recent-label">최근 항목</p>}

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
