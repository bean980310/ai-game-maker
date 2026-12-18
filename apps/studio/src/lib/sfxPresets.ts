export interface SfxPreset {
  id: string;
  name: string;
  prompt: string;
  category: string;
  tags?: string[];
  builtin?: boolean;
}

const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 20;

export const SFX_TAG_SUGGESTIONS = ["전투", "자연", "UI", "감정", "이동", "보스", "공용"];

export function normalizeSfxTags(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const tag = entry.trim().replace(/^#+/, "").slice(0, MAX_TAG_LENGTH);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

export const SFX_CATEGORIES = ["전체", "UI", "자연", "전투", "감정", "이동", "사용자"] as const;

const BUILTIN_CATEGORY_COLORS: Record<string, string> = {
  전체: "#8b9bb0",
  UI: "#7cf5c4",
  자연: "#6ee7b7",
  전투: "#f87171",
  감정: "#fbbf24",
  이동: "#60a5fa",
  사용자: "#c084fc",
};

const BUILTIN_CATEGORY_ICONS: Record<string, string> = {
  전체: "🎛️",
  UI: "🖱️",
  자연: "🌿",
  전투: "⚔️",
  감정: "💗",
  이동: "👣",
  사용자: "⭐",
};

export const SFX_ICON_CHOICES = [
  "🎛️",
  "🖱️",
  "🌿",
  "⚔️",
  "💗",
  "👣",
  "⭐",
  "🎵",
  "🔔",
  "🎚️",
  "🎶",
  "📣",
  "💥",
  "✨",
  "🌙",
  "☀️",
  "🔥",
  "💧",
  "❄️",
  "⚡",
  "🏹",
  "🛡️",
  "🎯",
  "📦",
] as const;

const CATEGORY_ICONS_KEY = "aigm.sfx.category-icons.v1";

export function loadSfxCategoryIcons(): Record<string, string> {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(CATEGORY_ICONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const icons: Record<string, string> = {};
    for (const [category, icon] of Object.entries(parsed)) {
      if (typeof icon === "string" && icon.trim()) {
        icons[category.slice(0, 20)] = icon.trim().slice(0, 8);
      }
    }
    return icons;
  } catch {
    return {};
  }
}

function writeSfxCategoryIcons(icons: Record<string, string>): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CATEGORY_ICONS_KEY, JSON.stringify(icons));
  } catch {
    // Ignore quota/private mode.
  }
}

/** Saves a custom icon for a category; an empty icon restores the default. */
export function saveSfxCategoryIcon(category: string, icon: string): void {
  const key = category.trim().slice(0, 20);
  if (!key) return;
  const icons = loadSfxCategoryIcons();
  const trimmed = icon.trim().slice(0, 8);
  if (trimmed) icons[key] = trimmed;
  else delete icons[key];
  writeSfxCategoryIcons(icons);
}

/** Stable icon for a category chip. */
export function categoryIcon(
  category: string,
  overrides: Record<string, string> = loadSfxCategoryIcons(),
): string {
  const custom = overrides[category];
  if (custom) return custom;
  const builtin = BUILTIN_CATEGORY_ICONS[category];
  if (builtin) return builtin;
  const icons = ["🎵", "🔔", "🎚️", "🎶", "📣"];
  let hash = 0;
  for (const character of category) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return icons[hash % icons.length] ?? "🎵";
}

/** Stable color for a category chip/preset accent. */
export function categoryColor(category: string): string {
  const builtin = BUILTIN_CATEGORY_COLORS[category];
  if (builtin) return builtin;
  let hash = 0;
  for (const character of category) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return `hsl(${hash % 360} 70% 65%)`;
}

