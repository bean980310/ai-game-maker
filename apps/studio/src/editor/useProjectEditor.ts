import type { Project } from "@aigm/schema";
import {
  ProjectStore,
  addAsset,
  addEntity,
  addFlow,
  addLineNode,
  createDemoProject,
  deleteNode,
} from "@aigm/project";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { openProjectContext, type ProjectMode } from "../lib/projectFs";

export type EditorView = "story" | "preview" | "ai" | "kits" | "system";

export type Selection =
  | { kind: "entity"; id: string }
  | { kind: "flow"; id: string; nodeId?: string }
  | { kind: "asset"; id: string }
  | null;

interface EditorState {
  status: "loading" | "ready" | "error";
  error: string | null;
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
  | { type: "load"; project: Project; root: string; mode: ProjectMode }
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
  | { type: "deleteNode"; flowId: string; nodeId: string }
  | { type: "addAsset" }
  | { type: "deleteEntity"; id: string }
  | { type: "deleteAsset"; id: string };

const initialState: EditorState = {
  status: "loading",
  error: null,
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
  const stateRef = useRef(state);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const context = await openProjectContext();
        if (cancelled) return;
        storeRef.current = context.store;

        const exists = await context.store.exists(context.root);
        let project: Project;
        if (exists) {
          project = await context.store.load(context.root);
        } else {
          project = createDemoProject();
          await context.store.save(context.root, project);
        }
        if (cancelled) return;
        dispatch({
          type: "load",
          project,
          root: context.root,
          mode: context.mode,
        });
      } catch (error) {
        if (!cancelled) {
          dispatch({ type: "error", message: errorMessage(error) });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const update = useCallback(
    (mutate: (draft: Project) => void, key?: string) => {
      dispatch({ type: "update", mutate, key });
    },
    [],
  );

  const save = useCallback(async () => {
    const current = stateRef.current;
    const store = storeRef.current;
    if (!current.project || !store) return;
    setSaving(true);
    setSaveError(null);
    try {
      await store.save(current.root, current.project);
      dispatch({ type: "saved", at: new Date().toISOString() });
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }, []);

  return {
    state,
    saving,
    saveError,
    update,
    save,
    select: useCallback((selection: Selection) => dispatch({ type: "select", selection }), []),
    setView: useCallback((view: EditorView) => dispatch({ type: "view", view }), []),
    undo: useCallback(() => dispatch({ type: "undo" }), []),
    redo: useCallback(() => dispatch({ type: "redo" }), []),
    addEntity: useCallback((kind: string) => dispatch({ type: "addEntity", kind }), []),
    addFlow: useCallback(() => dispatch({ type: "addFlow" }), []),
    addLine: useCallback((flowId: string) => dispatch({ type: "addLine", flowId }), []),
    deleteNode: useCallback(
      (flowId: string, nodeId: string) => dispatch({ type: "deleteNode", flowId, nodeId }),
      [],
    ),
    addAsset: useCallback(() => dispatch({ type: "addAsset" }), []),
    deleteEntity: useCallback(
      (id: string) => dispatch({ type: "deleteEntity", id }),
      [],
    ),
    deleteAsset: useCallback((id: string) => dispatch({ type: "deleteAsset", id }), []),
  };
}

export type ProjectEditor = ReturnType<typeof useProjectEditor>;
