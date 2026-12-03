import { validateExtensionManifest, type KitExtension } from "@aigm/extensions";
import { invoke } from "@tauri-apps/api/core";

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
