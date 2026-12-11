/**
 * Portable share links for search/clipboard templates.
 *
 * A link embeds the template payload as UTF-8 JSON in base64url, so it works
 * offline and without a server:
 *
 *   aigm-template:v1:<base64url({ format, version, templates })>
 *
 * Parsing also accepts the bare base64url payload or the raw JSON object.
 */

export interface TemplateLinkEntry {
  id: string;
  name: string;
  body: string;
}

export const TEMPLATE_LINK_PREFIX = "aigm-template:v1:";
export const TEMPLATE_LINK_FORMAT = "aigm-template";
export const TEMPLATE_LINK_VERSION = 1;
export const MAX_TEMPLATE_LINK_ENTRIES = 30;
const MAX_NAME_LENGTH = 80;
const MAX_BODY_LENGTH = 20_000;

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** UTF-8 bytes without relying on DOM/Node globals. */
function utf8Bytes(text: string): number[] {
  const encoded = encodeURIComponent(text);
  const bytes: number[] = [];
  for (let index = 0; index < encoded.length; index += 1) {
    const character = encoded.charAt(index);
    if (character === "%") {
      bytes.push(Number.parseInt(encoded.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      bytes.push(character.charCodeAt(0));
    }
  }
  return bytes;
}

function utf8String(bytes: readonly number[]): string {
  let encoded = "";
  for (const byte of bytes) {
    encoded += `%${byte.toString(16).padStart(2, "0")}`;
  }
  return decodeURIComponent(encoded);
}

function toBase64Url(text: string): string {
  const bytes = utf8Bytes(text);
  let out = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    out += BASE64URL_ALPHABET.charAt(first >> 2);
    if (second === undefined) {
      out += BASE64URL_ALPHABET.charAt((first & 3) << 4);
    } else {
      out += BASE64URL_ALPHABET.charAt(((first & 3) << 4) | (second >> 4));
      if (third === undefined) {
        out += BASE64URL_ALPHABET.charAt((second & 15) << 2);
      } else {
        out += BASE64URL_ALPHABET.charAt(((second & 15) << 2) | (third >> 6));
        out += BASE64URL_ALPHABET.charAt(third & 63);
      }
    }
  }
  return out;
}

function fromBase64Url(value: string): string | null {
  const clean = value.replace(/=+$/, "");
  if (!/^[A-Za-z0-9_-]*$/.test(clean)) return null;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of clean) {
    const index = BASE64URL_ALPHABET.indexOf(character);
    if (index < 0) return null;
    buffer = (buffer << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  try {
    return utf8String(bytes);
  } catch {
    return null;
  }
}

function sanitizeEntry(value: unknown): TemplateLinkEntry | null {
  if (typeof value !== "object" || value === null) return null;
  const entry = value as Record<string, unknown>;
  if (
    typeof entry["id"] !== "string" ||
    typeof entry["name"] !== "string" ||
    typeof entry["body"] !== "string"
  ) {
    return null;
  }
  const id = entry["id"].trim().slice(0, 60);
  const name = entry["name"].trim().slice(0, MAX_NAME_LENGTH);
  const body = entry["body"].slice(0, MAX_BODY_LENGTH);
  if (!id || !name) return null;
  return { id, name, body };
}

export function encodeTemplateLink(templates: readonly TemplateLinkEntry[]): string {
  const payload = {
    format: TEMPLATE_LINK_FORMAT,
    version: TEMPLATE_LINK_VERSION,
    templates: templates
      .slice(0, MAX_TEMPLATE_LINK_ENTRIES)
      .map((template) => sanitizeEntry(template))
      .filter((template): template is TemplateLinkEntry => template !== null),
  };
  return `${TEMPLATE_LINK_PREFIX}${toBase64Url(JSON.stringify(payload))}`;
}

export function decodeTemplateLink(link: string): TemplateLinkEntry[] | null {
  const trimmed = link.trim();
  if (!trimmed) return null;

  let raw: unknown;
  if (trimmed.startsWith("{")) {
    try {
      raw = JSON.parse(trimmed);
    } catch {
      return null;
    }
  } else {
    const encoded = trimmed.startsWith(TEMPLATE_LINK_PREFIX)
      ? trimmed.slice(TEMPLATE_LINK_PREFIX.length)
      : trimmed.startsWith("aigm-template:")
        ? trimmed.slice("aigm-template:".length).replace(/^v1:/, "")
        : trimmed;
    const text = fromBase64Url(encoded);
    if (!text) return null;
    try {
      raw = JSON.parse(text);
    } catch {
      return null;
    }
  }

  if (typeof raw !== "object" || raw === null) return null;
  const data = raw as Record<string, unknown>;
  if (data["format"] !== TEMPLATE_LINK_FORMAT || data["version"] !== TEMPLATE_LINK_VERSION) {
    return null;
  }
  if (!Array.isArray(data["templates"])) return null;
  const templates = data["templates"]
    .map(sanitizeEntry)
    .filter((template): template is TemplateLinkEntry => template !== null)
    .slice(0, MAX_TEMPLATE_LINK_ENTRIES);
  return templates.length > 0 ? templates : null;
}
