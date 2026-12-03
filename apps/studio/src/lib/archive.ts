import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

export interface AssetIssue {
  assetId: string;
  logicalPath: string;
  reason: string;
  detail: string;
}

export interface AssetReport {
  total: number;
  ok: number;
  missing: number;
  corrupted: number;
  issues: AssetIssue[];
}

const ARCHIVE_FILTER = [{ name: "AI Game Maker 프로젝트", extensions: ["zip"] }];

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    .slice(0, 48);
  return slug || "project";
}

export async function exportProjectArchive(root: string, name: string): Promise<string | null> {
  if (!isTauri()) {
    throw new Error("프로젝트 내보내기는 데스크탑 앱에서만 가능합니다.");
  }
  const destination = await save({
    title: "프로젝트 내보내기",
    defaultPath: `${slugify(name)}.aigm.zip`,
    filters: ARCHIVE_FILTER,
  });
  if (!destination) return null;
  return invoke<string>("project_export_archive", { root, destination });
}

export async function chooseProjectArchive(): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await open({
    directory: false,
    multiple: false,
    title: "프로젝트 가져오기",
    filters: ARCHIVE_FILTER,
  });
  return typeof selected === "string" ? selected : null;
}

export function importProjectArchive(source: string): Promise<string> {
  return invoke<string>("project_import_archive", { source });
}

export async function deleteProjectDir(root: string): Promise<void> {
  if (!isTauri()) return;
  await invoke("project_delete_dir", { root });
}

export async function verifyProjectAssets(root: string): Promise<AssetReport> {
  return invoke<AssetReport>("project_verify_assets", { root });
}
