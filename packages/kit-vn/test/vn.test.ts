import { ProjectSchema, type Project } from "@aigm/schema";
import { verifyReplay } from "@aigm/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createVnRuntime,
  createVnSaveBackup,
  createVnSaveBackupDocument,
  createVnSaveDocument,
  deleteVnSaveBackup,
  deleteVnSaveSlot,
  filterVnSaveBackups,
  getVnResource,
  lintVnProject,
  importVnSaveBackups,
  listVnSaveBackups,
  listVnSaveSlots,
  loadVnSaveSlot,
  mergeVnSaveSlots,
  normalizeVnSave,
  parseVnSaveBackupDocument,
  parseVnSaveDocument,
  pruneVnSaveBackups,
  renameVnSaveBackup,
  restoreVnSaveBackup,
  saveVnSlot,
  selectVnView,
  snapshotVnSaveFromWorld,
  vnSaveBackupStats,
  vnSaveBackupStatsFromBackups,
  vnSaveKey,
  type VnView,
} from "../src";
import { createDemoProject } from "@aigm/project";

function start(project: Project, flowId?: string) {
  const runtime = createVnRuntime(project, { seed: 9 });
  runtime.kernel.enqueue({ type: "vn.start", payload: { flowId } });
  runtime.kernel.step();
  return runtime;
}

function dispatch(
  runtime: ReturnType<typeof createVnRuntime>,
  type: string,
  payload?: unknown,
): VnView {
  runtime.kernel.enqueue({ type, payload });
  runtime.kernel.step();
  return selectVnView(runtime.kernel.state);
}

