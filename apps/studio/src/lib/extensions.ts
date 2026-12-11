import { validateExtensionManifest, type KitExtension } from "@aigm/extensions";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

export interface ExternalManifestFile {
  file: string;
  content: unknown;
}

export interface ExternalManifestScan {
  files: ExternalManifestFile[];
  errors: { file: string; error: string }[];
}

export interface ValidatedExternalManifest {
  file: string;
  ok: boolean;
  errors: string[];
  manifest?: KitExtension;
}

export function scanExternalManifests(): Promise<ExternalManifestScan> {
  return invoke<ExternalManifestScan>("extensions_scan");
}

export function openExtensionsDir(): Promise<void> {
  return invoke<void>("extensions_open_dir");
}

export function validateExternalManifests(
  scan: ExternalManifestScan,
): ValidatedExternalManifest[] {
  const validated: ValidatedExternalManifest[] = scan.files.map((file) => ({
    file: file.file,
    ...validateExtensionManifest(file.content),
  }));
  for (const error of scan.errors) {
    validated.push({
      file: error.file,
      ok: false,
      errors: [error.error],
    });
  }
  return validated;
}

export async function importExtensionManifest(overwrite?: string): Promise<string | null> {
  const source = await open({
    title: "확장 매니페스트 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (typeof source !== "string") return null;
  return invoke<string>("extensions_import", {
    source,
    overwrite: overwrite ?? null,
  });
}

export function deleteExternalManifest(file: string): Promise<void> {
  return invoke<void>("extensions_delete", { file });
}

export interface ExtensionHistoryEntry {
  at: number;
  action: string;
  file: string;
  previous?: unknown;
  restorable?: boolean;
}

export function getExtensionHistory(): Promise<ExtensionHistoryEntry[]> {
  return invoke<ExtensionHistoryEntry[]>("extensions_history");
}

export async function exportExtensionHistory(
  entries: readonly ExtensionHistoryEntry[],
): Promise<string | null> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const destination = await save({
    title: "확장 이력 내보내기",
    defaultPath: `extension-history-${stamp}.json`,
    filters: [
      { name: "JSON", extensions: ["json"] },
      { name: "Markdown", extensions: ["md"] },
    ],
  });
  if (!destination) return null;
  const content = destination.toLowerCase().endsWith(".md")
    ? [
        "# AI Game Maker 확장 매니페스트 이력",
        "",
        "| 시각 | 작업 | 파일 |",
        "| --- | --- | --- |",
        ...entries.map(
          (entry) =>
            `| ${new Date(entry.at).toISOString()} | ${entry.action} | ${entry.file} |`,
        ),
        "",
      ].join("\n")
    : JSON.stringify(entries, null, 2);
  return invoke<string>("export_text_file", { destination, content });
}

export function restoreExtensionHistory(at: number): Promise<string> {
  return invoke<string>("extensions_restore", { at });
}

export interface HistoryComparison {
  before: unknown;
  after: unknown;
}

export function compareExtensionHistory(at: number): Promise<HistoryComparison> {
  return invoke<HistoryComparison>("extensions_compare", { at });
}

export interface ExtensionSnapshotFile {
  file: string;
  content: unknown;
}

export interface ExtensionSnapshot {
  at: number;
  label: string;
  files: ExtensionSnapshotFile[];
}

export function createExtensionSnapshot(label: string): Promise<ExtensionSnapshot> {
  return invoke<ExtensionSnapshot>("extensions_snapshot", { label });
}

export function getExtensionSnapshots(): Promise<ExtensionSnapshot[]> {
  return invoke<ExtensionSnapshot[]>("extensions_snapshots");
}

export function restoreExtensionSnapshot(at: number): Promise<number> {
  return invoke<number>("extensions_restore_snapshot", { at });
}

export function deleteExtensionSnapshot(at: number): Promise<void> {
  return invoke<void>("extensions_delete_snapshot", { at });
}
