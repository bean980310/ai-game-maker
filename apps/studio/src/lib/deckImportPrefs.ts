export type DeckConflictResolution = "rename" | "overwrite" | "skip";

export interface DeckConflictProfile {
  id: string;
  name: string;
  resolution: DeckConflictResolution;
}

interface ConflictProfileStore {
  profiles: DeckConflictProfile[];
  activeId: string;
}

const LEGACY_KEY = "aigm.deck.import-conflict.v1";
const STORE_KEY = "aigm.deck.conflict-profiles.v1";
const DEFAULT_PROFILE_ID = "default";
const DEFAULT_PROFILE_NAME = "기본";
const MAX_PROFILES = 12;

function isResolution(value: unknown): value is DeckConflictResolution {
  return value === "rename" || value === "overwrite" || value === "skip";
}

function readLegacyResolution(): DeckConflictResolution {
  if (typeof localStorage === "undefined") return "rename";
  try {
    const value = localStorage.getItem(LEGACY_KEY);
    return isResolution(value) ? value : "rename";
  } catch {
    return "rename";
  }
}

function defaultStore(): ConflictProfileStore {
  return {
    profiles: [
      {
        id: DEFAULT_PROFILE_ID,
        name: DEFAULT_PROFILE_NAME,
        resolution: readLegacyResolution(),
      },
    ],
    activeId: DEFAULT_PROFILE_ID,
  };
}

function sanitizeProfile(value: unknown): DeckConflictProfile | null {
  if (typeof value !== "object" || value === null) return null;
  const entry = value as Record<string, unknown>;
  if (
    typeof entry["id"] !== "string" ||
    typeof entry["name"] !== "string" ||
    !isResolution(entry["resolution"])
  ) {
    return null;
  }
  const id = entry["id"].trim().slice(0, 60);
  const name = entry["name"].trim().slice(0, 60);
  if (!id || !name) return null;
  return { id, name, resolution: entry["resolution"] };
}

function readStore(): ConflictProfileStore {
  if (typeof localStorage === "undefined") return defaultStore();
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed === "object" && parsed !== null) {
        const data = parsed as Record<string, unknown>;
        const profiles = Array.isArray(data["profiles"])
          ? data["profiles"]
              .map(sanitizeProfile)
              .filter((profile): profile is DeckConflictProfile => profile !== null)
              .slice(0, MAX_PROFILES)
          : [];
        const first = profiles[0];
        if (first) {
          const requested = data["activeId"];
          const activeId =
            typeof requested === "string" &&
            profiles.some((profile) => profile.id === requested)
              ? requested
              : first.id;
          return { profiles, activeId };
        }
      }
    }
  } catch {
    // Fall through to defaults.
  }
  return defaultStore();
}

function writeStore(store: ConflictProfileStore): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota/private mode.
  }
}

export function newConflictProfileId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}`;
  return `profile-${random}`;
}

export function loadConflictProfiles(): DeckConflictProfile[] {
  return readStore().profiles;
}

export function loadActiveConflictProfile(): DeckConflictProfile {
  const store = readStore();
  return (
    store.profiles.find((profile) => profile.id === store.activeId) ??
    store.profiles[0] ?? {
      id: DEFAULT_PROFILE_ID,
      name: DEFAULT_PROFILE_NAME,
      resolution: "rename",
    }
  );
}

export function loadConflictResolution(): DeckConflictResolution {
  return loadActiveConflictProfile().resolution;
}

export function setActiveConflictProfile(id: string): void {
  const store = readStore();
  if (!store.profiles.some((profile) => profile.id === id)) return;
  writeStore({ ...store, activeId: id });
}

/** Updates the active profile, keeping the legacy single-value API working. */
export function saveConflictResolution(value: DeckConflictResolution): void {
  const store = readStore();
  const profiles = store.profiles.map((profile) =>
    profile.id === store.activeId ? { ...profile, resolution: value } : profile,
  );
  writeStore({ profiles, activeId: store.activeId });
}

/** Adds a named profile and makes it active. Returns null for an empty name. */
export function saveConflictProfile(
  name: string,
  resolution: DeckConflictResolution,
): DeckConflictProfile | null {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) return null;
  const store = readStore();
  const profile: DeckConflictProfile = {
    id: newConflictProfileId(),
    name: trimmed,
    resolution,
  };
  const profiles = [...store.profiles, profile].slice(-MAX_PROFILES);
  writeStore({ profiles, activeId: profile.id });
  return profile;
}

export function updateConflictProfile(
  id: string,
  patch: Partial<Pick<DeckConflictProfile, "name" | "resolution">>,
): void {
  const store = readStore();
  const profiles = store.profiles.map((profile) => {
    if (profile.id !== id) return profile;
    const name = patch.name?.trim().slice(0, 60) || profile.name;
    return { ...profile, name, resolution: patch.resolution ?? profile.resolution };
  });
  writeStore({ ...store, profiles });
}

/** Deletes a profile; the last remaining profile is kept. */
export function deleteConflictProfile(id: string): void {
  const store = readStore();
  if (store.profiles.length <= 1) return;
  const profiles = store.profiles.filter((profile) => profile.id !== id);
  const activeId =
    store.activeId === id ? (profiles[0]?.id ?? DEFAULT_PROFILE_ID) : store.activeId;
  writeStore({ profiles, activeId });
}
