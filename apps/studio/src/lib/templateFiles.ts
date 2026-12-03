import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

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
