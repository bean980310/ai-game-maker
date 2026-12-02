import type { Entity } from "@aigm/schema";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readComponent(entity: Entity, type: string): Record<string, unknown> {
  const value = entity.components[type];
  return isRecord(value) ? value : {};
}

export function normalizeColor(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#8fb8ff";
}

export function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}
