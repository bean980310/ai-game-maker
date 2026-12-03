export type DeckConflictResolution = "rename" | "overwrite" | "skip";

const KEY = "aigm.deck.import-conflict.v1";

export function loadConflictResolution(): DeckConflictResolution {
  if (typeof localStorage === "undefined") return "rename";
  try {
    const value = localStorage.getItem(KEY);
    return value === "overwrite" || value === "skip" ? value : "rename";
  } catch {
    return "rename";
  }
}

export function saveConflictResolution(value: DeckConflictResolution): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Ignore quota/private mode.
  }
}
