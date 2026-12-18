import type { GameCommand } from "@aigm/engine";
import { fetchAssetPreview } from "../lib/jobs";
import {
  createVnRuntime,
  deleteVnSaveSlot,
  deleteVnSaveBackup,
  filterVnSaveBackups,
  importVnSaveBackups,
  listVnSaveBackups,
  listVnSaveSlots,
  loadVnSaveSlot,
  mergeVnSaveSlots,
  newVnSlotId,
  pruneVnSaveBackups,
  renameVnSaveBackup,
  restoreVnSaveBackup,
  saveVnSlot,
  vnSaveBackupStatsFromBackups,
  selectVnView,
  snapshotVnSaveFromWorld,
  type VnSaveBackup,
  type VnSaveConflictResolution,
  type VnSaveSlot,
  type VnView,
} from "@aigm/kit-vn";
import { confirmAction } from "../lib/dialogs";
import {
  exportVnBackups,
  exportVnSave,
  importVnBackups,
  importVnSave,
} from "../lib/saveSharing";
import { cloudListSaves, cloudPutSave } from "../lib/vnCloud";
import type { Project } from "@aigm/schema";
import { VnAudio, VnStage } from "@aigm/runtime-web";
import { isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";

const STATUS_LABEL: Record<VnView["status"], string> = {
  idle: "idle",
  line: "line",
  choice: "choice",
  ended: "ended",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function dateBoundary(value: string, endOfDay: boolean): number | null {
  if (!value) return null;
  const time = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}`).getTime();
  return Number.isFinite(time) ? time : null;
}

export interface VnPreviewProps {
  project: Project;
  projectRoot: string;
  /** Increment to rebuild the kernel from the current project and restart. */
  runToken: number;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}

export function VnPreview({ project, projectRoot, runToken, onUpdate }: VnPreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<VnStage | null>(null);
  const kernelRef = useRef<ReturnType<typeof createVnRuntime>["kernel"] | null>(null);
  const viewRef = useRef<VnView | null>(null);
  const projectRef = useRef(project);
  const pendingImagesRef = useRef<Record<string, string>>({});
  const audioMapRef = useRef<Record<string, string>>({});
  const musicMapRef = useRef<Record<string, string>>({});
  const sfxMapRef = useRef<Record<string, string>>({});
  const [audio] = useState(() => new VnAudio(project.settings.audio));

  const [view, setView] = useState<VnView | null>(null);
  const [tick, setTick] = useState(0);
  const [stageError, setStageError] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [showSlots, setShowSlots] = useState(false);
  const [slotName, setSlotName] = useState("");
  const [slots, setSlots] = useState<VnSaveSlot[]>(() => listVnSaveSlots(project.meta.id));
  const [backups, setBackups] = useState<VnSaveBackup[]>(() =>
    listVnSaveBackups(project.meta.id),
  );
  const [showBackups, setShowBackups] = useState(false);
  const [renamingBackupId, setRenamingBackupId] = useState<string | null>(null);
  const [renameBackupText, setRenameBackupText] = useState("");
  const [backupQuery, setBackupQuery] = useState("");
  const [backupPeriod, setBackupPeriod] = useState<"all" | "7" | "30" | "90">("all");
  const [backupFromDate, setBackupFromDate] = useState("");
  const [backupToDate, setBackupToDate] = useState("");
  const [conflictResolution, setConflictResolution] = useState<VnSaveConflictResolution>(() => {
    try {
      const value = localStorage.getItem("aigm.vn.save-conflict.v1");
      return value === "overwrite" || value === "skip" ? value : "rename";
    } catch {
      return "rename";
    }
  });
  const autoRef = useRef(auto);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const playAudioFor = useCallback(
    (next: VnView | null) => {
      if (!next) return;
      audio.playVoice(
        next.voiceAssetId,
        next.voiceAssetId ? audioMapRef.current[next.voiceAssetId] : undefined,
      );
      audio.playBgm(
        next.background?.musicAssetId ?? null,
        next.background?.musicAssetId
          ? musicMapRef.current[next.background.musicAssetId]
          : undefined,
      );
      audio.playSfx(
        next.sfxAssetId,
        next.sfxAssetId ? sfxMapRef.current[next.sfxAssetId] : undefined,
        `${next.nodeId ?? ""}:${next.history.length}`,
      );
    },
    [audio],
  );

  const publish = useCallback(() => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    const next = selectVnView(kernel.state);
    viewRef.current = next;
    setView(next);
    setTick(kernel.tick);
    stageRef.current?.render(next);
    playAudioFor(next);
  }, [playAudioFor]);

  const dispatch = useCallback(
    (command: GameCommand) => {
      const kernel = kernelRef.current;
      if (!kernel) return;
      kernel.enqueue(command);
      kernel.step();
      publish();
    },
    [publish],
  );

  const dispatchRef = useRef(dispatch);
  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch]);

  useEffect(() => {
    autoRef.current = auto;
  }, [auto]);

  useEffect(() => {
    audio.setVoiceEndedHandler(() => {
      if (autoRef.current) dispatchRef.current({ type: "vn.advance" });
    });
    return () => audio.setVoiceEndedHandler(undefined);
  }, [audio]);

  const applyImages = useCallback(async (images: Record<string, string>) => {
    pendingImagesRef.current = images;
    const stage = stageRef.current;
    if (stage) await stage.setImages(images);
  }, []);

  const assetSignature = project.assets
    .map((asset) => `${asset.id}:${asset.kind}:${asset.logicalPath}`)
    .join("|");

  useEffect(() => {
    if (!isTauri() || !projectRoot) {
      pendingImagesRef.current = {};
      audioMapRef.current = {};
      musicMapRef.current = {};
      sfxMapRef.current = {};
      return;
    }
    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(
        project.assets.map(async (asset) => {
          if (
            asset.kind !== "image" &&
            asset.kind !== "voice" &&
            asset.kind !== "music" &&
            asset.kind !== "sfx"
          ) {
            return null;
          }
          const url = await fetchAssetPreview(projectRoot, asset.logicalPath).catch(() => null);
          return url ? ([asset.id, asset.kind, url] as const) : null;
        }),
      );
      if (cancelled) return;
      const images: Record<string, string> = {};
      const voice: Record<string, string> = {};
      const music: Record<string, string> = {};
      const sfx: Record<string, string> = {};
      for (const entry of entries) {
        if (!entry) continue;
        const [id, kind, url] = entry;
        if (kind === "image") images[id] = url;
        else if (kind === "voice") voice[id] = url;
        else if (kind === "music") music[id] = url;
        else sfx[id] = url;
      }
      audioMapRef.current = voice;
      musicMapRef.current = music;
      sfxMapRef.current = sfx;
      await applyImages(images);
      playAudioFor(viewRef.current);
    })();
    return () => {
      cancelled = true;
    };
    // assetSignature captures the referenced asset files.
  }, [assetSignature, projectRoot, applyImages, playAudioFor]);

  useEffect(() => {
    audio.setVolumes(project.settings.audio);
  }, [audio, project.settings.audio]);

  useEffect(() => {
    stageRef.current?.setTextSpeed(project.settings.kits.vn.textSpeed);
  }, [project.settings.kits.vn.textSpeed]);

  // Stage is created once; kernel rebuilds do not recreate the renderer.
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;

    VnStage.create(host, {
      onAdvance: () => dispatchRef.current({ type: "vn.advance" }),
      onChoice: (targetId) => dispatchRef.current({ type: "vn.choose", payload: { targetId } }),
    })
      .then(async (stage) => {
        if (cancelled) {
          stage.destroy();
          return;
        }
        stageRef.current = stage;
        stage.setTextSpeed(projectRef.current.settings.kits.vn.textSpeed);
        await stage.setImages(pendingImagesRef.current);
        if (viewRef.current) stage.render(viewRef.current);
      })
      .catch((error: unknown) => {
        if (!cancelled) setStageError(errorMessage(error));
      });

    return () => {
      cancelled = true;
      audio.dispose();
      stageRef.current?.destroy();
      stageRef.current = null;
    };
  }, [audio]);

  useEffect(() => {
    if (!auto || view?.status !== "line") return;
    const hasVoice = Boolean(view.voiceAssetId && audioMapRef.current[view.voiceAssetId]);
    const timer = setTimeout(
      () => {
        dispatch({ type: "vn.advance" });
      },
      hasVoice ? 10_000 : 1800,
    );
    return () => clearTimeout(timer);
  }, [auto, view, dispatch]);

  // Rebuild the kernel whenever the editor asks for a preview refresh.
  useEffect(() => {
    void runToken;
    audio.stop();
    const source = projectRef.current;
    const { kernel } = createVnRuntime(source, { seed: 7 });
    kernelRef.current = kernel;
    const flowId = source.flows[0]?.id;
    if (flowId) {
      kernel.enqueue({ type: "vn.start", payload: { flowId } });
      kernel.step();
    }
    publish();

    return () => {
      kernelRef.current = null;
    };
  }, [runToken, publish, audio]);

  const refreshSlots = () => {
    setSlots(listVnSaveSlots(project.meta.id));
    setBackups(listVnSaveBackups(project.meta.id));
  };

  const saveSlot = () => {
    const kernel = kernelRef.current;
    if (!kernel) return;
    try {
      const save = snapshotVnSaveFromWorld(kernel.state);
      const slot = saveVnSlot(project.meta.id, slotName, save);
      setSlotName("");
      refreshSlots();
      setSaveMessage(`저장됨 · ${slot.name}`);
    } catch (error) {
      setSaveMessage(errorMessage(error));
    }
  };

  const loadSlot = (slot: VnSaveSlot) => {
    const save = loadVnSaveSlot(project.meta.id, slot.id);
    if (!save) {
      setSaveMessage("세이브 데이터를 읽을 수 없습니다.");
      return;
    }
    dispatch({ type: "vn.load", payload: save });
    setSaveMessage(`불러옴 · ${slot.name}`);
  };

  const deleteSlot = async (slot: VnSaveSlot) => {
    if (!(await confirmAction(`"${slot.name}" 세이브를 삭제할까요?`))) return;
    deleteVnSaveSlot(project.meta.id, slot.id);
    refreshSlots();
    setSaveMessage("세이브를 삭제했습니다.");
  };

  const restoreBackup = (backup: VnSaveBackup) => {
    const restored = restoreVnSaveBackup(project.meta.id, backup.id);
    refreshSlots();
    setSaveMessage(restored ? `복원됨 · ${restored.name}` : "백업을 찾을 수 없습니다.");
  };

  const removeBackup = (backup: VnSaveBackup) => {
    deleteVnSaveBackup(project.meta.id, backup.id);
    refreshSlots();
    setSaveMessage("백업을 삭제했습니다.");
  };

  const startRenameBackup = (backup: VnSaveBackup) => {
    setRenamingBackupId(backup.id);
    setRenameBackupText(backup.name);
  };

  const cancelRenameBackup = () => {
    setRenamingBackupId(null);
    setRenameBackupText("");
  };

  const commitRenameBackup = (backup: VnSaveBackup) => {
    const updated = renameVnSaveBackup(project.meta.id, backup.id, renameBackupText);
    if (!updated) {
      setSaveMessage("백업 이름을 입력하세요.");
      return;
    }
    refreshSlots();
    cancelRenameBackup();
    setSaveMessage(`이름 변경됨 · ${updated.name}`);
  };

  const exportBackups = async () => {
    try {
      const path = await exportVnBackups(backups);
      if (path) setSaveMessage(`저장됨: ${path}`);
    } catch (error) {
      setSaveMessage(errorMessage(error));
    }
  };

  const importBackups = async () => {
    try {
      const imported = await importVnBackups();
      if (!imported) return;
      importVnSaveBackups(project.meta.id, imported);
      refreshSlots();
      setSaveMessage(`${imported.length}개 백업을 가져왔습니다.`);
    } catch (error) {
      setSaveMessage(errorMessage(error));
    }
  };

  const pruneBackups = () => {
    const removed = pruneVnSaveBackups(project.meta.id);
    refreshSlots();
    setSaveMessage(`백업 ${removed}개를 정리했습니다.`);
  };

  const exportSlot = async (slot: VnSaveSlot) => {
    try {
      const path = await exportVnSave(slot.name, slot.save);
      if (path) setSaveMessage(`저장됨: ${path}`);
    } catch (error) {
      setSaveMessage(errorMessage(error));
    }
  };

  const importSlot = async () => {
    try {
      const document = await importVnSave();
      if (!document) return;
      const slot: VnSaveSlot = {
        id: newVnSlotId(),
        name: document.name,
        savedAt: document.save.savedAt,
        save: document.save,
      };
      const result = mergeVnSaveSlots(project.meta.id, [slot], conflictResolution);
      refreshSlots();
      setSaveMessage(
        `가져옴: ${document.name} (추가 ${result.added} · 이름 변경 ${result.renamed} · 건너뜀 ${result.skipped})`,
      );
    } catch (error) {
      setSaveMessage(errorMessage(error));
    }
  };

  const uploadCloud = async () => {
    try {
      for (const slot of slots) {
        await cloudPutSave(project.meta.id, slot.id, slot.name, slot.savedAt, slot.save);
      }
      setSaveMessage(`${slots.length}개 슬롯을 클라우드에 업로드했습니다.`);
    } catch (error) {
      setSaveMessage(errorMessage(error));
    }
  };

  const downloadCloud = async () => {
    try {
      const remote = await cloudListSaves(project.meta.id);
      const result = mergeVnSaveSlots(project.meta.id, remote, conflictResolution);
      refreshSlots();
      setSaveMessage(
        `클라우드에서 ${remote.length}개 확인 (추가 ${result.added} · 이름 변경 ${result.renamed} · 건너뜀 ${result.skipped})`,
      );
    } catch (error) {
      setSaveMessage(errorMessage(error));
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = viewRef.current;
    if (!current) return;

    if (current.status === "line" && (event.code === "Space" || event.key === "Enter")) {
      event.preventDefault();
      dispatch({ type: "vn.advance" });
      return;
    }

    if (current.status === "choice") {
      const index = Number.parseInt(event.key, 10);
      const choice = Number.isNaN(index) ? undefined : current.choices[index - 1];
      if (choice) {
        event.preventDefault();
        dispatch({ type: "vn.choose", payload: { targetId: choice.targetId } });
      }
    }
  };

  const backlog = view?.backlog ?? [];
  const visibleBacklog = backlog.slice(-12);
  const hiddenBacklog = backlog.length - visibleBacklog.length;
  const filteredBackups = filterVnSaveBackups(backups, {
    query: backupQuery,
    maxAgeDays: backupPeriod === "all" ? null : Number(backupPeriod),
    from: dateBoundary(backupFromDate, false),
    to: dateBoundary(backupToDate, true),
  });
  const backupStats = vnSaveBackupStatsFromBackups(filteredBackups);
  const backupFilterActive =
    backupQuery.trim().length > 0 ||
    backupPeriod !== "all" ||
    backupFromDate.length > 0 ||
    backupToDate.length > 0;
  const backupDateError =
    backupFromDate && backupToDate && backupFromDate > backupToDate
      ? "시작일이 종료일보다 늦습니다."
      : null;

  return (
    <div className="vn-preview">
      <div className="vn-stage-column">
        <div
          className="vn-stage-wrap"
          ref={hostRef}
          tabIndex={0}
          role="application"
          aria-label="비주얼 노벨 프리뷰"
          onKeyDown={handleKeyDown}
          onPointerDown={() => hostRef.current?.focus()}
        >
          {stageError && <p className="vn-stage-error">{stageError}</p>}
        </div>
        <p className="vn-hint">
          스테이지 클릭 후 Space / Enter: 다음 · 1–9: 선택지 · 스테이지 클릭도 가능
        </p>
      </div>

      <aside className="vn-side">
        <div className="vn-status-row">
          <span className={`vn-status vn-status-${view?.status ?? "idle"}`}>
            {STATUS_LABEL[view?.status ?? "idle"]}
          </span>
          <span className="vn-tick">tick {tick}</span>
        </div>

        <div className="vn-meta">
          <div>
            <span>flow</span>
            <code>{view?.flowId ?? "—"}</code>
          </div>
          <div>
            <span>node</span>
            <code>{view?.nodeId ?? "—"}</code>
          </div>
          <div>
            <span>speaker</span>
            <code>{view?.speaker?.name ?? "—"}</code>
          </div>
        </div>

        {view?.status === "choice" && (
          <div className="vn-choice-list">
            {view.choices.map((choice, index) => (
              <button
                key={choice.edgeId}
                type="button"
                className="vn-choice-button"
                onClick={() =>
                  dispatch({ type: "vn.choose", payload: { targetId: choice.targetId } })
                }
              >
                <span>{index + 1}</span>
                {choice.label}
              </button>
            ))}
          </div>
        )}

        <div className="vn-controls">
          <button
            type="button"
            className="vn-button vn-button-primary"
            onClick={() => dispatch({ type: "vn.advance" })}
            disabled={view?.status !== "line"}
          >
            다음 ▸
          </button>
          <button
            type="button"
            className={`vn-button${auto ? " active" : ""}`}
            aria-pressed={auto}
            onClick={() => setAuto((value) => !value)}
          >
            자동 {auto ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className="vn-button"
            onClick={() => dispatch({ type: "vn.restart" })}
          >
            다시 시작
          </button>
          <button
            type="button"
            className={`vn-button${showSlots ? " active" : ""}`}
            aria-pressed={showSlots}
            onClick={() => setShowSlots((open) => !open)}
          >
            세이브 슬롯 ({slots.length})
          </button>
        </div>
        {showSlots && (
          <div className="vn-save-slots">
            <div className="campaign-add">
              <input
                className="text-input"
                placeholder="세이브 이름"
                value={slotName}
                onChange={(event) => setSlotName(event.target.value)}
              />
              <button type="button" className="toolbar-button" onClick={saveSlot}>
                저장
              </button>
              <select
                className="select-input"
                aria-label="세이브 충돌 처리"
                value={conflictResolution}
                onChange={(event) => {
                  const value = event.target.value as VnSaveConflictResolution;
                  setConflictResolution(value);
                  try {
                    localStorage.setItem("aigm.vn.save-conflict.v1", value);
                  } catch {
                    // Ignore quota/private mode.
                  }
                }}
              >
                <option value="rename">이름 변경</option>
                <option value="overwrite">덮어쓰기</option>
                <option value="skip">건너뛰기</option>
              </select>
              <button type="button" className="ghost-button" onClick={() => void importSlot()}>
                가져오기
              </button>
              <button type="button" className="ghost-button" onClick={() => void uploadCloud()}>
                클라우드 업로드
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => void downloadCloud()}
              >
                클라우드 가져오기
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setShowBackups((open) => !open)}
              >
                백업 ({backups.length})
              </button>
            </div>
            {slots.length === 0 ? (
              <p className="card-note">저장된 슬롯이 없습니다.</p>
            ) : (
              <ul className="manifest-list">
                {slots.map((slot) => (
                  <li key={slot.id}>
                    <strong>{slot.name}</strong>
                    <span>
                      {new Date(slot.savedAt).toLocaleString("ko-KR", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · {slot.save.state.nodeId ?? "—"}
                    </span>
                    <div className="manifest-actions">
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => loadSlot(slot)}
                      >
                        불러오기
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => void exportSlot(slot)}
                      >
                        내보내기
                      </button>
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() => void deleteSlot(slot)}
                      >
                        삭제
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {showBackups && (
              <div className="vn-save-backups">
                <div className="campaign-add">
                  <h4>백업 ({backups.length})</h4>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => void exportBackups()}
                  >
                    내보내기
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => void importBackups()}
                  >
                    가져오기
                  </button>
                  <button type="button" className="ghost-button" onClick={pruneBackups}>
                    정리
                  </button>
                </div>
                <div className="campaign-add">
                  <input
                    className="text-input"
                    aria-label="백업 검색"
                    placeholder="백업 이름 검색"
                    value={backupQuery}
                    onChange={(event) => setBackupQuery(event.target.value)}
                  />
                  <select
                    className="select-input"
                    aria-label="백업 기간"
                    value={backupPeriod}
                    onChange={(event) =>
                      setBackupPeriod(event.target.value as "all" | "7" | "30" | "90")
                    }
                  >
                    <option value="all">전체 기간</option>
                    <option value="7">최근 7일</option>
                    <option value="30">최근 30일</option>
                    <option value="90">최근 90일</option>
                  </select>
                  <input
                    className="text-input"
                    type="date"
                    aria-label="백업 시작일"
                    value={backupFromDate}
                    onChange={(event) => setBackupFromDate(event.target.value)}
                  />
                  <input
                    className="text-input"
                    type="date"
                    aria-label="백업 종료일"
                    value={backupToDate}
                    onChange={(event) => setBackupToDate(event.target.value)}
                  />
                  {backupFilterActive && (
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        setBackupQuery("");
                        setBackupPeriod("all");
                        setBackupFromDate("");
                        setBackupToDate("");
                      }}
                    >
                      필터 초기화
                    </button>
                  )}
                </div>
                {backupDateError && (
                  <p className="generation-error" role="alert">
                    {backupDateError}
                  </p>
                )}
                {backups.length > 0 && (
                  <p className="card-note">
                    {backupStats.count}
                    {backupFilterActive ? `/${backups.length}` : ""}개 ·{" "}
                    {(backupStats.bytes / 1024).toFixed(1)} KB
                    {backupStats.newest !== null &&
                      ` · 최근 ${new Date(backupStats.newest).toLocaleString("ko-KR", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`}
                    {backupStats.oldest !== null &&
                      ` · 오래된 ${new Date(backupStats.oldest).toLocaleString("ko-KR", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`}
                  </p>
                )}
                {backups.length === 0 ? (
                  <p className="card-note">자동 백업이 없습니다.</p>
                ) : filteredBackups.length === 0 ? (
                  <p className="card-note">조건에 맞는 백업이 없습니다.</p>
                ) : (
                  <ul className="manifest-list">
                    {filteredBackups.map((backup) => (
                      <li key={backup.id}>
                        {renamingBackupId === backup.id ? (
                          <div className="campaign-add">
                            <input
                              className="text-input"
                              aria-label="백업 이름"
                              value={renameBackupText}
                              onChange={(event) => setRenameBackupText(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") commitRenameBackup(backup);
                                if (event.key === "Escape") cancelRenameBackup();
                              }}
                            />
                            <button
                              type="button"
                              className="ghost-button"
                              onClick={() => commitRenameBackup(backup)}
                            >
                              저장
                            </button>
                            <button
                              type="button"
                              className="ghost-button"
                              onClick={cancelRenameBackup}
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <>
                            <strong>{backup.name}</strong>
                            <span>
                              {new Date(backup.createdAt).toLocaleString("ko-KR", {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                            <div className="manifest-actions">
                              <button
                                type="button"
                                className="ghost-button"
                                onClick={() => restoreBackup(backup)}
                              >
                                복원
                              </button>
                              <button
                                type="button"
                                className="ghost-button"
                                onClick={() => startRenameBackup(backup)}
                              >
                                이름 변경
                              </button>
                              <button
                                type="button"
                                className="ghost-button"
                                onClick={() => removeBackup(backup)}
                              >
                                삭제
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
        {saveMessage && <p className="vn-save-message">{saveMessage}</p>}

        <div className="vn-volume">
          <h4>audio</h4>
          {(["master", "bgm", "voice", "sfx", "duck"] as const).map((key) => (
            <label key={key}>
              <span>{key}</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={project.settings.audio[key]}
                onChange={(event) =>
                  onUpdate((draft) => {
                    draft.settings.audio[key] = Number(event.target.value);
                  }, `audio:${key}`)
                }
              />
              <code>{Math.round(project.settings.audio[key] * 100)}</code>
            </label>
          ))}
        </div>

        <div className="vn-volume">
          <h4>text</h4>
          <label>
            <span>speed</span>
            <input
              type="range"
              min={0}
              max={120}
              step={5}
              value={project.settings.kits.vn.textSpeed}
              onChange={(event) =>
                onUpdate((draft) => {
                  draft.settings.kits.vn.textSpeed = Number(event.target.value);
                }, "vn:textSpeed")
              }
            />
            <code>{project.settings.kits.vn.textSpeed}</code>
          </label>
        </div>

        <div className="vn-history">
          <h4>
            backlog <span className="count">{backlog.length}</span>
          </h4>
          <div className="vn-backlog-list">
            {hiddenBacklog > 0 && <code className="vn-history-more">+{hiddenBacklog}</code>}
            {visibleBacklog.map((entry, index) => (
              <div
                key={`${entry.nodeId}-${backlog.length - visibleBacklog.length + index}`}
                className="vn-backlog-entry"
              >
                <strong>{entry.speakerName}</strong>
                <span>{entry.text}</span>
              </div>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
