import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";

let cached: Promise<string> | null = null;

/** App version for project metadata. Browser dev sessions report "dev". */
export function appVersion(): Promise<string> {
  cached ??= isTauri() ? getVersion().catch(() => "dev") : Promise.resolve("dev");
  return cached;
}
