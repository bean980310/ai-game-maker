import type { WorldState } from "@aigm/engine";
import {
  VN_RESOURCE,
  type VnBacklogEntry,
  type VnChoice,
  type VnLine,
  type VnState,
  type VnStatus,
} from "./types";

export const VN_SAVE_VERSION = 1;
const MAX_SAVE_ENTRIES = 256;
const MAX_CHOICES = 64;
const MAX_TEXT = 4000;

export interface VnSave {
  version: number;
  savedAt: number;
  state: VnState;
}

/** localStorage key shared by the studio preview and the exported player. */
export function vnSaveKey(projectId: string): string {
  return `aigm.vn.save.v1:${projectId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.slice(0, MAX_TEXT) : fallback;
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value.slice(0, MAX_TEXT) : null;
}

function isStatus(value: unknown): value is VnStatus {
  return value === "idle" || value === "line" || value === "choice" || value === "ended";
}

function emptyState(): VnState {
  return {
    status: "idle",
    flowId: null,
    nodeId: null,
    line: null,
    prompt: null,
    choices: [],
    backgroundId: null,
    history: [],
    backlog: [],
    vars: {},
    error: null,
  };
}

function normalizeLine(value: unknown): VnLine | null {
  if (!isRecord(value)) return null;
  const nodeId = nullableText(value["nodeId"]);
  if (!nodeId) return null;
  return {
    nodeId,
    speakerId: nullableText(value["speakerId"]),
    speakerName: text(value["speakerName"], "나레이션"),
    text: text(value["text"]),
    voiceAssetId: nullableText(value["voiceAssetId"]),
    sfxAssetId: nullableText(value["sfxAssetId"]),
  };
}

function normalizeChoices(value: unknown): VnChoice[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): VnChoice[] => {
      if (!isRecord(entry)) return [];
      const edgeId = nullableText(entry["edgeId"]);
      const targetId = nullableText(entry["targetId"]);
      if (!edgeId || !targetId) return [];
      return [{ edgeId, targetId, label: text(entry["label"], targetId) }];
    })
    .slice(0, MAX_CHOICES);
}

function normalizeBacklog(value: unknown): VnBacklogEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry): VnBacklogEntry[] => {
      if (!isRecord(entry)) return [];
      const nodeId = nullableText(entry["nodeId"]);
      if (!nodeId) return [];
      return [
        {
          nodeId,
          speakerName: text(entry["speakerName"], "나레이션"),
          text: text(entry["text"]),
        },
      ];
    })
    .slice(-MAX_SAVE_ENTRIES);
}

export function normalizeVnState(value: unknown): VnState | null {
  if (!isRecord(value)) return null;
  const vars = isRecord(value["vars"]) ? { ...value["vars"] } : {};
  return {
    status: isStatus(value["status"]) ? value["status"] : "idle",
    flowId: nullableText(value["flowId"]),
    nodeId: nullableText(value["nodeId"]),
    line: normalizeLine(value["line"]),
    prompt: nullableText(value["prompt"]),
    choices: normalizeChoices(value["choices"]),
    backgroundId: nullableText(value["backgroundId"]),
    history: Array.isArray(value["history"])
      ? value["history"]
          .filter((entry): entry is string => typeof entry === "string")
          .slice(-MAX_SAVE_ENTRIES)
      : [],
    backlog: normalizeBacklog(value["backlog"]),
    vars,
    error: nullableText(value["error"]),
  };
}

export function normalizeVnSave(value: unknown): VnSave | null {
  if (!isRecord(value) || value["version"] !== VN_SAVE_VERSION) return null;
  const state = normalizeVnState(value["state"]);
  if (!state) return null;
  const savedAt =
    typeof value["savedAt"] === "number" && Number.isFinite(value["savedAt"])
      ? value["savedAt"]
      : Date.now();
  return { version: VN_SAVE_VERSION, savedAt, state };
}

export function snapshotVnSave(state: VnState, now = Date.now()): VnSave {
  return { version: VN_SAVE_VERSION, savedAt: now, state: structuredClone(state) };
}

export function snapshotVnSaveFromWorld(world: WorldState, now = Date.now()): VnSave {
  const resource = world.resources[VN_RESOURCE];
  const state =
    isRecord(resource) && isRecord(resource["state"])
      ? normalizeVnState(resource["state"])
      : null;
  return snapshotVnSave(state ?? emptyState(), now);
}

export const VN_SAVE_DOCUMENT_FORMAT = "aigm-vn-save";
export const VN_SAVE_DOCUMENT_VERSION = 1;

export interface VnSaveDocument {
  format: typeof VN_SAVE_DOCUMENT_FORMAT;
  version: number;
  name: string;
  save: VnSave;
}

export function createVnSaveDocument(name: string, save: VnSave): VnSaveDocument {
  return {
    format: VN_SAVE_DOCUMENT_FORMAT,
    version: VN_SAVE_DOCUMENT_VERSION,
    name: name.trim().slice(0, 60) || "VN 세이브",
    save,
  };
}

export function parseVnSaveDocument(raw: unknown): VnSaveDocument | null {
  if (!isRecord(raw)) return null;
  if (
    raw["format"] !== VN_SAVE_DOCUMENT_FORMAT ||
    raw["version"] !== VN_SAVE_DOCUMENT_VERSION
  ) {
    return null;
  }
  const name = typeof raw["name"] === "string" ? raw["name"].trim().slice(0, 60) : "";
  if (!name) return null;
  const save = normalizeVnSave(raw["save"]);
  if (!save) return null;
  return { format: VN_SAVE_DOCUMENT_FORMAT, version: VN_SAVE_DOCUMENT_VERSION, name, save };
}

export interface VnSaveSlot {
  id: string;
  name: string;
  savedAt: number;
  save: VnSave;
}

const SLOTS_KEY_PREFIX = "aigm.vn.saves.v1:";
const MAX_SLOTS = 20;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getStorage(): StorageLike | null {
  return (globalThis as { localStorage?: StorageLike }).localStorage ?? null;
}

export function vnSlotsKey(projectId: string): string {
  return `${SLOTS_KEY_PREFIX}${projectId}`;
}

export function newVnSlotId(): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const random = cryptoApi?.randomUUID
    ? cryptoApi.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `save-${random}`;
}

function writeSlots(projectId: string, slots: readonly VnSaveSlot[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(vnSlotsKey(projectId), JSON.stringify(slots.slice(0, MAX_SLOTS)));
  } catch {
    // Ignore quota/private mode.
  }
}

function readSlots(projectId: string): VnSaveSlot[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(vnSlotsKey(projectId));
    if (!raw) return migrateLegacySlot(projectId);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .flatMap((entry): VnSaveSlot[] => {
        if (!isRecord(entry)) return [];
        const save = normalizeVnSave(entry["save"]);
        if (!save) return [];
        const id =
          typeof entry["id"] === "string" && entry["id"].trim()
            ? entry["id"].trim().slice(0, 80)
            : newVnSlotId();
        const name =
          typeof entry["name"] === "string" && entry["name"].trim()
            ? entry["name"].trim().slice(0, 60)
            : "세이브";
        const savedAt =
          typeof entry["savedAt"] === "number" && Number.isFinite(entry["savedAt"])
            ? entry["savedAt"]
            : save.savedAt;
        return [{ id, name, savedAt, save }];
      })
      .sort((left, right) => right.savedAt - left.savedAt)
      .slice(0, MAX_SLOTS);
  } catch {
    return [];
  }
}

function migrateLegacySlot(projectId: string): VnSaveSlot[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(vnSaveKey(projectId));
    if (!raw) return [];
    const save = normalizeVnSave(JSON.parse(raw));
    if (!save) return [];
    const slot: VnSaveSlot = {
      id: newVnSlotId(),
      name: "이전 세이브",
      savedAt: save.savedAt,
      save,
    };
    writeSlots(projectId, [slot]);
    return [slot];
  } catch {
    return [];
  }
}

export function listVnSaveSlots(projectId: string): VnSaveSlot[] {
  return readSlots(projectId);
}

export function saveVnSlot(projectId: string, name: string, save: VnSave): VnSaveSlot {
  const trimmed = name.trim().slice(0, 60);
  const slot: VnSaveSlot = {
    id: newVnSlotId(),
    name: trimmed || `세이브 ${new Date(save.savedAt).toLocaleString("ko-KR")}`,
    savedAt: save.savedAt,
    save,
  };
  writeSlots(projectId, [slot, ...readSlots(projectId)]);
  return slot;
}

export function saveVnSlotWithId(
  projectId: string,
  id: string,
  name: string,
  savedAt: number,
  save: VnSave,
): VnSaveSlot {
  const slot: VnSaveSlot = {
    id: id.trim().slice(0, 80) || newVnSlotId(),
    name: name.trim().slice(0, 60) || "세이브",
    savedAt,
    save,
  };
  const others = readSlots(projectId).filter((entry) => entry.id !== slot.id);
  writeSlots(projectId, [slot, ...others]);
  return slot;
}

export function loadVnSaveSlot(projectId: string, id: string): VnSave | null {
  return readSlots(projectId).find((slot) => slot.id === id)?.save ?? null;
}

export type VnSaveConflictResolution = "overwrite" | "rename" | "skip";

export function uniqueVnSlotName(name: string, taken: readonly string[]): string {
  const trimmed = name.trim() || "세이브";
  if (!taken.includes(trimmed)) return trimmed;
  let index = 2;
  while (taken.includes(`${trimmed} (${index})`)) index += 1;
  return `${trimmed} (${index})`;
}

export interface VnSaveMergeResult {
  added: number;
  renamed: number;
  skipped: number;
}

/** Merges incoming slots into local storage using the chosen conflict policy. */
export function mergeVnSaveSlots(
  projectId: string,
  incoming: readonly VnSaveSlot[],
  resolution: VnSaveConflictResolution,
): VnSaveMergeResult {
  const existing = readSlots(projectId);
  const result: VnSaveMergeResult = { added: 0, renamed: 0, skipped: 0 };
  const next = [...existing];

  for (const slot of incoming) {
    const conflictIndex = next.findIndex(
      (entry) => entry.id === slot.id || entry.name === slot.name,
    );
    if (conflictIndex < 0) {
      next.unshift(slot);
      result.added += 1;
      continue;
    }
    if (resolution === "skip") {
      result.skipped += 1;
      continue;
    }
    if (resolution === "overwrite") {
      const existingSlot = next[conflictIndex];
      if (existingSlot) createVnSaveBackup(projectId, existingSlot);
      next.splice(conflictIndex, 1);
      next.unshift(slot);
      result.added += 1;
      continue;
    }
    const taken = next.map((entry) => entry.name);
    next.unshift({
      ...slot,
      id: newVnSlotId(),
      name: uniqueVnSlotName(slot.name, taken),
    });
    result.renamed += 1;
  }

  writeSlots(projectId, next);
  return result;
}

export function deleteVnSaveSlot(projectId: string, id: string): void {
  const slots = readSlots(projectId);
  const target = slots.find((slot) => slot.id === id);
  if (target) createVnSaveBackup(projectId, target);
  writeSlots(
    projectId,
    slots.filter((slot) => slot.id !== id),
  );
}

export interface VnSaveBackup {
  id: string;
  name: string;
  savedAt: number;
  createdAt: number;
  save: VnSave;
}

const BACKUP_KEY_PREFIX = "aigm.vn.save-backups.v1:";
const MAX_BACKUPS = 20;

export function vnBackupsKey(projectId: string): string {
  return `${BACKUP_KEY_PREFIX}${projectId}`;
}

function readBackups(projectId: string): VnSaveBackup[] {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(vnBackupsKey(projectId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .flatMap((entry): VnSaveBackup[] => {
        if (!isRecord(entry)) return [];
        const save = normalizeVnSave(entry["save"]);
        if (!save) return [];
        return [
          {
            id:
              typeof entry["id"] === "string" && entry["id"].trim()
                ? entry["id"].trim().slice(0, 80)
                : newVnSlotId(),
            name:
              typeof entry["name"] === "string" && entry["name"].trim()
                ? entry["name"].trim().slice(0, 60)
                : "백업",
            savedAt: typeof entry["savedAt"] === "number" ? entry["savedAt"] : save.savedAt,
            createdAt: typeof entry["createdAt"] === "number" ? entry["createdAt"] : Date.now(),
            save,
          },
        ];
      })
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, MAX_BACKUPS);
  } catch {
    return [];
  }
}

function writeBackups(projectId: string, backups: readonly VnSaveBackup[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(vnBackupsKey(projectId), JSON.stringify(backups.slice(0, MAX_BACKUPS)));
  } catch {
    // Ignore quota/private mode.
  }
}

export function createVnSaveBackup(projectId: string, slot: VnSaveSlot): VnSaveBackup {
  const backup: VnSaveBackup = {
    id: newVnSlotId(),
    name: slot.name,
    savedAt: slot.savedAt,
    createdAt: Date.now(),
    save: slot.save,
  };
  writeBackups(projectId, [backup, ...readBackups(projectId)]);
  pruneVnSaveBackups(projectId);
  return backup;
}

export interface VnSaveBackupPruneOptions {
  max?: number;
  maxAgeDays?: number;
}

/** Removes duplicates, old backups and anything beyond the retention limit. */
export function pruneVnSaveBackups(
  projectId: string,
  options: VnSaveBackupPruneOptions = {},
): number {
  const max = options.max ?? MAX_BACKUPS;
  const maxAgeDays = options.maxAgeDays ?? 30;
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  const existing = readBackups(projectId);
  const seen = new Set<string>();
  const kept = existing
    .filter((backup) => {
      const key = `${backup.name}\u0000${backup.savedAt}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return backup.createdAt >= cutoff;
    })
    .slice(0, max);
  writeBackups(projectId, kept);
  return existing.length - kept.length;
}

