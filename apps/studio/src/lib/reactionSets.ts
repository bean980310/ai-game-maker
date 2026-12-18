export interface ReactionSet {
  id: string;
  name: string;
  emojis: string[];
  builtin?: boolean;
}

export const REACTION_SETS: ReactionSet[] = [
  { id: "classic", name: "기본", emojis: ["👍", "👏", "😮", "🔥", "😂"], builtin: true },
  { id: "cheer", name: "응원", emojis: ["🎉", "💪", "🙌", "✨", "👏"], builtin: true },
  { id: "laugh", name: "웃음", emojis: ["😂", "🤣", "😆", "😹", "😄"], builtin: true },
  { id: "battle", name: "전투", emojis: ["⚔️", "🛡️", "💥", "🔥", "👊"], builtin: true },
];

const REACTION_SET_KEY = "aigm.tcg.reaction-set.v1";
const CUSTOM_SETS_KEY = "aigm.tcg.reaction-sets.v1";
const MAX_CUSTOM_SETS = 10;
const MAX_EMOJIS = 5;

export function normalizeReactionEmojis(value: unknown): string[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\s,]+/u)
      : [];
  const seen = new Set<string>();
  const emojis: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const emoji = entry.trim().slice(0, 8);
    if (!emoji || seen.has(emoji)) continue;
    seen.add(emoji);
    emojis.push(emoji);
    if (emojis.length >= MAX_EMOJIS) break;
  }
  return emojis;
}

export function loadCustomReactionSets(): ReactionSet[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(CUSTOM_SETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .flatMap((entry): ReactionSet[] => {
        if (typeof entry !== "object" || entry === null) return [];
        const data = entry as Record<string, unknown>;
        const id = typeof data["id"] === "string" ? data["id"].trim().slice(0, 80) : "";
        const name = typeof data["name"] === "string" ? data["name"].trim().slice(0, 20) : "";
        const emojis = normalizeReactionEmojis(data["emojis"]);
        if (!id || !name || emojis.length === 0) return [];
        return [{ id, name, emojis, builtin: false }];
      })
      .slice(0, MAX_CUSTOM_SETS);
  } catch {
    return [];
  }
}

function writeCustomReactionSets(sets: readonly ReactionSet[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CUSTOM_SETS_KEY, JSON.stringify(sets.slice(0, MAX_CUSTOM_SETS)));
  } catch {
    // Ignore quota/private mode.
  }
}

export function allReactionSets(): ReactionSet[] {
  return [...REACTION_SETS, ...loadCustomReactionSets()];
}

export function reactionSetFor(id: string, sets: readonly ReactionSet[] = allReactionSets()) {
  return sets.find((set) => set.id === id) ?? sets[0] ?? REACTION_SETS[0]!;
}

export function saveCustomReactionSet(name: string, emojis: unknown): ReactionSet | null {
  const trimmedName = name.trim().slice(0, 20);
  const normalized = normalizeReactionEmojis(emojis);
  if (!trimmedName || normalized.length === 0) return null;
  const set: ReactionSet = {
    id: `custom-${Date.now().toString(36)}`,
    name: trimmedName,
    emojis: normalized,
    builtin: false,
  };
  writeCustomReactionSets([set, ...loadCustomReactionSets()]);
  return set;
}

export function updateCustomReactionSet(
  id: string,
  name: string,
  emojis: unknown,
): ReactionSet | null {
  const trimmedName = name.trim().slice(0, 20);
  const normalized = normalizeReactionEmojis(emojis);
  if (!trimmedName || normalized.length === 0) return null;
  const sets = loadCustomReactionSets();
  const index = sets.findIndex((set) => set.id === id);
  const current = sets[index];
  if (!current) return null;
  const updated: ReactionSet = { ...current, name: trimmedName, emojis: normalized };
  sets[index] = updated;
  writeCustomReactionSets(sets);
  return updated;
}

export function deleteCustomReactionSet(id: string): void {
  writeCustomReactionSets(loadCustomReactionSets().filter((set) => set.id !== id));
}

export function loadReactionSetId(): string {
  try {
    const stored = localStorage.getItem(REACTION_SET_KEY);
    return stored && allReactionSets().some((set) => set.id === stored) ? stored : "classic";
  } catch {
    return "classic";
  }
}

export function saveReactionSetId(id: string): void {
  try {
    localStorage.setItem(REACTION_SET_KEY, reactionSetFor(id).id);
  } catch {
    // Ignore quota/private mode.
  }
}
