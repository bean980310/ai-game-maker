import type { Project } from "@aigm/schema";
import {
  ProjectStore,
  addAsset,
  addEntity,
  addFlow,
  addLineNode,
  addNode as addProjectNode,
  createDemoProject,
  createProjectFromTemplate,
  deleteNode,
  duplicateProjectDocument,
} from "@aigm/project";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  chooseProjectArchive,
  deleteProjectDir,
  exportProjectArchive,
  importProjectArchive,
} from "../lib/archive";
import { appVersion } from "../lib/appInfo";
import { listProjectBackups, restoreProjectBackup, type ProjectBackup } from "../lib/backups";
import { logDiagnostic } from "../lib/diagnostics";
import { createProjectStore, type ProjectMode } from "../lib/projectFs";
import {
  chooseProjectFolder,
  copyProjectAssets,
  createProjectDir,
  listRecentProjects,
  lockProject,
  removeRecentProject,
  touchRecentProject,
  unlockProject,
  type RecentProject,
} from "../lib/projects";

export type EditorView = "story" | "preview" | "ai" | "kits" | "system";

export type Selection =
  | { kind: "entity"; id: string }
  | { kind: "flow"; id: string; nodeId?: string }
  | { kind: "asset"; id: string }
  | null;

interface EditorState {
  status: "booting" | "welcome" | "ready" | "error";
  error: string | null;
  recent: RecentProject[];
  project: Project | null;
  root: string;
  mode: ProjectMode;
  view: EditorView;
  selection: Selection;
  undo: Project[];
  redo: Project[];
  dirty: boolean;
  lastKey: string | null;
  savedAt: string | null;
}

type Action =
  | {
      type: "load";
      project: Project;
      root: string;
      mode: ProjectMode;
      recent?: RecentProject[];
    }
  | { type: "welcome"; recent: RecentProject[] }
  | { type: "recent"; recent: RecentProject[] }
  | { type: "relocate"; root: string; recent: RecentProject[] }
  | { type: "close"; recent: RecentProject[] }
  | { type: "error"; message: string }
  | { type: "view"; view: EditorView }
  | { type: "select"; selection: Selection }
  | { type: "update"; mutate: (draft: Project) => void; key?: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "saved"; at: string }
  | { type: "addEntity"; kind: string }
  | { type: "addFlow" }
  | { type: "addLine"; flowId: string }
  | { type: "addNode"; flowId: string; nodeType: string }
  | { type: "deleteNode"; flowId: string; nodeId: string }
  | { type: "addAsset" }
  | { type: "deleteEntity"; id: string }
  | { type: "deleteAsset"; id: string };

const initialState: EditorState = {
  status: "booting",
  error: null,
  recent: [],
  project: null,
  root: "",
  mode: "memory",
  view: "story",
  selection: null,
  undo: [],
  redo: [],
  dirty: false,
  lastKey: null,
  savedAt: null,
};

function stamp(draft: Project): void {
  draft.meta.updatedAt = new Date().toISOString();
}

function commit(
  state: EditorState,
  draft: Project,
  extra: Partial<EditorState> = {},
): EditorState {
  return {
    ...state,
    project: draft,
    dirty: true,
    undo: [...state.undo, state.project as Project].slice(-50),
    redo: [],
    lastKey: null,
    ...extra,
  };
}