export const BUILTIN_SFX_PRESETS: SfxPreset[] = [
  { id: "ui-click", name: "클릭", prompt: "짧은 UI 클릭", category: "UI", builtin: true },
  { id: "ui-confirm", name: "확인", prompt: "밝은 확인 알림", category: "UI", builtin: true },
  { id: "ui-cancel", name: "취소", prompt: "낮은 취소 알림", category: "UI", builtin: true },
  { id: "ui-alert", name: "알림", prompt: "주의를 끄는 알림", category: "UI", builtin: true },
  { id: "ui-error", name: "오류", prompt: "짧은 오류 버저", category: "UI", builtin: true },
  {
    id: "nature-wind",
    name: "바람",
    prompt: "부드러운 바람 소리",
    category: "자연",
    builtin: true,
  },
  { id: "nature-rain", name: "비", prompt: "잔잔한 빗소리", category: "자연", builtin: true },
  {
    id: "nature-thunder",
    name: "천둥",
    prompt: "멀리서 울리는 천둥",
    category: "자연",
    builtin: true,
  },
  {
    id: "nature-wave",
    name: "파도",
    prompt: "해변의 파도 소리",
    category: "자연",
    builtin: true,
  },
  { id: "nature-bird", name: "새", prompt: "새의 지저귐", category: "자연", builtin: true },
  { id: "combat-hit", name: "타격", prompt: "묵직한 타격음", category: "전투", builtin: true },
  {
    id: "combat-explosion",
    name: "폭발",
    prompt: "짧은 폭발음",
    category: "전투",
    builtin: true,
  },
  { id: "combat-sword", name: "검", prompt: "검과 검의 충돌", category: "전투", builtin: true },
  {
    id: "combat-magic",
    name: "마법",
    prompt: "반짝이는 마법 시전",
    category: "전투",
    builtin: true,
  },
  {
    id: "combat-block",
    name: "방어",
    prompt: "금속 방어막 충돌",
    category: "전투",
    builtin: true,
  },
  { id: "emotion-chime", name: "차임", prompt: "맑은 차임벨", category: "감정", builtin: true },
  {
    id: "emotion-heart",
    name: "하트",
    prompt: "따뜻한 하트 사운드",
    category: "감정",
    builtin: true,
  },
  {
    id: "emotion-sad",
    name: "슬픔",
    prompt: "낮게 가라앉는 슬픈 음",
    category: "감정",
    builtin: true,
  },
  {
    id: "emotion-tension",
    name: "긴장",
    prompt: "긴장감 있는 저음",
    category: "감정",
    builtin: true,
  },
  {
    id: "emotion-victory",
    name: "승리",
    prompt: "짧은 승리 팡파르",
    category: "감정",
    builtin: true,
  },
  {
    id: "move-step",
    name: "발소리",
    prompt: "한 걸음 발소리",
    category: "이동",
    builtin: true,
  },
  { id: "move-door", name: "문", prompt: "삐걱이는 문", category: "이동", builtin: true },
  {
    id: "move-pocket",
    name: "주머니",
    prompt: "주머니를 뒤지는 소리",
    category: "이동",
    builtin: true,
  },
  { id: "move-jump", name: "점프", prompt: "가벼운 점프", category: "이동", builtin: true },
  { id: "move-land", name: "착지", prompt: "묵직한 착지", category: "이동", builtin: true },
];

const KEY = "aigm.sfx.presets.v1";
const MAX_CUSTOM = 40;

function isPreset(value: unknown): value is SfxPreset {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry["id"] === "string" &&
    typeof entry["name"] === "string" &&
    typeof entry["prompt"] === "string" &&
    typeof entry["category"] === "string"
  );
}

export function loadCustomSfxPresets(): SfxPreset[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isPreset)
      .map((preset) => ({
        ...preset,
        tags: normalizeSfxTags(preset.tags),
        builtin: false,
      }))
      .slice(0, MAX_CUSTOM);
  } catch {
    return [];
  }
}

function writeCustomSfxPresets(presets: readonly SfxPreset[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(presets.slice(0, MAX_CUSTOM)));
  } catch {
    // Ignore quota/private mode.
  }
}

export function allSfxPresets(): SfxPreset[] {
  return [...BUILTIN_SFX_PRESETS, ...loadCustomSfxPresets()];
}

export function saveCustomSfxPreset(
  name: string,
  prompt: string,
  category = "사용자",
  tags: unknown = [],
): SfxPreset | null {
  const trimmedName = name.trim().slice(0, 40);
  const trimmedPrompt = prompt.trim().slice(0, 200);
  if (!trimmedName || !trimmedPrompt) return null;
  const preset: SfxPreset = {
    id: `custom-${Date.now().toString(36)}`,
    name: trimmedName,
    prompt: trimmedPrompt,
    category: category.trim().slice(0, 20) || "사용자",
    tags: normalizeSfxTags(tags),
    builtin: false,
  };
  writeCustomSfxPresets([preset, ...loadCustomSfxPresets()]);
  return preset;
}