describe("kit-vn runtime", () => {
  it("starts at the entry line with a resolved speaker and background", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"), "flow-intro");
    const view = selectVnView(runtime.kernel.state);

    expect(view.status).toBe("line");
    expect(view.flowId).toBe("flow-intro");
    expect(view.nodeId).toBe("n-1");
    expect(view.speaker).toEqual({ id: "char-lina", name: "리나" });
    expect(view.text).toContain("별빛");
    expect(view.background?.color).toBe("#0f1720");
    expect(view.sprites.map((sprite) => sprite.entityId)).toEqual(["char-lina", "char-noah"]);
    expect(view.sprites[0]?.speaking).toBe(true);
  });

  it("advances through lines into a choice", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    dispatch(runtime, "vn.advance");
    const view = dispatch(runtime, "vn.advance");

    expect(view.status).toBe("choice");
    expect(view.nodeId).toBe("n-3");
    expect(view.prompt).toBe("편지를 어떻게 할까?");
    expect(view.choices.map((choice) => choice.label)).toEqual(["뜯어본다", "보낸다"]);
  });

  it("branches on a choice and ends", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    dispatch(runtime, "vn.advance");
    dispatch(runtime, "vn.advance");

    const branched = dispatch(runtime, "vn.choose", { targetId: "n-5" });
    expect(branched.status).toBe("line");
    expect(branched.nodeId).toBe("n-5");
    expect(branched.speaker).toEqual({ id: "char-noah", name: "노아" });

    const ended = dispatch(runtime, "vn.advance");
    expect(ended.status).toBe("ended");
    expect(ended.nodeId).toBe("n-6");
    expect(ended.history.at(-1)).toBe("n-6");
  });

  it("rejects a choice target that is not available", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    dispatch(runtime, "vn.advance");
    dispatch(runtime, "vn.advance");
    const before = selectVnView(runtime.kernel.state);

    const after = dispatch(runtime, "vn.choose", { targetId: "n-1" });
    expect(after).toEqual(before);
    expect(
      runtime.kernel.eventLog.some((record) => record.event.type === "vn.invalidChoice"),
    ).toBe(true);
  });

  it("restarts the current flow", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    dispatch(runtime, "vn.advance");
    dispatch(runtime, "vn.advance");
    const view = dispatch(runtime, "vn.restart");

    expect(view.status).toBe("line");
    expect(view.nodeId).toBe("n-1");
    expect(view.history).toEqual(["n-1"]);
    expect(view.backlog.at(-1)?.speakerName).toBe("리나");
    expect(view.backlog.at(-1)?.text).toContain("별빛");
  });

  it("replays a choice path deterministically", () => {
    const project = createDemoProject("2026-01-01T00:00:00.000Z");
    const runtime = createVnRuntime(project, { seed: 4 });
    const initial = runtime.kernel.snapshot();

    runtime.kernel.enqueue({ type: "vn.start", payload: { flowId: "flow-intro" } });
    runtime.kernel.step();
    dispatch(runtime, "vn.advance");
    dispatch(runtime, "vn.advance");
    dispatch(runtime, "vn.choose", { targetId: "n-4" });
    dispatch(runtime, "vn.advance");

    const verification = verifyReplay(
      {
        snapshot: initial,
        commands: runtime.kernel.commandLog,
        endTick: runtime.kernel.tick,
      },
      runtime.kernel.hash(),
      { reducers: runtime.reducers },
    );
    expect(verification.ok).toBe(true);
    expect(runtime.kernel.state.resources["kit.vn"]).toBeDefined();
  });

  it("applies transient bg/set nodes before a line", () => {
    const project = createDemoProject("2026-01-01T00:00:00.000Z");
    const flow = {
      id: "flow-transient",
      name: "transient",
      entryNodeId: "t-bg",
      nodes: [
        { id: "t-bg", type: "bg", data: { background: "scene-rooftop" } },
        { id: "t-set", type: "set", data: { key: "mood", value: "calm" } },
        {
          id: "t-line",
          type: "line",
          data: { speaker: "char-lina", text: "고요한 밤." },
        },
        { id: "t-end", type: "end", data: {} },
      ],
      edges: [
        { id: "t-e1", from: "t-bg", to: "t-set" },
        { id: "t-e2", from: "t-set", to: "t-line" },
        { id: "t-e3", from: "t-line", to: "t-end" },
      ],
    };
    const withFlow = ProjectSchema.parse({
      ...project,
      flows: [...project.flows, flow],
    });

    const runtime = start(withFlow, "flow-transient");
    const view = selectVnView(runtime.kernel.state);
    expect(view.status).toBe("line");
    expect(view.text).toBe("고요한 밤.");
    expect(view.nodeId).toBe("t-line");

    const state = getVnResource(runtime.kernel.state).state;
    expect(state.vars["mood"]).toBe("calm");
    expect(state.backgroundId).toBe("scene-rooftop");
  });

  it("exposes image asset ids for backgrounds and sprites", () => {
    const project = createDemoProject("2026-01-01T00:00:00.000Z");
    const scene = project.entities.find((entity) => entity.id === "scene-rooftop");
    const lina = project.entities.find((entity) => entity.id === "char-lina");
    if (!scene || !lina) throw new Error("missing demo entity");
    scene.components["vn.background"] = {
      ...(scene.components["vn.background"] as object),
      imageAssetId: "asset-bg-rooftop",
    };
    lina.components["vn.sprite"] = {
      ...(lina.components["vn.sprite"] as object),
      imageAssetId: "asset-lina-neutral",
    };

    const runtime = start(project);
    const view = selectVnView(runtime.kernel.state);
    expect(view.background?.imageAssetId).toBe("asset-bg-rooftop");
    expect(view.sprites.find((sprite) => sprite.entityId === "char-lina")?.imageAssetId).toBe(
      "asset-lina-neutral",
    );
  });

  it("exposes the line voice asset id", () => {
    const project = createDemoProject("2026-01-01T00:00:00.000Z");
    const flow = project.flows.find((candidate) => candidate.id === "flow-intro");
    const node = flow?.nodes.find((candidate) => candidate.id === "n-1");
    if (!node) throw new Error("missing demo node");
    node.data.voiceAssetId = "asset-voice-1";

    const runtime = start(project);
    const view = selectVnView(runtime.kernel.state);
    expect(view.voiceAssetId).toBe("asset-voice-1");
  });

  it("exposes the line sfx asset id", () => {
    const project = createDemoProject("2026-01-01T00:00:00.000Z");
    const flow = project.flows.find((candidate) => candidate.id === "flow-intro");
    const node = flow?.nodes.find((candidate) => candidate.id === "n-1");
    if (!node) throw new Error("missing demo node");
    node.data.sfxAssetId = "asset-sfx-1";

    const runtime = start(project);
    expect(selectVnView(runtime.kernel.state).sfxAssetId).toBe("asset-sfx-1");
  });

  it("saves and loads a VN state", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    dispatch(runtime, "vn.advance");
    dispatch(runtime, "vn.advance");
    const saved = snapshotVnSaveFromWorld(runtime.kernel.state);
    expect(saved.state.status).toBe("choice");
    expect(normalizeVnSave(JSON.parse(JSON.stringify(saved)))).not.toBeNull();

    dispatch(runtime, "vn.choose", { targetId: "n-5" });
    const loaded = dispatch(runtime, "vn.load", JSON.parse(JSON.stringify(saved)));
    expect(loaded.status).toBe("choice");
    expect(loaded.nodeId).toBe("n-3");
    expect(loaded.choices.map((choice) => choice.label)).toEqual(["뜯어본다", "보낸다"]);
    expect(loaded.backlog).toHaveLength(saved.state.backlog.length);
  });

  it("rejects malformed saves", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const loaded = dispatch(runtime, "vn.load", { version: 99 });
    expect(loaded.status).toBe("ended");
    expect(loaded.error).toMatch(/invalid VN save/);
  });

  it("ends with an error when the flow is missing", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"), "does-not-exist");
    const view = selectVnView(runtime.kernel.state);
    expect(view.status).toBe("ended");
    expect(view.error).toMatch(/flow "does-not-exist" not found/);
  });
});

