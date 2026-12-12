import {
  createTcgMatchDocument,
  parseTcgMatchDocument,
  type TcgMatchDocument,
  type TcgMatchSummary,
} from "@aigm/kit-tcg";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

function slug(name: string): string {
  const value = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    .slice(0, 48);
  return value || "match";
}

function ensureTauri(): void {
  if (!isTauri()) {
    throw new Error("매치 공유는 데스크탑 앱에서만 가능합니다.");
  }
}

export async function exportTcgMatch(
  name: string,
  summary: TcgMatchSummary,
): Promise<string | null> {
  ensureTauri();
  const destination = await save({
    title: "TCG 매치 내보내기",
    defaultPath: `${slug(name)}.match.json`,
    filters: [{ name: "TCG match", extensions: ["json"] }],
  });
  if (!destination) return null;
  const document = createTcgMatchDocument(name, summary);
  return invoke<string>("export_text_file", {
    destination,
    content: `${JSON.stringify(document, null, 2)}\n`,
  });
}

export async function importTcgMatch(): Promise<TcgMatchDocument | null> {
  ensureTauri();
  const source = await open({
    title: "TCG 매치 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "TCG match", extensions: ["json"] }],
  });
  if (typeof source !== "string") return null;
  const text = await invoke<string>("read_text_file", { source });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON 파일을 읽을 수 없습니다.");
  }
  const document = parseTcgMatchDocument(raw);
  if (!document) {
    throw new Error("AI Game Maker TCG 매치 형식이 아닙니다.");
  }
  return document;
}
