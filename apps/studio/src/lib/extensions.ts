import { validateExtensionManifest, type KitExtension } from "@aigm/extensions";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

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
}

export function getExtensionHistory(): Promise<ExtensionHistoryEntry[]> {
  return invoke<ExtensionHistoryEntry[]>("extensions_history");
}