describe("VN save slots", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubStorage(): Map<string, string> {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
      key: (index: number) => [...store.keys()][index] ?? null,
      get length() {
        return store.size;
      },
    });
    return store;
  }

  it("saves, lists, loads and deletes slots", () => {
    stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const slot = saveVnSlot("p1", "첫 세이브", save);
    expect(listVnSaveSlots("p1")).toHaveLength(1);
    expect(loadVnSaveSlot("p1", slot.id)?.state.nodeId).toBe(save.state.nodeId);
    deleteVnSaveSlot("p1", slot.id);
    expect(listVnSaveSlots("p1")).toHaveLength(0);
  });

  it("round-trips a shared save document", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const document = createVnSaveDocument("공유 세이브", save);
    expect(parseVnSaveDocument(JSON.parse(JSON.stringify(document)))).toEqual(document);
    expect(parseVnSaveDocument({ format: "other", version: 1 })).toBeNull();
  });

  it("merges slots with rename/overwrite/skip policies", () => {
    stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const first = saveVnSlot("p1", "같은 이름", save);
    const incoming = { ...first, id: "remote-1", name: "같은 이름" };

    expect(mergeVnSaveSlots("p1", [incoming], "skip")).toMatchObject({ skipped: 1 });
    expect(listVnSaveSlots("p1")).toHaveLength(1);

    expect(mergeVnSaveSlots("p1", [incoming], "rename")).toMatchObject({ renamed: 1 });
    expect(listVnSaveSlots("p1").map((slot) => slot.name)).toContain("같은 이름 (2)");

    expect(mergeVnSaveSlots("p1", [incoming], "overwrite")).toMatchObject({ added: 1 });
    expect(listVnSaveSlots("p1").some((slot) => slot.id === "remote-1")).toBe(true);
  });

  it("backs up slots before delete/overwrite and restores them", () => {
    stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const slot = saveVnSlot("p1", "백업 대상", save);

    deleteVnSaveSlot("p1", slot.id);
    const backups = listVnSaveBackups("p1");
    expect(backups).toHaveLength(1);
    expect(backups[0]?.name).toBe("백업 대상");

    const restored = restoreVnSaveBackup("p1", backups[0]!.id);
    expect(restored?.name).toContain("복원");
    expect(listVnSaveSlots("p1")).toHaveLength(1);

    deleteVnSaveBackup("p1", backups[0]!.id);
    expect(listVnSaveBackups("p1")).toHaveLength(0);
  });

  it("round-trips and imports backup documents", () => {
    stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const slot = saveVnSlot("p1", "백업 원본", save);
    deleteVnSaveSlot("p1", slot.id);
    const backups = listVnSaveBackups("p1");
    const document = createVnSaveBackupDocument(backups);
    const parsed = parseVnSaveBackupDocument(JSON.parse(JSON.stringify(document)));
    expect(parsed).toHaveLength(1);
    expect(importVnSaveBackups("p1", parsed ?? [])).toBe(1);
    // Same name + savedAt is deduplicated by the retention policy.
    expect(listVnSaveBackups("p1").length).toBe(1);
  });

  it("prunes duplicate and excess backups", () => {
    stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const slot = saveVnSlot("p1", "중복", save);
    for (let index = 0; index < 25; index += 1) {
      createVnSaveBackup("p1", {
        ...slot,
        name: `중복 ${index}`,
        savedAt: save.savedAt + index,
      });
    }
    expect(listVnSaveBackups("p1").length).toBeLessThanOrEqual(20);
    const removed = pruneVnSaveBackups("p1", { max: 5, maxAgeDays: 3650 });
    expect(removed).toBeGreaterThan(0);
    expect(listVnSaveBackups("p1").length).toBe(5);
  });

  it("reports backup statistics", () => {
    stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const slot = saveVnSlot("p1", "통계", save);
    createVnSaveBackup("p1", slot);
    createVnSaveBackup("p1", { ...slot, name: "통계 2", savedAt: save.savedAt + 1 });
    const stats = vnSaveBackupStats("p1");
    expect(stats.count).toBe(2);
    expect(stats.bytes).toBeGreaterThan(0);
    expect(stats.names.map((entry) => entry.name)).toEqual(["통계", "통계 2"]);
    expect(stats.oldest).not.toBeNull();
    expect(stats.newest).not.toBeNull();
  });

  it("filters backups by name and age", () => {
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const recent = {
      id: "b1",
      name: "별빛 백업",
      savedAt: 1000,
      createdAt: 1_000_000,
      save,
    };
    const old = {
      id: "b2",
      name: "오래된 백업",
      savedAt: 1000,
      createdAt: 1_000,
      save,
    };
    const backups = [recent, old];

    expect(filterVnSaveBackups(backups).map((backup) => backup.id)).toEqual(["b1", "b2"]);
    expect(
      filterVnSaveBackups(backups, { query: "  별빛 " }).map((backup) => backup.id),
    ).toEqual(["b1"]);
    expect(
      filterVnSaveBackups(backups, {
        maxAgeDays: 7,
        now: 1_000_000 + 7 * 24 * 60 * 60 * 1000,
      }).map((backup) => backup.id),
    ).toEqual(["b1"]);
    expect(filterVnSaveBackups(backups, { from: 500_000 }).map((backup) => backup.id)).toEqual([
      "b1",
    ]);
    expect(filterVnSaveBackups(backups, { to: 500_000 }).map((backup) => backup.id)).toEqual([
      "b2",
    ]);
    expect(filterVnSaveBackups(backups, { from: 0, to: 2_000_000 })).toHaveLength(2);
    const filtered = filterVnSaveBackups(backups, { query: "별빛" });
    expect(vnSaveBackupStatsFromBackups(filtered).count).toBe(1);
    expect(vnSaveBackupStatsFromBackups(filtered).names[0]?.name).toBe("별빛 백업");
  });

  it("renames a backup and keeps its data", () => {
    stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    const slot = saveVnSlot("p1", "원본", save);
    const backup = createVnSaveBackup("p1", slot);

    const renamed = renameVnSaveBackup("p1", backup.id, "  새 이름  ");
    expect(renamed?.name).toBe("새 이름");
    expect(renamed?.save).toEqual(backup.save);
    expect(listVnSaveBackups("p1")[0]?.name).toBe("새 이름");
    expect(vnSaveBackupStats("p1").names[0]?.name).toBe("새 이름");
    expect(renameVnSaveBackup("p1", backup.id, "   ")).toBeNull();
    expect(renameVnSaveBackup("p1", "missing", "이름")).toBeNull();
  });

  it("migrates the legacy single save into a slot", () => {
    const store = stubStorage();
    const runtime = start(createDemoProject("2026-01-01T00:00:00.000Z"));
    const save = snapshotVnSaveFromWorld(runtime.kernel.state);
    store.set(vnSaveKey("p1"), JSON.stringify(save));
    const slots = listVnSaveSlots("p1");
    expect(slots).toHaveLength(1);
    expect(slots[0]?.name).toBe("이전 세이브");
  });
});

