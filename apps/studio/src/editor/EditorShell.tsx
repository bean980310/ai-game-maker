import { SCHEMA_VERSION, type Project, type ScriptResponse } from "@aigm/schema";
import { applyScriptPatch, nextScriptFlowId } from "@aigm/project";
import { useEffect, useState } from "react";
import { VnPreview } from "../components/VnPreview";
import { buildExportHtml, exportProject, openExport } from "../lib/export";
import { AiStoryPanel } from "./AiStoryPanel";
import { DevSmoke } from "./DevSmoke";
import { Inspector } from "./Inspector";
import { ProjectTree } from "./ProjectTree";
import { StoryPanel } from "./StoryPanel";
import { SystemPanel } from "./SystemPanel";
import { KitsPanel } from "./KitsPanel";
import { BackupDialog } from "./BackupDialog";
import { DuplicateDialog } from "./DuplicateDialog";
import { ProjectMenu } from "./ProjectMenu";
import { ProjectSearch } from "./ProjectSearch";
import { UpdateButton } from "./UpdateButton";
import { WelcomeScreen } from "./WelcomeScreen";
import { useProjectEditor, type EditorView, type Selection } from "./useProjectEditor";

const VIEW_LABELS: Record<EditorView, string> = {
  story: "스토리",
  preview: "프리뷰",
  ai: "AI 스토리",
  kits: "킷 데모",
  system: "시스템",
};

type ExportState =
  | { status: "working" }
  | { status: "done"; path: string | null; downloaded: boolean }
  | { status: "error"; message: string };

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("ko-KR", { hour12: false });
}

function PreviewPanel({
  project,
  root,
  token,
  onRefresh,
  onUpdate,
}: {
  project: Project;
  root: string;
  token: number;
  onRefresh: () => void;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}) {
  return (
    <div className="preview-panel">
      <div className="panel-toolbar">
        <div>
          <strong>프리뷰</strong>
          <span>편집 내용은 “프리뷰 반영”을 눌러야 커널에 적용됩니다.</span>
        </div>
        <button type="button" className="toolbar-button primary" onClick={onRefresh}>
          프리뷰 반영
        </button>
      </div>
      <VnPreview project={project} projectRoot={root} runToken={token} onUpdate={onUpdate} />
    </div>
  );
}

