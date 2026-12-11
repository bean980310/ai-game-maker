import { decodeTemplateLink, encodeTemplateLink } from "@aigm/project";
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

/** Encodes one template as a portable `aigm-template:v1:` link. */
export function templateShareLink(template: SearchTemplate): string {
  return encodeTemplateLink([template]);
}

/** Encodes the whole library as a portable `aigm-template:v1:` link. */
export function templateLibraryShareLink(templates: readonly SearchTemplate[]): string {
  return encodeTemplateLink(templates);
}

/** Parses a share link, returning an empty array for malformed input. */
export function parseTemplateShareLink(link: string): SearchTemplate[] {
  return decodeTemplateLink(link) ?? [];
}
