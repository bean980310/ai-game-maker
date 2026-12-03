import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { SearchTemplate } from "./templateLibrary";

function ensureTauri(): void {
  if (!isTauri()) {
    throw new Error("템플릿 가져오기/내보내기는 데스크탑 앱에서만 가능합니다.");
  }
}

export async function exportClipboardTemplate(body: string): Promise<string | null> {
  ensureTauri();
  const destination = await save({
    title: "클립보드 템플릿 내보내기",
    defaultPath: "search-template.md",
    filters: [
      { name: "Markdown", extensions: ["md"] },
      { name: "Text", extensions: ["txt"] },
    ],
  });
  if (!destination) return null;
  return invoke<string>("export_text_file", { destination, content: body });
}

export async function importClipboardTemplate(): Promise<string | null> {
  ensureTauri();
  const source = await open({
    title: "클립보드 템플릿 가져오기",
    directory: false,
    multiple: false,
    filters: [
      { name: "Markdown", extensions: ["md"] },
      { name: "Text", extensions: ["txt"] },
    ],
  });
  if (typeof source !== "string") return null;
  return invoke<string>("read_text_file", { source });
}

export const TEMPLATE_LIBRARY_FORMAT = "aigm-search-templates";

export async function exportTemplateLibrary(
  templates: readonly SearchTemplate[],
): Promise<string | null> {
  ensureTauri();
  const destination = await save({
    title: "검색 템플릿 라이브러리 내보내기",
    defaultPath: "search-templates.json",
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!destination) return null;
  const content = JSON.stringify(
    {
      format: TEMPLATE_LIBRARY_FORMAT,
      version: 1,
      templates,
    },
    null,
    2,
  );
  return invoke<string>("export_text_file", { destination, content });
}

export async function importTemplateLibrary(): Promise<SearchTemplate[]> {
  ensureTauri();
  const source = await open({
    title: "검색 템플릿 라이브러리 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (typeof source !== "string") return [];
  const text = await invoke<string>("read_text_file", { source });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON 파일을 읽을 수 없습니다.");
  }
  if (typeof raw !== "object" || raw === null) {
    throw new Error("템플릿 라이브러리 형식이 아닙니다.");
  }
  const data = raw as Record<string, unknown>;
  if (data["format"] !== TEMPLATE_LIBRARY_FORMAT || data["version"] !== 1) {
    throw new Error("AI Game Maker 템플릿 라이브러리 형식이 아닙니다.");
  }
  if (!Array.isArray(data["templates"])) {
    throw new Error("템플릿 목록이 없습니다.");
  }
  return data["templates"]
    .filter(
      (entry): entry is SearchTemplate =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as SearchTemplate).id === "string" &&
        typeof (entry as SearchTemplate).name === "string" &&
        typeof (entry as SearchTemplate).body === "string",
    )
    .slice(0, 30);
}
