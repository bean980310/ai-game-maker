import { loadCustomTemplate } from "./searchExport";

export interface SearchTemplate {
  id: string;
  name: string;
  body: string;
}

const KEY = "aigm.search.templates.v1";

function isTemplate(value: unknown): value is SearchTemplate {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry["id"] === "string" &&
    typeof entry["name"] === "string" &&
    typeof entry["body"] === "string"
  );
}

export function loadTemplates(): SearchTemplate[] {
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.filter(isTemplate).slice(0, 30);
        }
      }
    } catch {
      // Fall through to legacy migration.
    }
  }
  const legacy = loadCustomTemplate();
  return legacy ? [{ id: "legacy-template", name: "내 템플릿", body: legacy }] : [];
}

export function saveTemplates(templates: readonly SearchTemplate[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(templates.slice(0, 30)));
  } catch {
    // Ignore quota/private mode.
  }
}

export function newTemplateId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}`;
  return `template-${random}`;
}