describe("VN lint", () => {
  it("reports a clean demo project", () => {
    const report = lintVnProject(createDemoProject("2026-01-01T00:00:00.000Z"));
    expect(report.errors).toEqual([]);
  });

  it("reports broken entries, speakers, edges and unreachable nodes", () => {
    const project = createDemoProject("2026-01-01T00:00:00.000Z");
    const flow = project.flows[0]!;
    flow.entryNodeId = "missing-entry";
    flow.nodes.push({
      id: "n-7",
      type: "line",
      data: { text: "", speaker: "ghost" },
    });
    flow.nodes.push({
      id: "n-8",
      type: "choice",
      data: { prompt: "분기?" },
    });
    flow.edges.push({ id: "e-7", from: "n-8", to: "missing-node" });

    const report = lintVnProject(project);
    const codes = report.issues.map((entry) => entry.code);
    expect(codes).toContain("invalid-entry");
    expect(codes).toContain("missing-speaker");
    expect(codes).toContain("empty-line");
    expect(codes).toContain("dangling-edge");
    expect(report.errors.length).toBeGreaterThan(0);
  });

  it("reports unreachable nodes when the entry is valid", () => {
    const project = createDemoProject("2026-01-01T00:00:00.000Z");
    project.flows[0]!.nodes.push({
      id: "orphan",
      type: "line",
      data: { text: "고아 노드" },
    });
    const report = lintVnProject(project);
    expect(report.issues.some((entry) => entry.code === "unreachable")).toBe(true);
  });
});
