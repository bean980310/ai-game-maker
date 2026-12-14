import {
  createVnSaveBackupDocument,
  createVnSaveDocument,
  parseVnSaveBackupDocument,
  parseVnSaveDocument,
  type VnSave,
  type VnSaveBackup,
  type VnSaveDocument,
} from "@aigm/kit-vn";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

function slug(name: string): string {
  const value = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    .slice(0, 48);
  return value || "save";
}

function ensureTauri(): void {
  if (!isTauri()) {
    throw new Error("세이브 가져오기/내보내기는 데스크탑 앱에서만 가능합니다.");
  }
}

export async function exportVnSave(name: string, vnSave: VnSave): Promise<string | null> {
  ensureTauri();
  const destination = await save({
    title: "VN 세이브 내보내기",
    defaultPath: `${slug(name)}.save.json`,
    filters: [{ name: "VN save", extensions: ["json"] }],
  });
  if (!destination) return null;
  const document = createVnSaveDocument(name, vnSave);
  return invoke<string>("export_text_file", {
    destination,
    content: `${JSON.stringify(document, null, 2)}\n`,
  });
}

export async function importVnSave(): Promise<VnSaveDocument | null> {
  ensureTauri();
  const source = await open({
    title: "VN 세이브 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "VN save", extensions: ["json"] }],
  });
  if (typeof source !== "string") return null;
  const text = await invoke<string>("read_text_file", { source });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON 파일을 읽을 수 없습니다.");
  }
  const document = parseVnSaveDocument(raw);
  if (!document) {
    throw new Error("AI Game Maker VN 세이브 형식이 아닙니다.");
  }
  return document;
}

export async function exportVnBackups(
  backups: readonly VnSaveBackup[],
): Promise<string | null> {
  ensureTauri();
  const destination = await save({
    title: "VN 백업 내보내기",
    defaultPath: "vn-save-backups.json",
    filters: [{ name: "VN backups", extensions: ["json"] }],
  });
  if (!destination) return null;
  const document = createVnSaveBackupDocument(backups);
  return invoke<string>("export_text_file", {
    destination,
    content: `${JSON.stringify(document, null, 2)}\n`,
  });
}

export async function importVnBackups(): Promise<VnSaveBackup[] | null> {
  ensureTauri();
  const source = await open({
    title: "VN 백업 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "VN backups", extensions: ["json"] }],
  });
  if (typeof source !== "string") return null;
  const text = await invoke<string>("read_text_file", { source });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON 파일을 읽을 수 없습니다.");
  }
  const backups = parseVnSaveBackupDocument(raw);
  if (!backups) {
    throw new Error("AI Game Maker VN 백업 형식이 아닙니다.");
  }
  return backups;
}
