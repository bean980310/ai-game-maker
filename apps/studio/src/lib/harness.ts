import {
  Kernel,
  verifyReplay,
  type Reducer,
  type System,
} from "@aigm/engine";
import {
  ProjectStore,
  createDemoProject,
  createMemoryProjectFs,
  type ProjectFiles,
} from "@aigm/project";
import type { Project } from "@aigm/schema";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { tauriProjectFs } from "./projectFs";

const DEMO_ROOT = "memory://demo-vn";
const SEED = 42;
const TICKS = 6;

function buildReducers(): Record<string, Reducer> {
  return {
    "demo.enter": (_payload, ctx) => {
      const scene = Object.values(ctx.world.entities).find((entity) => entity.kind === "scene");
      ctx.world.resources["scene"] = scene?.id ?? null;
      ctx.emit("demo.scene.entered", { scene: scene?.id ?? null });
    },
    "demo.advance": (payload, ctx) => {
      const by = (payload as { by: number }).by;
      const advance = ((ctx.world.resources["advance"] as number | undefined) ?? 0) + by;
      const roll = ctx.rng.int(1, 100);
      ctx.world.resources["advance"] = advance;
      ctx.world.resources["roll"] = roll;
      ctx.emit("demo.advanced", { advance, roll });
    },
  };
}

function buildSystems(): System[] {
  return [
    (_events, ctx) => {
      if (ctx.tick === 1) {
        ctx.enqueue({ type: "demo.enter" });
      }
      if (ctx.tick % 2 === 0) {
        ctx.enqueue({ type: "demo.advance", payload: { by: 1 } });
      }
      if (ctx.tick === 3) {
        ctx.emit("demo.checkpoint", { advance: ctx.world.resources["advance"] ?? 0 });
      }
    },
  ];
}

function numberResource(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

export interface HarnessEntity {
  id: string;
  name: string;
  kind: string;
}

export interface HarnessFlow {
  id: string;
  name: string;
  nodes: number;
  edges: number;
}

export interface HarnessReport {
  mode: "tauri" | "memory";
  root: string | null;
  project: {
    id: string;
    name: string;
    genre: string;
    entities: HarnessEntity[];
    flows: HarnessFlow[];
  };
  storage: {
    files: number;
    bytes: number;
  };
  kernel: {
    seed: number;
    tick: number;
    hash: string;
    replayHash: string;
    match: boolean;
    external: number;
    system: number;
    events: number;
    resources: {
      advance: number | null;
      roll: number | null;
      scene: string | null;
    };
  };
  log: string[];
}

/**
 * S1 end-to-end harness:
 *   demo project -> directory files -> validated project -> deterministic kernel
 *   -> replay with the recorded command log -> hash comparison.
 *
 * In Tauri it writes through the Rust file layer; in a plain browser it falls
 * back to an in-memory filesystem so the kernel half is still verifiable.
 */
export async function runHarness(): Promise<HarnessReport> {
  const log: string[] = [];
  const project = createDemoProject();
  const mode: "tauri" | "memory" = isTauri() ? "tauri" : "memory";
  let root: string | null = null;
  let files: ProjectFiles;
  let loaded: Project;

  if (mode === "tauri") {
    // Keep the harness away from the editor's project directory.
    const baseRoot = await invoke<string>("project_default_root");
    root = `${baseRoot}-harness`;
    const store = new ProjectStore(tauriProjectFs);
    files = await store.save(root, project);
    log.push(`저장: ${Object.keys(files).length}개 파일 → ${root}`);
    loaded = await store.load(root);
    log.push(
      `로드: ${loaded.meta.id} · 엔티티 ${loaded.entities.length} · 플로우 ${loaded.flows.length}`,
    );
  } else {
    const store = new ProjectStore(createMemoryProjectFs());
    files = await store.save(DEMO_ROOT, project);
    loaded = await store.load(DEMO_ROOT);
    log.push(`메모리 저장/로드: ${Object.keys(files).length}개 파일 (Tauri 아님)`);
  }

  const reducers = buildReducers();
  const systems = buildSystems();
  const kernel = Kernel.create({
    seed: SEED,
    entities: loaded.entities,
    reducers,
    systems,
  });
  const initial = kernel.snapshot();
  kernel.enqueue({ type: "demo.advance", payload: { by: 5 } });
  kernel.run(TICKS);

  const hash = kernel.hash();
  const verification = verifyReplay(
    { snapshot: initial, commands: kernel.commandLog, endTick: kernel.tick },
    hash,
    { reducers, systems },
  );

  log.push(`커널: seed=${SEED}, tick=${kernel.tick}, 해시=${hash.slice(0, 12)}…`);
  log.push(`리플레이: ${verification.ok ? "일치" : "불일치"} (${verification.actual.slice(0, 12)}…)`);

  const bytes = Object.values(files).reduce(
    (total, contents) => total + new TextEncoder().encode(contents).length,
    0,
  );
  const external = kernel.commandLog.filter((record) => record.source === "external").length;
  const system = kernel.commandLog.length - external;

  return {
    mode,
    root,
    project: {
      id: loaded.meta.id,
      name: loaded.meta.name,
      genre: loaded.settings.genre,
      entities: loaded.entities.map((entity) => ({
        id: entity.id,
        name: entity.name,
        kind: entity.kind,
      })),
      flows: loaded.flows.map((flow) => ({
        id: flow.id,
        name: flow.name,
        nodes: flow.nodes.length,
        edges: flow.edges.length,
      })),
    },
    storage: { files: Object.keys(files).length, bytes },
    kernel: {
      seed: SEED,
      tick: kernel.tick,
      hash,
      replayHash: verification.actual,
      match: verification.ok,
      external,
      system,
      events: kernel.eventLog.length,
      resources: {
        advance: numberResource(kernel.state.resources["advance"]),
        roll: numberResource(kernel.state.resources["roll"]),
        scene:
          typeof kernel.state.resources["scene"] === "string"
            ? kernel.state.resources["scene"]
            : null,
      },
    },
    log,
  };
}