export function listVnSaveBackups(projectId: string): VnSaveBackup[] {
  return readBackups(projectId);
}

export interface VnSaveBackupFilter {
  query?: string;
  maxAgeDays?: number | null;
  from?: number | null;
  to?: number | null;
  now?: number;
}

/** Filters backups by name substring, creation age and/or explicit date range. */
export function filterVnSaveBackups(
  backups: readonly VnSaveBackup[],
  filter: VnSaveBackupFilter = {},
): VnSaveBackup[] {
  const query = filter.query?.trim().toLowerCase() ?? "";
  const maxAgeDays = filter.maxAgeDays ?? null;
  const cutoff =
    maxAgeDays !== null && Number.isFinite(maxAgeDays)
      ? (filter.now ?? Date.now()) - Math.max(0, maxAgeDays) * 24 * 60 * 60 * 1000
      : null;
  const from =
    typeof filter.from === "number" && Number.isFinite(filter.from) ? filter.from : null;
  const to = typeof filter.to === "number" && Number.isFinite(filter.to) ? filter.to : null;
  return backups.filter((backup) => {
    if (query && !backup.name.toLowerCase().includes(query)) return false;
    if (cutoff !== null && backup.createdAt < cutoff) return false;
    if (from !== null && backup.createdAt < from) return false;
    if (to !== null && backup.createdAt > to) return false;
    return true;
  });
}

