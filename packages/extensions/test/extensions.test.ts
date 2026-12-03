import { describe, expect, it } from "vitest";
import {
  EXTENSION_API_VERSION,
  EXTENSIONS,
  extensionForEntityKind,
  getExtension,
  listExtensions,
  validateExtensionManifest,
  validateExtensionRegistry,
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

describe("extension manifest validation", () => {
  it("accepts every built-in manifest", () => {
    const result = validateExtensionRegistry(EXTENSIONS);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("accepts a well-formed manifest", () => {
    const result = validateExtensionManifest({
      id: "colony",
      name: "Colony",
      version: "1.2.3",
      description: "정착지 건설 킷",
      genre: "colony",
      entityKinds: ["building"],
      componentKeys: ["colony.building"],
      capabilities: ["build"],
    });
    expect(result.ok).toBe(true);
    expect(result.manifest?.id).toBe("colony");
  });

  it("rejects malformed ids, versions and component keys", () => {
    const result = validateExtensionManifest({
      id: "Bad Id",
      name: "",
      version: "one",
      description: "",
      genre: "",
      entityKinds: [],
      componentKeys: ["notnamespaced"],
      capabilities: [],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(5);
    expect(result.errors.join(" ")).toContain("id must match");
    expect(result.errors.join(" ")).toContain("version must look like");
    expect(result.errors.join(" ")).toContain("namespaced component key");
  });
});
