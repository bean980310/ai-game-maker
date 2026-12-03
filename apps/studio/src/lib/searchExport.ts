import type { ProjectSearchResult } from "@aigm/project";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

export interface SearchExportMeta {
  query: string;
  scope: string;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");
}

export function toMarkdown(
  items: readonly ProjectSearchResult[],
  meta: SearchExportMeta,
): string {
  const lines = [
    "# AI Game Maker 검색 결과",
    "",
    `- 검색어: ${meta.query || "(없음)"}`,
    `- 범위: ${meta.scope}`,
    `- 결과: ${items.length}`,
    `- 내보낸 시각: ${new Date().toISOString()}`,
    "",
    "| 종류 | 이름 | 상세 |",
    "| --- | --- | --- |",
    ...items.map(
      (item) =>
        `| ${escapeCell(item.group)} | ${escapeCell(item.label)} | ${escapeCell(item.detail)} |`,
    ),
    "",
  ];
  return lines.join("\n");
}

export type ClipboardTemplate = "default" | "compact" | "report" | "custom";

const CUSTOM_TEMPLATE_KEY = "aigm.search.template.v1";

export function loadCustomTemplate(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    return localStorage.getItem(CUSTOM_TEMPLATE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveCustomTemplate(body: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CUSTOM_TEMPLATE_KEY, body);
  } catch {
    // Ignore quota/private mode.
  }
}

export function renderSearchTemplate(
  body: string,
  items: readonly ProjectSearchResult[],
  meta: SearchExportMeta,
): string {
  const list = items
    .map((item) => `- [${item.group}] ${item.label} — ${item.detail}`)
    .join("\n");
  return body
    .replaceAll("{{query}}", meta.query || "(없음)")
    .replaceAll("{{scope}}", meta.scope)
    .replaceAll("{{count}}", String(items.length))
    .replaceAll("{{list}}", list)
    .replaceAll("{{table}}", toMarkdown(items, meta))
    .replaceAll("{{date}}", new Date().toISOString());
}

export function toClipboardText(
  items: readonly ProjectSearchResult[],
  meta: SearchExportMeta,
  template: ClipboardTemplate,
  customBody = "",
): string {
  if (template === "custom") {
    return renderSearchTemplate(customBody, items, meta);
  }
  if (template === "compact") {
    return [
      `검색: ${meta.query || "(없음)"} (${items.length})`,
      "",
      ...items.map((item) => `- [${item.group}] ${item.label} — ${item.detail}`),
      "",
    ].join("\n");
  }
  if (template === "report") {
    const counts = new Map<string, number>();
    for (const item of items) {
      counts.set(item.group, (counts.get(item.group) ?? 0) + 1);
    }
    return [
      "# AI Game Maker 검색 리포트",
      `- 검색어: ${meta.query || "(없음)"}`,
      `- 범위: ${meta.scope}`,
      `- 결과: ${items.length}`,
      ...Array.from(counts, ([group, count]) => `- ${group}: ${count}`),
      "",
      toMarkdown(items, meta),
    ].join("\n");
  }
  return toMarkdown(items, meta);
}

export function toPlainText(
  items: readonly ProjectSearchResult[],
  meta: SearchExportMeta,
): string {
  return [
    `AI Game Maker 검색 결과`,
    `검색어: ${meta.query || "(없음)"} / 범위: ${meta.scope} / 결과: ${items.length}`,
    "",
    ...items.map((item) => `[${item.group}] ${item.label} — ${item.detail}`),
    "",
  ].join("\n");
}

export async function exportSearchResults(
  items: readonly ProjectSearchResult[],
  meta: SearchExportMeta,
): Promise<string | null> {
  if (!isTauri()) {
    throw new Error("검색 결과 내보내기는 데스크탑 앱에서만 가능합니다.");
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const destination = await save({
    title: "검색 결과 내보내기",
    defaultPath: `search-results-${stamp}.md`,
    filters: [
      { name: "Markdown", extensions: ["md"] },
      { name: "JSON", extensions: ["json"] },
      { name: "Text", extensions: ["txt"] },
    ],
  });
  if (!destination) return null;

  const content = destination.toLowerCase().endsWith(".json")
    ? JSON.stringify(
        {
          query: meta.query,
          scope: meta.scope,
          exportedAt: new Date().toISOString(),
          results: items,
        },
        null,
        2,
      )
    : toMarkdown(items, meta);

  return invoke<string>("export_search_results", { destination, content });
}
