import {
  createDeckPresetBundle,
  createDeckPresetDocument,
  parseDeckPresetBundle,
  parseDeckPresetDocument,
  type DeckPresetDocument,
} from "@aigm/kit-tcg";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

function slug(name: string): string {
  const value = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    .slice(0, 48);
  return value || "deck";
}

export async function exportDeckPreset(
  name: string,
  cards: readonly string[],
): Promise<string | null> {
  if (!isTauri()) {
    throw new Error("덱 프리셋 공유는 데스크탑 앱에서만 가능합니다.");
  }
  const destination = await save({
    title: "덱 프리셋 내보내기",
    defaultPath: `${slug(name)}.deck.json`,
    filters: [{ name: "Deck preset", extensions: ["json"] }],
  });
  if (!destination) return null;
  const document = createDeckPresetDocument(name, cards);
  return invoke<string>("export_text_file", {
    destination,
    content: `${JSON.stringify(document, null, 2)}\n`,
  });
}

export async function importDeckPreset(): Promise<DeckPresetDocument | null> {
  if (!isTauri()) {
    throw new Error("덱 프리셋 공유는 데스크탑 앱에서만 가능합니다.");
  }
  const source = await open({
    title: "덱 프리셋 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "Deck preset", extensions: ["json"] }],
  });
  if (typeof source !== "string") return null;
  const text = await invoke<string>("read_text_file", { source });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON 파일을 읽을 수 없습니다.");
  }
  const document = parseDeckPresetDocument(raw);
  if (!document) {
    throw new Error("AI Game Maker 덱 프리셋 형식이 아닙니다.");
  }
  return document;
}

export async function exportDeckBundle(
  presets: readonly { name: string; cards: readonly string[] }[],
): Promise<string | null> {
  if (!isTauri()) {
    throw new Error("덱 프리셋 공유는 데스크탑 앱에서만 가능합니다.");
  }
  const destination = await save({
    title: "덱 프리셋 전체 내보내기",
    defaultPath: "deck-presets.decks.json",
    filters: [{ name: "Deck presets", extensions: ["json"] }],
  });
  if (!destination) return null;
  const document = createDeckPresetBundle(presets);
  return invoke<string>("export_text_file", {
    destination,
    content: `${JSON.stringify(document, null, 2)}\n`,
  });
}

export async function importDeckPresets(): Promise<DeckPresetDocument[]> {
  if (!isTauri()) {
    throw new Error("덱 프리셋 공유는 데스크탑 앱에서만 가능합니다.");
  }
  const source = await open({
    title: "덱 프리셋 가져오기",
    directory: false,
    multiple: false,
    filters: [{ name: "Deck presets", extensions: ["json"] }],
  });
  if (typeof source !== "string") return [];
  const text = await invoke<string>("read_text_file", { source });
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("JSON 파일을 읽을 수 없습니다.");
  }
  const bundle = parseDeckPresetBundle(raw);
  if (bundle) {
    return bundle.presets.map((preset) => ({
      format: "aigm-deck-preset" as const,
      version: 1,
      name: preset.name,
      cards: preset.cards,
    }));
  }
  const single = parseDeckPresetDocument(raw);
  if (single) return [single];
  throw new Error("AI Game Maker 덱 프리셋 형식이 아닙니다.");
}
