import { searchProject, type ProjectSearchResult } from "@aigm/project";
import type { Project } from "@aigm/schema";
import { isTauri } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useEffect, useMemo, useRef, useState } from "react";
import { confirmAction } from "../lib/dialogs";
import {
  exportSearchResults,
  toClipboardText,
  toPlainText,
  type ClipboardTemplate,
} from "../lib/searchExport";
import { exportTemplateLibrary, importTemplateLibrary } from "../lib/templateFiles";
import {
  loadTemplates,
  newTemplateId,
  parseTemplateShareLink,
  saveTemplates,
  templateShareLink,
  type SearchTemplate,
} from "../lib/templateLibrary";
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

type SearchSort = "relevance" | "name" | "kind";

const RECENT_KEY = "aigm.search.recent.v1";

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase();
  if (!needle) return <>{text}</>;
  const index = text.toLowerCase().indexOf(needle);
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="search-hit">{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  );
}

function relevance(item: ProjectSearchResult, query: string): number {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const label = item.label.toLowerCase();
  if (label === needle) return 3;
  if (label.startsWith(needle)) return 2;
  if (label.includes(needle)) return 1;
  if (item.detail.toLowerCase().includes(needle)) return 0.5;
  return 0;
}

const GROUP_ORDER = ["엔티티", "플로우", "대사", "노드", "에셋"];