export function updateCustomSfxPreset(
  id: string,
  name: string,
  prompt: string,
  category?: string,
  tags?: unknown,
): SfxPreset | null {
  const trimmedName = name.trim().slice(0, 40);
  const trimmedPrompt = prompt.trim().slice(0, 200);
  if (!trimmedName || !trimmedPrompt) return null;
  const presets = loadCustomSfxPresets();
  const index = presets.findIndex((preset) => preset.id === id);
  const current = presets[index];
  if (!current) return null;
  const updated: SfxPreset = {
    ...current,
    name: trimmedName,
    prompt: trimmedPrompt,
    category: (category?.trim() || current.category || "사용자").slice(0, 20),
    tags: tags === undefined ? normalizeSfxTags(current.tags) : normalizeSfxTags(tags),
    builtin: false,
  };
  presets[index] = updated;
  writeCustomSfxPresets(presets);
  return updated;
}

export function deleteCustomSfxPreset(id: string): void {
  writeCustomSfxPresets(loadCustomSfxPresets().filter((preset) => preset.id !== id));
}

export type SfxTagUpdateMode = "add" | "remove" | "replace";

/** Adds, removes or replaces tags on multiple custom presets at once. */
export function updateCustomSfxPresetTags(
  ids: readonly string[],
  tags: unknown,
  mode: SfxTagUpdateMode = "add",
): number {
  const idSet = new Set(ids);
  if (idSet.size === 0) return 0;
  const incoming = normalizeSfxTags(tags);
  if (mode !== "replace" && incoming.length === 0) return 0;
  const removeKeys = new Set(incoming.map((tag) => tag.toLowerCase()));
  let changed = 0;
  const next = loadCustomSfxPresets().map((preset) => {
    if (!idSet.has(preset.id)) return preset;
    const current = normalizeSfxTags(preset.tags);
    let nextTags: string[];
    if (mode === "replace") {
      nextTags = incoming;
    } else if (mode === "remove") {
      nextTags = current.filter((tag) => !removeKeys.has(tag.toLowerCase()));
    } else {
      nextTags = normalizeSfxTags([...current, ...incoming]);
    }
    if (JSON.stringify(current) === JSON.stringify(nextTags)) return preset;
    changed += 1;
    return { ...preset, tags: nextTags };
  });
  if (changed > 0) writeCustomSfxPresets(next);
  return changed;
}

export function clearCustomSfxPresets(): void {
  writeCustomSfxPresets([]);
}

export const SFX_PRESET_LIBRARY_FORMAT = "aigm-sfx-presets";
export const SFX_PRESET_LIBRARY_VERSION = 1;

export interface SfxPresetLibrary {
  format: typeof SFX_PRESET_LIBRARY_FORMAT;
  version: number;
  presets: SfxPreset[];
}

export function createSfxPresetLibrary(presets: readonly SfxPreset[]): SfxPresetLibrary {
  return {
    format: SFX_PRESET_LIBRARY_FORMAT,
    version: SFX_PRESET_LIBRARY_VERSION,
    presets: presets
      .filter((preset) => !preset.builtin)
      .map((preset) => ({
        id: preset.id,
        name: preset.name,
        prompt: preset.prompt,
        category: preset.category.trim().slice(0, 20) || "사용자",
        tags: normalizeSfxTags(preset.tags),
        builtin: false,
      }))
      .slice(0, MAX_CUSTOM),
  };
}

export function parseSfxPresetLibrary(raw: unknown): SfxPreset[] | null {
  if (typeof raw !== "object" || raw === null) return null;
  const data = raw as Record<string, unknown>;
  if (
    data["format"] !== SFX_PRESET_LIBRARY_FORMAT ||
    data["version"] !== SFX_PRESET_LIBRARY_VERSION
  ) {
    return null;
  }
  if (!Array.isArray(data["presets"])) return null;
  const presets = data["presets"]
    .filter(isPreset)
    .map((preset) => ({
      id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: preset.name.trim().slice(0, 40),
      prompt: preset.prompt.trim().slice(0, 200),
      category: preset.category.trim().slice(0, 20) || "사용자",
      tags: normalizeSfxTags(preset.tags),
      builtin: false,
    }))
    .filter((preset) => preset.name && preset.prompt)
    .slice(0, MAX_CUSTOM);
  return presets.length > 0 ? presets : null;
}

export function importSfxPresets(presets: readonly SfxPreset[]): void {
  const existing = loadCustomSfxPresets();
  const seen = new Set(existing.map((preset) => `${preset.name}\u0000${preset.prompt}`));
  const additions = presets.filter(
    (preset) => !seen.has(`${preset.name}\u0000${preset.prompt}`),
  );
  writeCustomSfxPresets([...additions, ...existing]);
}