export interface VnSaveBackupStats {
  count: number;
  bytes: number;
  oldest: number | null;
  newest: number | null;
  names: { name: string; count: number }[];
}

export function vnSaveBackupStatsFromBackups(
  backups: readonly VnSaveBackup[],
): VnSaveBackupStats {
  const names = new Map<string, number>();
  for (const backup of backups) {
    names.set(backup.name, (names.get(backup.name) ?? 0) + 1);
  }
  return {
    count: backups.length,
    bytes: JSON.stringify(backups).length,
    oldest: backups.length > 0 ? Math.min(...backups.map((backup) => backup.createdAt)) : null,
    newest: backups.length > 0 ? Math.max(...backups.map((backup) => backup.createdAt)) : null,
    names: [...names.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name)),
  };
}

export function vnSaveBackupStats(projectId: string): VnSaveBackupStats {
  return vnSaveBackupStatsFromBackups(readBackups(projectId));
}

export function restoreVnSaveBackup(projectId: string, backupId: string): VnSaveSlot | null {
  const backup = readBackups(projectId).find((entry) => entry.id === backupId);
  if (!backup) return null;
  return saveVnSlot(projectId, `복원 · ${backup.name}`, backup.save);
}

export function deleteVnSaveBackup(projectId: string, backupId: string): void {
  writeBackups(
    projectId,
    readBackups(projectId).filter((entry) => entry.id !== backupId),
  );
}