export function EditorShell() {
  const editor = useProjectEditor();
  const { state } = editor;
  const [previewToken, setPreviewToken] = useState(0);
  const [exportState, setExportState] = useState<ExportState | null>(null);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const { save, undo, redo } = editor;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        void save();
      } else if (key === "k") {
        event.preventDefault();
        setSearchOpen((open) => !open);
      } else if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [save, undo, redo]);

  if (state.status === "booting") {
    return (
      <div className="editor-loading">
        <div className="brand-mark">AG</div>
        <p>프로젝트 로딩 중…</p>
      </div>
    );
  }

  if (state.status === "welcome") {
    return (
      <WelcomeScreen
        recent={state.recent}
        onCreate={editor.createProject}
        onOpen={editor.openProject}
        onImport={editor.importProject}
        onOpenRecent={editor.openRecent}
        onForget={editor.forgetRecent}
      />
    );
  }

  if (state.status === "error" || !state.project) {
    return (
      <div className="editor-loading">
        <div className="brand-mark">AG</div>
        <h1>프로젝트를 열 수 없습니다</h1>
        <pre className="editor-error">{state.error ?? "unknown error"}</pre>
        <button
          type="button"
          className="toolbar-button"
          onClick={() => window.location.reload()}
        >
          다시 시도
        </button>
      </div>
    );
  }

  const project = state.project;

  const handleSelect = (selection: Selection) => {
    editor.select(selection);
    editor.setView("story");
  };

  const handleApplyScript = (response: ScriptResponse) => {
    const flowId = nextScriptFlowId(project, response.patch.flow.idHint);
    editor.update((draft) => {
      applyScriptPatch(draft, response.patch, flowId);
    });
    editor.select({ kind: "flow", id: flowId });
    editor.setView("story");
  };

  const handleExport = async () => {
    setExportState({ status: "working" });
    try {
      const html = await buildExportHtml(project, state.root);
      const result = await exportProject(html, project.meta.name);
      setExportState({
        status: "done",
        path: result.path,
        downloaded: result.downloaded,
      });
    } catch (error) {
      setExportState({
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <div className="editor">
      <DevSmoke root={state.root} update={editor.update} save={editor.save} />
      <header className="editor-topbar">
        <div className="editor-brand">
          <div className="brand-mark small">AG</div>
          <div className="editor-brand-text">
            <strong>AI Game Maker</strong>
            <span>Studio</span>
          </div>
        </div>

        <ProjectMenu
          name={project.meta.name}
          dirty={state.dirty}
          saving={editor.saving}
          onNew={editor.closeProject}
          onOpen={editor.openProject}
          onImport={editor.importProject}
          onDuplicate={() => setDuplicateOpen(true)}
          onBackups={() => setBackupsOpen(true)}
          onSaveAs={editor.saveAs}
          onExport={async () => {
            await editor.exportArchive();
          }}
          onClose={editor.closeProject}
        />

        <nav className="mode-tabs" aria-label="편집 모드">
          {(Object.keys(VIEW_LABELS) as EditorView[]).map((view) => (
            <button
              key={view}
              type="button"
              className={`mode-tab${state.view === view ? " active" : ""}`}
              onClick={() => editor.setView(view)}
            >
              {VIEW_LABELS[view]}
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
          <button
            type="button"
            className="toolbar-button"
            title="프로젝트 검색 (⌘K)"
            onClick={() => setSearchOpen(true)}
          >
            검색
          </button>
          <UpdateButton />
          <button
            type="button"
            className="toolbar-button"
            onClick={() => void handleExport()}
            disabled={exportState?.status === "working"}
          >
            {exportState?.status === "working" ? "내보내는 중…" : "내보내기"}
          </button>
          <button
            type="button"
            className="icon-button"
            title="실행 취소 (⌘Z)"
            onClick={editor.undo}
            disabled={state.undo.length === 0}
          >
            ↶
          </button>
          <button
            type="button"
            className="icon-button"
            title="다시 실행 (⇧⌘Z)"
            onClick={editor.redo}
            disabled={state.redo.length === 0}
          >
            ↷
          </button>
          <button
            type="button"
            className="save-button"
            onClick={() => void editor.save()}
            disabled={editor.saving || !state.dirty}
          >
            {editor.saving ? "저장 중…" : "저장"}
          </button>
        </div>
      </header>

      <div className={`editor-body${state.view === "story" ? " with-inspector" : ""}`}>
        <ProjectTree
          project={project}
          selection={state.selection}
          onSelect={handleSelect}
          onAddEntity={editor.addEntity}
          onAddFlow={editor.addFlow}
          onAddAsset={editor.addAsset}
        />

        <main className="editor-main">
          {state.view === "story" && (
            <StoryPanel
              project={project}
              selection={state.selection}
              onSelect={editor.select}
              onUpdate={editor.update}
              onAddFlow={editor.addFlow}
              onAddLine={editor.addLine}
              onDeleteNode={editor.deleteNode}
            />
          )}

          {state.view === "preview" && (
            <PreviewPanel
              project={project}
              root={state.root}
              token={previewToken}
              onRefresh={() => setPreviewToken((token) => token + 1)}
              onUpdate={editor.update}
            />
          )}

          {state.view === "ai" && (
            <AiStoryPanel project={project} onApply={handleApplyScript} />
          )}

          {state.view === "kits" && (
            <KitsPanel project={project} root={state.root} onUpdate={editor.update} />
          )}

          {state.view === "system" && (
            <SystemPanel projectRoot={state.root} assetCount={project.assets.length} />
          )}
        </main>

        {state.view === "story" && (
          <Inspector
            project={project}
            selection={state.selection}
            projectRoot={state.root}
            onUpdate={editor.update}
            onSelect={editor.select}
            onAddLine={editor.addLine}
            onDeleteEntity={editor.deleteEntity}
            onDeleteAsset={editor.deleteAsset}
            onDeleteNode={editor.deleteNode}
          />
        )}
      </div>

      <footer className="statusbar">
        <span className={`status-led${state.dirty ? " dirty" : ""}`} aria-hidden="true" />
        <span className="status-path" title={state.root}>
          {state.root}
        </span>
        <span>{state.mode}</span>
        <span>schema v{SCHEMA_VERSION}</span>
        <span>
          {project.entities.length} entities · {project.flows.length} flows ·{" "}
          {project.assets.length} assets
        </span>
        <span className="statusbar-spacer" />
        {editor.saveError && <span className="statusbar-error">{editor.saveError}</span>}
        <span>
          {editor.saving
            ? "자동 저장 중…"
            : state.dirty
              ? "자동 저장 대기"
              : state.savedAt
                ? `저장됨 ${formatTime(state.savedAt)}`
                : "자동 저장 대기"}
        </span>
      </footer>

      {exportState && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => {
            if (exportState.status !== "working") setExportState(null);
          }}
        >
          <div
            className="export-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="웹 익스포트"
            onClick={(event) => event.stopPropagation()}
          >
            <h3>웹 익스포트</h3>
            {exportState.status === "working" && (
              <p className="card-note">플레이어 번들을 생성하는 중…</p>
            )}
            {exportState.status === "error" && (
              <p className="generation-error">{exportState.message}</p>
            )}
            {exportState.status === "done" && (
              <>
                <p className="card-note">
                  {exportState.downloaded
                    ? "HTML 다운로드를 시작했습니다."
                    : "단일 HTML 파일로 저장했습니다. 프로젝트가 파일 안에 포함되어 오프라인에서도 실행됩니다."}
                </p>
                {exportState.path && (
                  <div className="export-path">
                    <code>{exportState.path}</code>
                    <button
                      type="button"
                      className="toolbar-button"
                      onClick={() => {
                        if (exportState.status !== "done" || !exportState.path) return;
                        const path = exportState.path;
                        void openExport(path).catch((error: unknown) => {
                          setExportState({
                            status: "error",
                            message: error instanceof Error ? error.message : String(error),
                          });
                        });
                      }}
                    >
                      Finder에서 열기
                    </button>
                  </div>
                )}
              </>
            )}
            <div className="export-actions">
              <button
                type="button"
                className="toolbar-button"
                onClick={() => setExportState(null)}
                disabled={exportState.status === "working"}
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      <BackupDialog
        open={backupsOpen}
        onClose={() => setBackupsOpen(false)}
        onList={editor.listBackups}
        onRestore={editor.restoreBackup}
      />

      <ProjectSearch
        open={searchOpen}
        project={project}
        onSelect={handleSelect}
        onClose={() => setSearchOpen(false)}
      />

      <DuplicateDialog
        open={duplicateOpen}
        defaultName={`${project.meta.name} 복사본`}
        onClose={() => setDuplicateOpen(false)}
        onDuplicate={editor.duplicateProject}
      />
    </div>
  );
}
