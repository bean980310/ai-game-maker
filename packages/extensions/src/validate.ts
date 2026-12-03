import type { KitExtension } from "./index";

export interface ExtensionValidation {
  ok: boolean;
  errors: string[];
  manifest?: KitExtension;
}

const ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const COMPONENT_KEY_PATTERN = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, field: string, max: number, errors: string[]): string {
  if (typeof value !== "string" || !value.trim()) {
    errors.push(`${field} must be a non-empty string`);
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    errors.push(`${field} must be at most ${max} characters`);
  }
  return trimmed.slice(0, max);
}

function stringArray(
  value: unknown,
  field: string,
  errors: string[],
  options: { pattern?: RegExp; label?: string } = {},
): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${field} must be a non-empty string array`);
    return [];
  }
  const seen = new Set<string>();
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !entry.trim()) {
      errors.push(`${field} contains a non-string entry`);
      continue;
    }
    const trimmed = entry.trim();
    if (options.pattern && !options.pattern.test(trimmed)) {
      errors.push(`${field} entry "${trimmed}" is not a valid ${options.label ?? "value"}`);
      continue;
    }
    if (seen.has(trimmed)) {
      errors.push(`${field} contains duplicate "${trimmed}"`);
      continue;
    }
    seen.add(trimmed);
    items.push(trimmed);
  }
  return items;
}

/** Validates a JSON manifest before it is merged into the extension registry. */
export function validateExtensionManifest(raw: unknown): ExtensionValidation {
  const errors: string[] = [];
  if (!isRecord(raw)) {
    return { ok: false, errors: ["manifest must be an object"] };
  }

  const id = text(raw["id"], "id", 32, errors);
  if (id && !ID_PATTERN.test(id)) {
    errors.push("id must match ^[a-z][a-z0-9-]{1,31}$");
  }
  const name = text(raw["name"], "name", 40, errors);
  const version = text(raw["version"], "version", 40, errors);
  if (version && !VERSION_PATTERN.test(version)) {
    errors.push("version must look like 1.2.3");
  }
  const description = text(raw["description"], "description", 200, errors);
  const genre = text(raw["genre"], "genre", 40, errors);
  const entityKinds = stringArray(raw["entityKinds"], "entityKinds", errors);
  const componentKeys = stringArray(raw["componentKeys"], "componentKeys", errors, {
    pattern: COMPONENT_KEY_PATTERN,
    label: "namespaced component key",
  });
  const capabilities = stringArray(raw["capabilities"], "capabilities", errors);

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    errors: [],
    manifest: {
      id,
      name,
      version,
      description,
      genre,
      entityKinds,
      componentKeys,
      capabilities,
    },
  };
}

export function validateExtensionRegistry(
  extensions: readonly KitExtension[],
): ExtensionValidation {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const extension of extensions) {
    const result = validateExtensionManifest(extension);
    if (!result.ok) {
      errors.push(...result.errors.map((error) => `${extension.id}: ${error}`));
    }
    if (seen.has(extension.id)) {
      errors.push(`duplicate extension id: ${extension.id}`);
    }
    seen.add(extension.id);
  }
  return { ok: errors.length === 0, errors };
}