function reducer(state: EditorState, action: Action): EditorState {
  switch (action.type) {
    case "load":
      return {
        ...state,
        status: "ready",
        error: null,
        recent: action.recent ?? state.recent,
        project: action.project,
        root: action.root,
        mode: action.mode,
        selection: action.project.flows[0]
          ? { kind: "flow", id: action.project.flows[0].id }
          : null,
        undo: [],
        redo: [],
        dirty: false,
        lastKey: null,
        savedAt: new Date().toISOString(),
      };

    case "welcome":
      return {
        ...state,
        status: "welcome",
        error: null,
        recent: action.recent,
        project: null,
        root: "",
        mode: "memory",
        view: "story",
        selection: null,
        undo: [],
        redo: [],
        dirty: false,
        lastKey: null,
        savedAt: null,
      };

    case "recent":
      return { ...state, recent: action.recent };

    case "relocate":
      return {
        ...state,
        root: action.root,
        recent: action.recent,
        dirty: false,
        lastKey: null,
        savedAt: new Date().toISOString(),
      };

    case "close":
      return {
        ...state,
        status: "welcome",
        error: null,
        recent: action.recent,
        project: null,
        root: "",
        mode: "memory",
        view: "story",
        selection: null,
        undo: [],
        redo: [],
        dirty: false,
        lastKey: null,
        savedAt: null,
      };

    case "error":
      return { ...state, status: "error", error: action.message };

    case "view":
      return { ...state, view: action.view };

    case "select":
      return { ...state, selection: action.selection };

    case "update": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      action.mutate(draft);
      stamp(draft);
      const coalesce = action.key !== undefined && action.key === state.lastKey;
      return {
        ...state,
        project: draft,
        dirty: true,
        undo: coalesce ? state.undo : [...state.undo, state.project].slice(-50),
        redo: [],
        lastKey: action.key ?? null,
      };
    }

    case "undo": {
      const previous = state.undo.at(-1);
      if (!previous || !state.project) return state;
      return {
        ...state,
        project: previous,
        undo: state.undo.slice(0, -1),
        redo: [state.project, ...state.redo].slice(0, 50),
        dirty: true,
        lastKey: null,
      };
    }

    case "redo": {
      const next = state.redo[0];
      if (!next || !state.project) return state;
      return {
        ...state,
        project: next,
        undo: [...state.undo, state.project].slice(-50),
        redo: state.redo.slice(1),
        dirty: true,
        lastKey: null,
      };
    }

    case "saved":
      return { ...state, dirty: false, lastKey: null, savedAt: action.at };

    case "addEntity": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      const id = addEntity(draft, action.kind);
      stamp(draft);
      return commit(state, draft, {
        selection: { kind: "entity", id },
        view: "story",
      });
    }

    case "addFlow": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      const id = addFlow(draft);
      stamp(draft);
      return commit(state, draft, {
        selection: { kind: "flow", id },
        view: "story",
      });
    }

    case "addNode": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      const flow = draft.flows.find((candidate) => candidate.id === action.flowId);
      if (!flow) return state;
      const nodeId = addProjectNode(flow, action.nodeType);
      stamp(draft);
      return commit(state, draft, {
        selection: { kind: "flow", id: flow.id, nodeId },
        view: "story",
      });
    }

    case "addLine": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      const flow = draft.flows.find((candidate) => candidate.id === action.flowId);
      if (!flow) return state;
      const nodeId = addLineNode(flow);
      stamp(draft);
      return commit(state, draft, {
        selection: { kind: "flow", id: flow.id, nodeId },
        view: "story",
      });
    }

    case "deleteNode": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      const flow = draft.flows.find((candidate) => candidate.id === action.flowId);
      if (!flow || !deleteNode(flow, action.nodeId)) return state;
      stamp(draft);
      const selection =
        state.selection?.kind === "flow" && state.selection.nodeId === action.nodeId
          ? { kind: "flow" as const, id: flow.id }
          : state.selection;
      return commit(state, draft, { selection });
    }

    case "addAsset": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      const id = addAsset(draft);
      stamp(draft);
      return commit(state, draft, {
        selection: { kind: "asset", id },
        view: "story",
      });
    }

    case "deleteEntity": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      draft.entities = draft.entities.filter((entity) => entity.id !== action.id);
      stamp(draft);
      const selection =
        state.selection?.kind === "entity" && state.selection.id === action.id
          ? null
          : state.selection;
      return commit(state, draft, { selection });
    }

    case "deleteAsset": {
      if (!state.project) return state;
      const draft = structuredClone(state.project);
      draft.assets = draft.assets.filter((asset) => asset.id !== action.id);
      stamp(draft);
      const selection =
        state.selection?.kind === "asset" && state.selection.id === action.id
          ? null
          : state.selection;
      return commit(state, draft, { selection });
    }

    default:
      return state;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useProjectEditor() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const storeRef = useRef<ProjectStore | null>(null);
  const openedRootRef = useRef<string | null>(null);
  const stateRef = useRef(state);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const save = useCallback(async (): Promise<boolean> => {
    const current = stateRef.current;
    const store = storeRef.current;
    if (!current.project || !store || current.status !== "ready") return true;

    setSaving(true);
    setSaveError(null);
    const project = current.project;
    try {
      await store.save(current.root, project);
      if (stateRef.current.project === project) {
        dispatch({ type: "saved", at: new Date().toISOString() });
      }
      return true;
    } catch (error) {
      setSaveError(errorMessage(error));
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  const openRoot = useCallback(
    async (root: string) => {
      const current = stateRef.current;
      if (current.status === "ready" && current.dirty) {
        const saved = await save();
        if (!saved) throw new Error("현재 프로젝트를 저장하지 못했습니다.");
      }

      const acquired = await lockProject(root);
      if (!acquired) {
        throw new Error("이 프로젝트는 다른 창이나 프로세스에서 열려 있습니다.");
      }

      const store = createProjectStore("tauri");
      try {
        const project = await store.load(root);
        const migrated = project.meta.appVersion === "legacy";
        project.meta.appVersion = await appVersion();
        if (migrated) {
          try {
            await store.save(root, project);
          } catch (error) {
            logDiagnostic(
              "warn",
              "schema migration could not be persisted",
              error instanceof Error ? error.message : String(error),
            );
          }
        }
        const previous = openedRootRef.current;
        if (previous && previous !== root) {
          await unlockProject(previous).catch(() => {});
        }
        openedRootRef.current = root;
        storeRef.current = store;
        const recent = await touchRecentProject(root, project.meta.name).catch(
          () => stateRef.current.recent,
        );
        dispatch({ type: "load", project, root, mode: "tauri", recent });
        setSaveError(null);
      } catch (error) {
        await unlockProject(root).catch(() => {});
        throw error;
      }
    },
    [save],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (!isTauri()) {
          const forceWelcome =
            import.meta.env.DEV && new URLSearchParams(window.location.search).has("welcome");
          if (forceWelcome) {
            dispatch({ type: "welcome", recent: [] });
            return;
          }
          const store = createProjectStore("memory");
          storeRef.current = store;
          const root = "memory://demo";
          const project = createDemoProject();
          await store.save(root, project);
          if (!cancelled) {
            dispatch({ type: "load", project, root, mode: "memory" });
          }
          return;
        }

        const recent = await listRecentProjects();
        if (cancelled) return;
        if (recent[0]) {
          const store = createProjectStore("tauri");
          const exists = await store.exists(recent[0].path).catch(() => false);
          if (exists) {
            try {
              await openRoot(recent[0].path);
              return;
            } catch {
              // Keep the entry: the project may simply be locked elsewhere.
            }
          } else {
            await removeRecentProject(recent[0].path).catch(() => {});
          }
        }
        const remaining = await listRecentProjects().catch(() => []);
        if (!cancelled) {
          dispatch({ type: "welcome", recent: remaining });
        }
      } catch (error) {
        if (!cancelled) {
          dispatch({ type: "error", message: errorMessage(error) });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openRoot]);

  const createProject = useCallback(
    async (name: string, templateId = "blank-vn") => {
      if (!isTauri()) {
        throw new Error("프로젝트 생성은 데스크탑 앱에서만 가능합니다.");
      }
      const root = await createProjectDir(name);
      try {
        const store = createProjectStore("tauri");
        const project = createProjectFromTemplate(
          templateId,
          name,
          new Date().toISOString(),
          await appVersion(),
        );
        await store.save(root, project);
      } catch (error) {
        await deleteProjectDir(root).catch(() => {});
        throw error;
      }
      await openRoot(root);
    },
    [openRoot],
  );

  const openProject = useCallback(async () => {
    const root = await chooseProjectFolder();
    if (root) await openRoot(root);
  }, [openRoot]);

  const openRecent = useCallback(
    async (root: string) => {
      await openRoot(root);
    },
    [openRoot],
  );

  const forgetRecent = useCallback(async (root: string) => {
    const recent = await removeRecentProject(root);
    dispatch({ type: "recent", recent });
  }, []);

  const saveAs = useCallback(async () => {
    const current = stateRef.current;
    if (!current.project) return;
    if (!isTauri()) {
      throw new Error("다른 이름으로 저장은 데스크탑 앱에서만 가능합니다.");
    }

    const destination = await chooseProjectFolder("다른 이름으로 저장할 폴더 선택");
    if (!destination) return;
    if (destination === current.root) {
      await save();
      return;
    }
    const currentPrefix = current.root.endsWith("/") ? current.root : `${current.root}/`;
    if (destination.startsWith(currentPrefix)) {
      throw new Error("현재 프로젝트 폴더 안에는 저장할 수 없습니다.");
    }

    const store = createProjectStore("tauri");
    const existing = await store.exists(destination);
    if (existing) {
      throw new Error(
        "이미 프로젝트가 있는 폴더에는 저장할 수 없습니다. 빈 폴더를 선택하세요.",
      );
    }

    const acquired = await lockProject(destination);
    if (!acquired) {
      throw new Error("대상 폴더가 다른 창에서 열려 있습니다.");
    }

    try {
      await copyProjectAssets(current.root, destination);
      await store.save(destination, current.project);
    } catch (error) {
      await unlockProject(destination).catch(() => {});
      throw error;
    }

    const previous = openedRootRef.current;
    if (previous && previous !== destination) {
      await unlockProject(previous).catch(() => {});
    }
    openedRootRef.current = destination;
    storeRef.current = store;
    const recent = await touchRecentProject(destination, current.project.meta.name).catch(
      () => stateRef.current.recent,
    );
    dispatch({ type: "relocate", root: destination, recent });
    setSaveError(null);
  }, [save]);

  const exportArchive = useCallback(async (): Promise<string | null> => {
    const current = stateRef.current;
    if (!current.project || current.mode !== "tauri") {
      throw new Error("프로젝트 내보내기는 데스크탑 앱에서만 가능합니다.");
    }
    if (current.dirty) {
      const saved = await save();
      if (!saved) throw new Error("현재 프로젝트를 저장하지 못했습니다.");
    }
    return exportProjectArchive(current.root, current.project.meta.name);
  }, [save]);

  const importProject = useCallback(async () => {
    const source = await chooseProjectArchive();
    if (!source) return;
    const root = await importProjectArchive(source);
    try {
      await openRoot(root);
    } catch (error) {
      await deleteProjectDir(root).catch(() => {});
      throw new Error(`가져온 프로젝트를 열 수 없습니다: ${errorMessage(error)}`, {
        cause: error,
      });
    }
  }, [openRoot]);

  const listBackups = useCallback(async (): Promise<ProjectBackup[]> => {
    const current = stateRef.current;
    if (current.mode !== "tauri" || !current.root) return [];
    return listProjectBackups(current.root);
  }, []);

  const restoreBackup = useCallback(
    async (id: string) => {
      const current = stateRef.current;
      const store = storeRef.current;
      if (!current.project || current.mode !== "tauri" || !store) {
        throw new Error("백업 복원은 데스크탑 앱에서만 가능합니다.");
      }
      if (current.dirty) {
        const saved = await save();
        if (!saved) throw new Error("현재 프로젝트를 저장하지 못했습니다.");
      }
      await restoreProjectBackup(current.root, id);
      const project = await store.load(current.root);
      project.meta.appVersion = await appVersion();
      const recent = await touchRecentProject(current.root, project.meta.name).catch(
        () => stateRef.current.recent,
      );
      dispatch({
        type: "load",
        project,
        root: current.root,
        mode: "tauri",
        recent,
      });
      setSaveError(null);
    },
    [save],
  );

  const duplicateProject = useCallback(
    async (name?: string) => {
      const current = stateRef.current;
      if (!current.project || current.mode !== "tauri") {
        throw new Error("프로젝트 복제는 데스크탑 앱에서만 가능합니다.");
      }
      if (current.dirty) {
        const saved = await save();
        if (!saved) throw new Error("현재 프로젝트를 저장하지 못했습니다.");
      }
      const suggested = `${current.project.meta.name} 복사본`;
      const finalName = name?.trim() || suggested;
      const now = new Date().toISOString();
      const root = await createProjectDir(finalName);
      try {
        const clone = duplicateProjectDocument(
          current.project,
          finalName,
          now,
          await appVersion(),
        );
        await copyProjectAssets(current.root, root);
        await createProjectStore("tauri").save(root, clone);
      } catch (error) {
        await deleteProjectDir(root).catch(() => {});
        throw error;
      }
      await openRoot(root);
    },
    [save, openRoot],
  );

  const closeProject = useCallback(async () => {
    const current = stateRef.current;
    if (current.status === "ready" && current.dirty) {
      const saved = await save();
      if (!saved) return;
    }
    const root = openedRootRef.current;
    if (root) await unlockProject(root).catch(() => {});
    openedRootRef.current = null;
    storeRef.current = null;
    const recent = await listRecentProjects().catch(() => stateRef.current.recent);
    setSaveError(null);
    dispatch({ type: "close", recent });
  }, [save]);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested(async (event) => {
        const current = stateRef.current;
        if (current.status === "ready" && current.project && current.dirty) {
          event.preventDefault();
          const saved = await save();
          if (saved) {
            await getCurrentWindow().destroy();
          }
        }
      })
      .then((stop) => {
        unlisten = stop;
      });
    return () => {
      unlisten?.();
    };
  }, [save]);

  useEffect(() => {
    if (state.status !== "ready" || !state.dirty || !state.project) return;
    const timer = setTimeout(() => {
      void save();
    }, 1500);
    return () => clearTimeout(timer);
  }, [state.project, state.dirty, state.status, save]);

  useEffect(
    () => () => {
      const root = openedRootRef.current;
      if (root) void unlockProject(root);
    },
    [],
  );

  const update = useCallback((mutate: (draft: Project) => void, key?: string) => {
    dispatch({ type: "update", mutate, key });
  }, []);

  return {
    state,
    saving,
    saveError,
    update,
    save,
    createProject,
    openProject,
    openRecent,
    forgetRecent,
    saveAs,
    closeProject,
    exportArchive,
    importProject,
    duplicateProject,
    listBackups,
    restoreBackup,
    select: useCallback((selection: Selection) => dispatch({ type: "select", selection }), []),
    setView: useCallback((view: EditorView) => dispatch({ type: "view", view }), []),
    undo: useCallback(() => dispatch({ type: "undo" }), []),
    redo: useCallback(() => dispatch({ type: "redo" }), []),
    addEntity: useCallback((kind: string) => dispatch({ type: "addEntity", kind }), []),
    addFlow: useCallback(() => dispatch({ type: "addFlow" }), []),
    addLine: useCallback((flowId: string) => dispatch({ type: "addLine", flowId }), []),
    addNode: useCallback(
      (flowId: string, nodeType: string) => dispatch({ type: "addNode", flowId, nodeType }),
      [],
    ),
    deleteNode: useCallback(
      (flowId: string, nodeId: string) => dispatch({ type: "deleteNode", flowId, nodeId }),
      [],
    ),
    addAsset: useCallback(() => dispatch({ type: "addAsset" }), []),
    deleteEntity: useCallback((id: string) => dispatch({ type: "deleteEntity", id }), []),
    deleteAsset: useCallback((id: string) => dispatch({ type: "deleteAsset", id }), []),
  };
}

export type ProjectEditor = ReturnType<typeof useProjectEditor>;
