import {
  createSfxPresetLibrary,
  loadCustomSfxPresets,
  parseSfxPresetLibrary,
  type SfxPreset,
} from "./sfxPresets";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

function ensureTauri(): void {
  if (!isTauri()) {
    throw new Error("SFX 프리셋 공유는 데스크탑 앱에서만 가능합니다.");
  }
}

export async function exportSfxPresets(): Promise<string | null> {
  ensureTauri();
  const destination = await save({
    title: "SFX 프리셋 내보내기",
    defaultPath: "sfx-presets.json",
    filters: [{ name: "SFX presets", extensions: ["json"] }],
  });
  if (!destination) return null;
  const library = createSfxPresetLibrary(loadCustomSfxPresets());
  return invoke<string>("export_text_file", {
    destination,
    content: `${JSON.stringify(library, null, 2)}\n`,
  });
}

export async function importSfxPresets(): Promise<SfxPreset[]> {
  ensureTauri();
  const source = await open({
    title: "SFX 프리셋 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "SFX presets", extensions: ["json"] }],
  });
  if (typeof source !== "string") return [];
  const text = await invoke<string>("read_text_file", { source });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON 파일을 읽을 수 없습니다.");
  }
  const presets = parseSfxPresetLibrary(raw);
  if (!presets) {
    throw new Error("AI Game Maker SFX 프리셋 형식이 아닙니다.");
  }
  return presets;
}
