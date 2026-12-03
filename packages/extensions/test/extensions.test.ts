import { describe, expect, it } from "vitest";
import {
  EXTENSION_API_VERSION,
  EXTENSIONS,
  extensionForEntityKind,
  getExtension,
  listExtensions,
} from "../src";

describe("extension registry", () => {
  it("exposes a versioned, unique registry", () => {
    expect(EXTENSION_API_VERSION).toBe(1);
    const ids = EXTENSIONS.map((extension) => extension.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(listExtensions()).toHaveLength(4);
  });

  it("looks up kits by id", () => {
    expect(getExtension("tcg")?.capabilities).toContain("simulation");
    expect(getExtension("nope")).toBeUndefined();
  });

  it("maps entity kinds back to their kit", () => {
    expect(extensionForEntityKind("card")?.id).toBe("tcg");
    expect(extensionForEntityKind("trpg.scene")?.id).toBe("trpg");
    expect(extensionForEntityKind("rpg.session")?.id).toBe("rpg");
    expect(extensionForEntityKind("scene")?.id).toBe("vn");
    expect(extensionForEntityKind("unknown")).toBeUndefined();
  });
});