function sortResults(
  items: ProjectSearchResult[],
  query: string,
  sort: SearchSort,
): ProjectSearchResult[] {
  const sorted = [...items];
  if (sort === "relevance") {
    sorted.sort((left, right) => relevance(right, query) - relevance(left, query));
  } else if (sort === "name") {
    sorted.sort((left, right) => left.label.localeCompare(right.label));
  } else {
    sorted.sort(
      (left, right) =>
        GROUP_ORDER.indexOf(left.group) - GROUP_ORDER.indexOf(right.group) ||
        left.label.localeCompare(right.label),
    );
  }
  return sorted;
}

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
  const [sort, setSort] = useState<SearchSort>("relevance");
  const [recent, setRecent] = useState<ProjectSearchResult[]>([]);
  const [active, setActive] = useState(0);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [copyFormat, setCopyFormat] = useState<"markdown" | "json" | "text">("markdown");
  const [copyTemplate, setCopyTemplate] = useState("default");
  const [templates, setTemplates] = useState<SearchTemplate[]>(() => loadTemplates());
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    () => loadTemplates()[0]?.id ?? null,
  );
  const [templateMessage, setTemplateMessage] = useState<string | null>(null);
  const [shareLinkInput, setShareLinkInput] = useState("");
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [exportState, setExportState] = useState<
    | { state: "idle" }
    | { state: "working" }
    | { state: "saved"; path: string }
    | { state: "error"; message: string }
  >({ state: "idle" });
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
    return sortResults(
      base.filter((item) => inScope(item, scope)),
      query,
      sort,
    ).slice(0, 40);
  }, [open, project, query, scope, recent, sort]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  const selectedTemplate =
    templates.find((template) => template.id === selectedTemplateId) ?? null;

  const updateSelectedTemplate = (patch: Partial<SearchTemplate>) => {
    if (!selectedTemplateId) return;
    setTemplates((current) =>
      current.map((template) =>
        template.id === selectedTemplateId ? { ...template, ...patch } : template,
      ),
    );
  };

  const addTemplate = () => {
    const template = {
      id: newTemplateId(),
      name: `템플릿 ${templates.length + 1}`,
      body: "# {{query}}\n결과 {{count}}개\n\n{{list}}",
    };
    const next = [...templates, template];
    setTemplates(next);
    saveTemplates(next);
    setSelectedTemplateId(template.id);
    setCopyTemplate(`custom:${template.id}`);
    setTemplateMessage(null);
  };

  const removeTemplate = async () => {
    if (!selectedTemplateId) return;
    if (!(await confirmAction("이 템플릿을 삭제할까요?"))) return;
    const next = templates.filter((template) => template.id !== selectedTemplateId);
    setTemplates(next);
    saveTemplates(next);
    setSelectedTemplateId(next[0]?.id ?? null);
    if (next.length === 0) setCopyTemplate("default");
  };

  const importLibrary = async () => {
    try {
      const imported = await importTemplateLibrary();
      if (imported.length === 0) {
        setTemplateMessage("가져올 템플릿이 없습니다.");
        return;
      }
      if (
        !(await confirmAction(
          `${imported.length}개 템플릿을 가져올까요? 같은 id는 덮어씁니다.`,
        ))
      ) {
        return;
      }
      const merged = new Map(templates.map((template) => [template.id, template]));
      for (const template of imported) merged.set(template.id, template);
      const next = [...merged.values()];
      setTemplates(next);
      saveTemplates(next);
      setSelectedTemplateId(next[0]?.id ?? null);
      setCopyTemplate(next[0] ? `custom:${next[0].id}` : "default");
      setTemplateMessage(`${imported.length}개 템플릿을 가져왔습니다.`);
    } catch (error) {
      setTemplateMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const exportLibrary = async () => {
    try {
      const path = await exportTemplateLibrary(templates);
      if (path) setTemplateMessage(`저장됨: ${path}`);
    } catch (error) {
      setTemplateMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const copyTemplateLink = async () => {
    if (!selectedTemplate) {
      setShareMessage("공유할 템플릿을 선택하세요.");
      return;
    }
    try {
      const link = templateShareLink(selectedTemplate);
      if (isTauri()) {
        await writeText(link);
      } else {
        await navigator.clipboard.writeText(link);
      }
      setShareMessage("공유 링크를 복사했습니다.");
    } catch {
      setShareMessage("공유 링크를 복사하지 못했습니다.");
    }
  };

  const importTemplateLink = () => {
    const imported = parseTemplateShareLink(shareLinkInput);
    if (imported.length === 0) {
      setShareMessage("링크를 해석할 수 없습니다.");
      return;
    }
    const first = imported[0];
    if (!first) return;
    const merged = new Map(templates.map((template) => [template.id, template]));
    for (const template of imported) merged.set(template.id, template);
    const next = [...merged.values()].slice(-30);
    setTemplates(next);
    saveTemplates(next);
    setSelectedTemplateId(first.id);
    setCopyTemplate(`custom:${first.id}`);
    setShareLinkInput("");
    setShareMessage(`${imported.length}개 템플릿을 링크에서 가져왔습니다.`);
  };

  const copyResults = async () => {
    try {
      const meta = { query, scope };
      const content =
        copyFormat === "json"
          ? JSON.stringify(
              {
                query,
                scope,
                exportedAt: new Date().toISOString(),
                results: items,
              },
              null,
              2,
            )
          : copyFormat === "text"
            ? toPlainText(items, meta)
            : toClipboardText(
                items,
                meta,
                copyTemplate.startsWith("custom:")
                  ? "custom"
                  : (copyTemplate as ClipboardTemplate),
                templates.find((template) => template.id === selectedTemplateId)?.body ?? "",
              );
      await writeText(content);
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 1500);
    } catch {
      setCopyState("error");
    }
  };

  const exportResults = async () => {
    setExportState({ state: "working" });
    try {
      const path = await exportSearchResults(items, { query, scope });
      setExportState(path ? { state: "saved", path } : { state: "idle" });
    } catch (error) {
      setExportState({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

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

        <div className="search-scope-row">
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
          <select
            className="select-input search-sort"
            aria-label="검색 정렬"
            value={sort}
            onChange={(event) => setSort(event.target.value as SearchSort)}
          >
            <option value="relevance">관련도</option>
            <option value="name">이름</option>
            <option value="kind">종류</option>
          </select>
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
                <strong>
                  <Highlight text={item.label} query={query} />
                </strong>
                <span className="search-detail">
                  <Highlight text={item.detail} query={query} />
                </span>
              </button>
            </li>
          ))}
        </ul>

        <div className="search-footer">
          <p className="search-hint">↑↓ 이동 · Enter 열기 · Esc 닫기</p>
          {isTauri() && (
            <div className="campaign-add">
              <select
                className="select-input search-copy-format"
                aria-label="복사 형식"
                value={copyFormat}
                onChange={(event) =>
                  setCopyFormat(event.target.value as "markdown" | "json" | "text")
                }
              >
                <option value="markdown">Markdown</option>
                <option value="json">JSON</option>
                <option value="text">Text</option>
              </select>
              <select
                className="select-input search-copy-format"
                aria-label="복사 템플릿"
                value={copyTemplate}
                disabled={copyFormat !== "markdown"}
                onChange={(event) => setCopyTemplate(event.target.value as ClipboardTemplate)}
              >
                <option value="default">기본</option>
                <option value="compact">간단</option>
                <option value="report">리포트</option>
                {templates.map((template) => (
                  <option key={template.id} value={`custom:${template.id}`}>
                    {template.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ghost-button"
                disabled={items.length === 0}
                onClick={() => void copyResults()}
              >
                {copyState === "copied"
                  ? "복사됨"
                  : copyState === "error"
                    ? "복사 실패"
                    : "복사"}
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={items.length === 0 || exportState.state === "working"}
                onClick={() => void exportResults()}
              >
                {exportState.state === "working" ? "내보내는 중…" : "결과 내보내기"}
              </button>
            </div>
          )}
        </div>
        {copyFormat === "markdown" && (
          <div className="search-template-editor">
            <div className="search-template-head">
              <input
                className="text-input"
                aria-label="템플릿 이름"
                placeholder="사용자 템플릿이 없습니다"
                value={selectedTemplate?.name ?? ""}
                onChange={(event) => updateSelectedTemplate({ name: event.target.value })}
                onBlur={() => saveTemplates(templates)}
              />
              <button type="button" className="ghost-button" onClick={addTemplate}>
                새 템플릿
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={!selectedTemplate}
                onClick={() => void removeTemplate()}
              >
                삭제
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => void importLibrary()}
              >
                라이브러리 가져오기
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => void exportLibrary()}
              >
                라이브러리 내보내기
              </button>
            </div>
            <textarea
              className="text-input"
              aria-label="사용자 템플릿"
              value={selectedTemplate?.body ?? ""}
              placeholder={"# {{query}}\n결과 {{count}}개\n\n{{list}}"}
              disabled={!selectedTemplate}
              onChange={(event) => updateSelectedTemplate({ body: event.target.value })}
              onBlur={() => saveTemplates(templates)}
            />
            <div className="search-template-actions">
              <p className="search-hint">
                {"{{query}} {{scope}} {{count}} {{list}} {{table}} {{date}}"}
              </p>
            </div>
            <div className="search-template-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={() => void copyTemplateLink()}
              >
                공유 링크 복사
              </button>
              <input
                className="text-input"
                aria-label="템플릿 공유 링크"
                placeholder="aigm-template:v1:…"
                value={shareLinkInput}
                onChange={(event) => setShareLinkInput(event.target.value)}
              />
              <button type="button" className="ghost-button" onClick={importTemplateLink}>
                링크 가져오기
              </button>
            </div>
            {shareMessage && <p className="card-note">{shareMessage}</p>}
            {templateMessage && <p className="card-note">{templateMessage}</p>}
          </div>
        )}
        {exportState.state === "saved" && (
          <p className="card-note">저장됨: {exportState.path}</p>
        )}
        {exportState.state === "error" && (
          <p className="generation-error">{exportState.message}</p>
        )}
      </div>
    </>
  );
}
