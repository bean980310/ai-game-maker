export type Accent = "mint" | "blue" | "amber";
export type TextScale = "100" | "110" | "125";

export interface Preferences {
  accent: Accent;
  textScale: TextScale;
  reduceMotion: boolean;
}

const STORAGE_KEY = "aigm.preferences.v1";

function systemPrefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

const DEFAULTS: Preferences = {
  accent: "mint",
  textScale: "100",
  reduceMotion: false,
};

function isAccent(value: unknown): value is Accent {
  return value === "mint" || value === "blue" || value === "amber";
}

function isTextScale(value: unknown): value is TextScale {
  return value === "100" || value === "110" || value === "125";
}

export function loadPreferences(): Preferences {
  const fallback: Preferences = {
    ...DEFAULTS,
    reduceMotion: systemPrefersReducedMotion(),
  };
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return {
      accent: isAccent(parsed.accent) ? parsed.accent : fallback.accent,
      textScale: isTextScale(parsed.textScale) ? parsed.textScale : fallback.textScale,
      reduceMotion:
        typeof parsed.reduceMotion === "boolean" ? parsed.reduceMotion : fallback.reduceMotion,
    };
  } catch {
    return fallback;
  }
}

export function savePreferences(preferences: Preferences): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Private mode or a full quota: keep the in-memory value only.
  }
}

export function applyPreferences(preferences: Preferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset["accent"] = preferences.accent;
  root.dataset["reduceMotion"] = String(preferences.reduceMotion);
  root.style.setProperty(
    "--ui-scale",
    preferences.textScale === "125" ? "1.25" : preferences.textScale === "110" ? "1.1" : "1",
  );
}
