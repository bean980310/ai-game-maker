import { describe, expect, it } from "vitest";
import {
  TEMPLATE_LINK_PREFIX,
  decodeTemplateLink,
  encodeTemplateLink,
} from "../src/templateLink";

const reportTemplate = { id: "t1", name: "리포트", body: "# {{query}}\n{{table}}" };
const memoTemplate = { id: "t2", name: "짧은 메모", body: "{{count}}개 · {{date}}" };
const templates = [reportTemplate, memoTemplate];

describe("template share links", () => {
  it("round-trips a template library through a link", () => {
    const link = encodeTemplateLink(templates);
    expect(link.startsWith(TEMPLATE_LINK_PREFIX)).toBe(true);
    expect(decodeTemplateLink(link)).toEqual(templates);
  });

  it("accepts a bare payload and raw JSON", () => {
    const link = encodeTemplateLink([reportTemplate]);
    const bare = link.slice(TEMPLATE_LINK_PREFIX.length);
    expect(decodeTemplateLink(bare)).toEqual([reportTemplate]);

    const json = JSON.stringify({
      format: "aigm-template",
      version: 1,
      templates: [memoTemplate],
    });
    expect(decodeTemplateLink(json)).toEqual([memoTemplate]);
  });

  it("rejects malformed links and invalid payloads", () => {
    expect(decodeTemplateLink("")).toBeNull();
    expect(decodeTemplateLink("aigm-template:v1:not-base64!!")).toBeNull();
    expect(
      decodeTemplateLink(
        JSON.stringify({ format: "other", version: 1, templates: [reportTemplate] }),
      ),
    ).toBeNull();
    expect(
      decodeTemplateLink(
        JSON.stringify({ format: "aigm-template", version: 2, templates: [] }),
      ),
    ).toBeNull();
  });
});