export function renameVnSaveBackup(
  projectId: string,
  backupId: string,
  name: string,
): VnSaveBackup | null {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) return null;
  const backups = readBackups(projectId);
  const index = backups.findIndex((entry) => entry.id === backupId);
  const current = backups[index];
  if (!current) return null;
  const updated: VnSaveBackup = { ...current, name: trimmed };
  backups[index] = updated;
  writeBackups(projectId, backups);
  return updated;
}

export const VN_BACKUP_DOCUMENT_FORMAT = "aigm-vn-save-backups";
export const VN_BACKUP_DOCUMENT_VERSION = 1;

export interface VnSaveBackupDocument {
  format: typeof VN_BACKUP_DOCUMENT_FORMAT;
  version: number;
  backups: VnSaveBackup[];
}

export function createVnSaveBackupDocument(
  backups: readonly VnSaveBackup[],
): VnSaveBackupDocument {
  return {
    format: VN_BACKUP_DOCUMENT_FORMAT,
    version: VN_BACKUP_DOCUMENT_VERSION,
    backups: backups.slice(0, MAX_BACKUPS),
  };
}

export function parseVnSaveBackupDocument(raw: unknown): VnSaveBackup[] | null {
  if (!isRecord(raw)) return null;
  if (
    raw["format"] !== VN_BACKUP_DOCUMENT_FORMAT ||
    raw["version"] !== VN_BACKUP_DOCUMENT_VERSION
  ) {
    return null;
  }
  if (!Array.isArray(raw["backups"])) return null;
  const backups = raw["backups"]
    .flatMap((entry): VnSaveBackup[] => {
      if (!isRecord(entry)) return [];
      const save = normalizeVnSave(entry["save"]);
      if (!save) return [];
      return [
        {
          id: newVnSlotId(),
          name:
            typeof entry["name"] === "string" && entry["name"].trim()
              ? entry["name"].trim().slice(0, 60)
              : "백업",
          savedAt: typeof entry["savedAt"] === "number" ? entry["savedAt"] : save.savedAt,
          createdAt: Date.now(),
          save,
        },
      ];
    })
    .slice(0, MAX_BACKUPS);
  return backups.length > 0 ? backups : null;
}

export function importVnSaveBackups(
  projectId: string,
  backups: readonly VnSaveBackup[],
): number {
  if (backups.length === 0) return 0;
  writeBackups(projectId, [...backups, ...readBackups(projectId)]);
  pruneVnSaveBackups(projectId);
  return backups.length;
}
