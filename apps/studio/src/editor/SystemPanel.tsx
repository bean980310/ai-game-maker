import {
  EXTENSION_API_VERSION,
  listExtensions,
  validateExtensionRegistry,
} from "@aigm/extensions";
import { computeProjectStats } from "@aigm/project";
import { SCHEMA_VERSION, type Project } from "@aigm/schema";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_GENERATION_SETTINGS,
  generationHealth,
  getGenerationSettings,
  type GenerationSettings,
  type HealthResponse,
} from "../lib/generation";
import { runHarness, type HarnessReport } from "../lib/harness";
import {
  cancelJob,
  isAssetResult,
  isScriptResult,
  listJobs,
  type JobRecord,
} from "../lib/jobs";
import { AssetIntegrityCard } from "./AssetIntegrityCard";
import { DiagnosticsCard } from "./DiagnosticsCard";
import { ExtensionCompareDialog } from "./ExtensionCompareDialog";
import { validateExternalManifests, type ValidatedExternalManifest } from "../lib/extensions";
import { confirmAction } from "../lib/dialogs";
import {
  compareExtensionHistory,
  createExtensionSnapshot,
  deleteExtensionSnapshot,
  deleteExternalManifest,
  exportExtensionHistory,
  getExtensionHistory,
  getExtensionSnapshots,
  importExtensionManifest,
  openExtensionsDir,
  restoreExtensionHistory,
  restoreExtensionSnapshot,
  scanExternalManifests,
  type ExtensionHistoryEntry,
  type ExtensionSnapshot,
} from "../lib/extensions";
import { PreferencesCard } from "./PreferencesCard";
import { GenerationSettingsPanel } from "./GenerationSettingsPanel";

type PingResponse = {
  message: string;
  appVersion: string;
  os: string;
  arch: string;
  timestampMs: number;
};

type Result<T> =
  { state: "checking" } | { state: "ok"; data: T } | { state: "error"; error: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function checkHealth(baseUrl: string, attempts = 8): Promise<HealthResponse> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      if (isTauri()) {
        return await generationHealth();
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const response = await fetch(`${baseUrl}/health`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return (await response.json()) as HealthResponse;
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) {
        await new Promise((resolve) => {
          setTimeout(resolve, 500);
        });
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function StatusDot({ state }: { state: Result<unknown>["state"] }) {
  return <span className={`dot dot-${state}`} aria-hidden="true" />;
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-row">
      <span className="detail-label">{label}</span>
      <span className="detail-value">{value}</span>
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
  title,
}: {
  label: string;
  value: string;
  tone?: "ok" | "bad";
  title?: string;
}) {
  return (
    <div className="metric" title={title}>
      <span className="metric-label">{label}</span>
      <strong className={tone ? `metric-value metric-${tone}` : "metric-value"}>{value}</strong>
    </div>
  );
}

function HarnessView({ report }: { report: HarnessReport }) {
  return (
    <>
      <div className="metrics">
        <Metric label="mode" value={report.mode} title={report.root ?? "in-memory"} />
        <Metric label="files" value={String(report.storage.files)} />
        <Metric label="bytes" value={report.storage.bytes.toLocaleString()} />
        <Metric label="tick" value={String(report.kernel.tick)} />
        <Metric label="seed" value={String(report.kernel.seed)} />
        <Metric
          label="replay"
          value={report.kernel.match ? "match" : "mismatch"}
          tone={report.kernel.match ? "ok" : "bad"}
        />
      </div>

      <div className="lab-columns">
        <div className="lab-panel">
          <h4>
            엔티티 <span className="count">{report.project.entities.length}</span>
          </h4>
          <ul className="entity-list">
            {report.project.entities.map((entity) => (
              <li key={entity.id} className="entity-chip">
                <code>{entity.id}</code>
                <span>{entity.name}</span>
                <em>{entity.kind}</em>
              </li>
            ))}
          </ul>
        </div>

        <div className="lab-panel">
          <h4>
            플로우 <span className="count">{report.project.flows.length}</span>
          </h4>
          <ul className="flow-list">
            {report.project.flows.map((flow) => (
              <li key={flow.id}>
                <div className="flow-name">
                  <strong>{flow.name}</strong>
                  <code>{flow.id}</code>
                </div>
                <span className="flow-counts">
                  {flow.nodes} nodes · {flow.edges} edges
                </span>
              </li>
            ))}
          </ul>
          <div className="resource-block">
            <span>scene</span>
            <code>{report.kernel.resources.scene ?? "—"}</code>
            <span>advance</span>
            <code>{report.kernel.resources.advance ?? "—"}</code>
            <span>roll</span>
            <code>{report.kernel.resources.roll ?? "—"}</code>
          </div>
        </div>

        <div className="lab-panel lab-panel-wide">
          <h4>run log</h4>
          <div className="run-log">
            {report.log.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p className="hash-line">
              world <code>{report.kernel.hash}</code>
            </p>
            <p className="hash-line">
              replay <code>{report.kernel.replayHash}</code>
            </p>
            <p className="hash-line">
              commands ext {report.kernel.external} / sys {report.kernel.system} · events{" "}
              {report.kernel.events}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

function JobsPanel() {
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isTauri()) return;
    try {
      setJobs(await listJobs(20));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => clearInterval(timer);
  }, [load]);

  const cancel = async (id: string) => {
    try {
      await cancelJob(id);
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  return (
    <section className="lab">
      <div className="lab-head">
        <div>
          <span className="eyebrow">S4 jobs</span>
          <h3>생성 작업 큐</h3>
          <p>
            Rust가 소유한 SQLite 큐입니다. Python mock provider 호출, 에셋 저장, 프롬프트 캐시를
            3초마다 반영합니다.
          </p>
        </div>
        <button
          type="button"
          className="ghost-button"
          onClick={() => void load()}
          disabled={!isTauri()}
        >
          새로고침
        </button>
      </div>

      {!isTauri() && <p className="card-note">잡 큐는 데스크탑 앱에서만 동작합니다.</p>}
      {error && <p className="lab-error">{error}</p>}

      <div className="jobs-table">
        {jobs.length === 0 && isTauri() && (
          <p className="card-note">
            아직 작업이 없습니다. 엔티티 인스펙터에서 이미지를 생성해 보세요.
          </p>
        )}
        {jobs.map((job) => {
          const label = isScriptResult(job.result)
            ? job.result.patch.summary
            : isAssetResult(job.result)
              ? job.result.logicalPath
              : (job.error ?? job.id.slice(0, 8));
          return (
            <div key={job.id} className="job-row">
              <span className={`job-status job-status-${job.status}`}>{job.status}</span>
              <span className="job-kind">{job.kind}</span>
              <span className="job-progress">{Math.round(job.progress * 100)}%</span>
              <span className="job-result">{label}</span>
              {(job.status === "queued" || job.status === "running") && (
                <button
                  type="button"
                  className="icon-button"
                  title="작업 취소"
                  onClick={() => void cancel(job.id)}
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const EXTENSION_VALIDATION = validateExtensionRegistry(listExtensions());

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function SystemPanel({
  projectRoot,
  project,
}: {
  projectRoot: string;
  project: Project;
}) {
  const stats = useMemo(() => computeProjectStats(project), [project]);

  const kinds = Object.entries(stats.entitiesByKind)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 3)
    .map(([kind, count]) => `${kind} ${count}`)
    .join(" · ");
  const [ping, setPing] = useState<Result<PingResponse>>({ state: "checking" });
  const [health, setHealth] = useState<Result<HealthResponse>>({ state: "checking" });
  const [harness, setHarness] = useState<Result<HarnessReport>>({ state: "checking" });
  const [settings, setSettings] = useState<GenerationSettings | null>(null);
  const [scanState, setScanState] = useState<
    { state: "idle" } | { state: "working" } | { state: "error"; message: string }
  >({ state: "idle" });
  const [external, setExternal] = useState<ValidatedExternalManifest[] | null>(null);
  const [history, setHistory] = useState<ExtensionHistoryEntry[] | null>(null);
  const [historyFilter, setHistoryFilter] = useState<
    "all" | "import" | "replace" | "delete" | "snapshot" | "restore"
  >("all");
  const [historyMessage, setHistoryMessage] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<ExtensionSnapshot[] | null>(null);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [snapshotMessage, setSnapshotMessage] = useState<string | null>(null);
  const [compare, setCompare] = useState<{
    file: string;
    before: unknown;
    after: unknown;
  } | null>(null);
  const [selectedHistory, setSelectedHistory] = useState<Set<number>>(new Set());

  const runExtensionScan = useCallback(async () => {
    setScanState({ state: "working" });
    try {
      const scan = await scanExternalManifests();
      setExternal(validateExternalManifests(scan));
      setScanState({ state: "idle" });
    } catch (error) {
      setScanState({
        state: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!isTauri()) {
      setSettings(DEFAULT_GENERATION_SETTINGS);
      return;
    }
    void getGenerationSettings()
      .then((value) => {
        if (!cancelled) setSettings(value);
      })
      .catch(() => {
        if (!cancelled) setSettings(DEFAULT_GENERATION_SETTINGS);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runChecks = useCallback(
    async (initial = false) => {
      setPing({ state: "checking" });
      setHealth({ state: "checking" });

      if (!isTauri()) {
        setPing({
          state: "error",
          error: "브라우저 모드입니다. Rust IPC는 `pnpm dev`의 데스크탑 앱에서만 동작합니다.",
        });
      } else {
        try {
          setPing({
            state: "ok",
            data: await invoke<PingResponse>("ping", { name: "studio" }),
          });
        } catch (error) {
          setPing({ state: "error", error: errorMessage(error) });
        }
      }

      try {
        // The bundled Python sidecar can take a few seconds to extract on first
        // launch, so the initial check retries longer than a manual refresh.
        setHealth({
          state: "ok",
          data: await checkHealth(
            settings?.baseUrl ?? DEFAULT_GENERATION_SETTINGS.baseUrl,
            initial ? 40 : 8,
          ),
        });
      } catch (error) {
        setHealth({ state: "error", error: errorMessage(error) });
      }
    },
    [settings],
  );

  const runS1 = useCallback(async () => {
    setHarness({ state: "checking" });
    try {
      setHarness({ state: "ok", data: await runHarness() });
    } catch (error) {
      setHarness({ state: "error", error: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    void runChecks(true);
  }, [runChecks]);

  useEffect(() => {
    void runS1();
  }, [runS1]);

  return (
    <div className="system-panel">
      <div className="system-actions">
        <button type="button" className="ghost-button" onClick={() => void runChecks()}>
          서비스 다시 확인
        </button>
      </div>
      <section className="grid">
        <article className="card">
          <div className="card-head">
            <StatusDot state={ping.state} />
            <h3>Desktop shell</h3>
            <span className="tag">Rust / Tauri 2</span>
          </div>
          {ping.state === "ok" ? (
            <div className="details">
              <DetailRow label="command" value="ping" />
              <DetailRow label="reply" value={ping.data.message} />
              <DetailRow label="app" value={`v${ping.data.appVersion}`} />
              <DetailRow label="host" value={`${ping.data.os} ${ping.data.arch}`} />
            </div>
          ) : (
            <p className="card-note">
              {ping.state === "checking" ? "IPC 확인 중…" : ping.error}
            </p>
          )}
        </article>

        <article className="card">
          <div className="card-head">
            <StatusDot state={health.state} />
            <h3>Generation service</h3>
            <span className="tag">Python / uv</span>
          </div>
          {health.state === "ok" ? (
            <div className="details">
              <DetailRow label="service" value={health.data.service} />
              <DetailRow label="version" value={health.data.version} />
              <DetailRow label="python" value={health.data.python} />
              <DetailRow label="uptime" value={`${health.data.uptimeS.toFixed(1)}s`} />
              <DetailRow
                label="endpoint"
                value={settings?.baseUrl ?? DEFAULT_GENERATION_SETTINGS.baseUrl}
              />
            </div>
          ) : (
            <p className="card-note">
              {health.state === "checking" ? (
                "health 확인 중…"
              ) : (
                <>
                  {health.error}
                  <br />
                  앱은 시작 시 번들된 사이드카를 자동 실행합니다.
                  <br />
                  개발 모드에서는 <code>pnpm gen:dev</code>를 사용하세요.
                </>
              )}
            </p>
          )}
        </article>

        <article className="card">
          <div className="card-head">
            <StatusDot state="ok" />
            <h3>Project schema</h3>
            <span className="tag">Zod</span>
          </div>
          <div className="details">
            <DetailRow label="package" value="@aigm/schema" />
            <DetailRow label="schemaVersion" value={String(SCHEMA_VERSION)} />
            <DetailRow label="models" value="meta · entities · flows · assets" />
            <DetailRow label="migrations" value="v1 → v2 (appVersion)" />
          </div>
        </article>

        <article className="card">
          <div className="card-head">
            <span className="dot dot-ok" aria-hidden="true" />
            <h3>Project stats</h3>
            <span className="tag">read-only</span>
          </div>
          <div className="details">
            <DetailRow
              label="entities"
              value={`${stats.entities}${kinds ? ` · ${kinds}` : ""}`}
            />
            <DetailRow
              label="flows"
              value={`${stats.flows} flows · ${stats.nodes} nodes · ${stats.edges} edges`}
            />
            <DetailRow
              label="script"
              value={`${stats.lineNodes} lines · ${stats.words} words · ~${stats.estimatedMinutes} min`}
            />
            <DetailRow
              label="assets"
              value={`${stats.assets} · ${formatBytes(stats.assetBytes)}`}
            />
            <DetailRow
              label="kits"
              value={`cards ${stats.cards} · scenes ${stats.scenes} · npcs ${stats.npcs}`}
            />
          </div>
        </article>

        <article className="card">
          <div className="card-head">
            <span className="dot dot-ok" aria-hidden="true" />
            <h3>Extensions</h3>
            <span className="tag">
              API v{EXTENSION_API_VERSION} ·{" "}
              {EXTENSION_VALIDATION.ok
                ? `${listExtensions().length}/${listExtensions().length} valid`
                : "invalid"}
            </span>
          </div>
          <div className="details">
            {listExtensions().map((extension) => (
              <DetailRow
                key={extension.id}
                label={extension.id}
                value={`${extension.name} v${extension.version} · ${extension.capabilities.join(", ")}`}
              />
            ))}
          </div>
          <div className="campaign-add">
            <button
              type="button"
              className="ghost-button"
              disabled={!isTauri() || scanState.state === "working"}
              onClick={() => void runExtensionScan()}
            >
              {scanState.state === "working" ? "검사 중…" : "외부 매니페스트 검사"}
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={!isTauri()}
              onClick={() => void openExtensionsDir().catch(() => {})}
            >
              확장 폴더 열기
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={!isTauri()}
              onClick={() => {
                void getExtensionHistory()
                  .then(setHistory)
                  .catch(() => setHistory([]));
              }}
            >
              변경 이력
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={!isTauri()}
              onClick={() => {
                void getExtensionSnapshots()
                  .then(setSnapshots)
                  .catch(() => setSnapshots([]));
              }}
            >
              스냅샷
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={!isTauri() || scanState.state === "working"}
              onClick={() => {
                void importExtensionManifest()
                  .then((file) => {
                    if (file) return runExtensionScan();
                  })
                  .catch((error: unknown) => {
                    setScanState({
                      state: "error",
                      message: error instanceof Error ? error.message : String(error),
                    });
                  });
              }}
            >
              매니페스트 가져오기…
            </button>
          </div>
          {scanState.state === "error" && (
            <p className="generation-error">{scanState.message}</p>
          )}
          {external && (
            <ul className="manifest-list">
              {external.length === 0 && (
                <li className="card-note">확장 폴더에 JSON 매니페스트가 없습니다.</li>
              )}
              {external.map((item) => (
                <li key={item.file} className={item.ok ? "ok" : "bad"}>
                  <strong>{item.file}</strong>
                  <span>
                    {item.ok ? `valid · ${item.manifest?.id ?? "?"}` : item.errors.join(" · ")}
                  </span>
                  <div className="manifest-actions">
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        void importExtensionManifest(item.file)
                          .then((file) => {
                            if (file) return runExtensionScan();
                          })
                          .catch(() => {});
                      }}
                    >
                      교체
                    </button>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        void (async () => {
                          if (
                            !(await confirmAction(`"${item.file}" 매니페스트를 삭제할까요?`))
                          ) {
                            return;
                          }
                          await deleteExternalManifest(item.file);
                          await runExtensionScan();
                        })().catch((error: unknown) => {
                          setScanState({
                            state: "error",
                            message: error instanceof Error ? error.message : String(error),
                          });
                        });
                      }}
                    >
                      삭제
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {history && (
            <div className="campaign-add">
              <select
                className="select-input history-filter"
                aria-label="이력 필터"
                value={historyFilter}
                onChange={(event) =>
                  setHistoryFilter(
                    event.target.value as
                      "all" | "import" | "replace" | "delete" | "snapshot" | "restore",
                  )
                }
              >
                <option value="all">전체</option>
                <option value="import">가져오기</option>
                <option value="replace">교체</option>
                <option value="delete">삭제</option>
                <option value="snapshot">스냅샷</option>
                <option value="restore">복원</option>
              </select>
              <button
                type="button"
                className="ghost-button"
                disabled={history.length === 0}
                onClick={() => {
                  void exportExtensionHistory(history)
                    .then((path) => {
                      if (path) setHistoryMessage(`저장됨: ${path}`);
                    })
                    .catch((error: unknown) => {
                      setHistoryMessage(error instanceof Error ? error.message : String(error));
                    });
                }}
              >
                이력 내보내기
              </button>
            </div>
          )}
          {historyMessage && <p className="card-note">{historyMessage}</p>}
          {history && selectedHistory.size > 0 && (
            <div className="bulk-bar">
              <strong>{selectedHistory.size}개 선택</strong>
              <button
                type="button"
                className="ghost-button"
                onClick={() => {
                  void (async () => {
                    const ats = [...selectedHistory].sort((left, right) => right - left);
                    if (
                      !(await confirmAction(`${ats.length}개 항목을 최신순으로 복원할까요?`))
                    ) {
                      return;
                    }
                    for (const at of ats) {
                      await restoreExtensionHistory(at);
                    }
                    await runExtensionScan();
                    setHistory(await getExtensionHistory());
                    setSelectedHistory(new Set());
                    setHistoryMessage(`${ats.length}개 항목을 복원했습니다.`);
                  })().catch((error: unknown) => {
                    setHistoryMessage(error instanceof Error ? error.message : String(error));
                  });
                }}
              >
                선택 복원
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setSelectedHistory(new Set())}
              >
                선택 해제
              </button>
            </div>
          )}
          {history && (
            <ul className="manifest-list">
              {history.length === 0 && (
                <li className="card-note">아직 매니페스트 변경 이력이 없습니다.</li>
              )}
              {history
                .filter((entry) => historyFilter === "all" || entry.action === historyFilter)
                .slice(0, 10)
                .map((entry) => (
                  <li key={`${entry.at}:${entry.file}:${entry.action}`}>
                    {entry.restorable && (
                      <input
                        type="checkbox"
                        aria-label={`${entry.action} ${entry.file} 선택`}
                        checked={selectedHistory.has(entry.at)}
                        onChange={() =>
                          setSelectedHistory((current) => {
                            const next = new Set(current);
                            if (next.has(entry.at)) next.delete(entry.at);
                            else next.add(entry.at);
                            return next;
                          })
                        }
                      />
                    )}
                    <strong>{entry.action}</strong>
                    <span>
                      {entry.file} ·{" "}
                      {new Date(entry.at).toLocaleString("ko-KR", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {entry.restorable && (
                      <div className="manifest-actions">
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => {
                            void compareExtensionHistory(entry.at)
                              .then((result) =>
                                setCompare({
                                  file: entry.file,
                                  before: result.before,
                                  after: result.after,
                                }),
                              )
                              .catch((error: unknown) => {
                                setHistoryMessage(
                                  error instanceof Error ? error.message : String(error),
                                );
                              });
                          }}
                        >
                          비교
                        </button>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => {
                            void (async () => {
                              if (
                                !(await confirmAction(
                                  `"${entry.file}"의 ${entry.action} 이전 상태로 복원할까요?`,
                                ))
                              ) {
                                return;
                              }
                              const file = await restoreExtensionHistory(entry.at);
                              await runExtensionScan();
                              setHistory(await getExtensionHistory());
                              setHistoryMessage(`복원됨: ${file}`);
                            })().catch((error: unknown) => {
                              setHistoryMessage(
                                error instanceof Error ? error.message : String(error),
                              );
                            });
                          }}
                        >
                          복원
                        </button>
                      </div>
                    )}
                  </li>
                ))}
            </ul>
          )}
          {snapshots && (
            <div className="snapshot-panel">
              <div className="campaign-add">
                <input
                  className="text-input"
                  aria-label="스냅샷 이름"
                  placeholder="스냅샷 이름 (선택)"
                  value={snapshotLabel}
                  onChange={(event) => setSnapshotLabel(event.target.value)}
                />
                <button
                  type="button"
                  className="ghost-button"
                  disabled={!isTauri()}
                  onClick={() => {
                    void (async () => {
                      const record = await createExtensionSnapshot(snapshotLabel);
                      setSnapshots(await getExtensionSnapshots());
                      setSnapshotLabel("");
                      setSnapshotMessage(
                        `스냅샷 저장됨: ${record.label} (${record.files.length} files)`,
                      );
                    })().catch((error: unknown) => {
                      setSnapshotMessage(
                        error instanceof Error ? error.message : String(error),
                      );
                    });
                  }}
                >
                  스냅샷 저장
                </button>
              </div>
              {snapshotMessage && <p className="card-note">{snapshotMessage}</p>}
              {snapshots.length === 0 ? (
                <p className="card-note">저장된 스냅샷이 없습니다.</p>
              ) : (
                <ul className="manifest-list">
                  {snapshots.map((snapshot) => (
                    <li key={snapshot.at}>
                      <strong>{snapshot.label}</strong>
                      <span>
                        {snapshot.files.length} files ·{" "}
                        {new Date(snapshot.at).toLocaleString("ko-KR", {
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
                          onClick={() => {
                            void (async () => {
                              if (
                                !(await confirmAction(
                                  `"${snapshot.label}" 스냅샷으로 복원할까요?`,
                                ))
                              ) {
                                return;
                              }
                              const changed = await restoreExtensionSnapshot(snapshot.at);
                              await runExtensionScan();
                              setHistory(await getExtensionHistory());
                              setSnapshots(await getExtensionSnapshots());
                              setSnapshotMessage(`${changed}개 파일을 복원했습니다.`);
                            })().catch((error: unknown) => {
                              setSnapshotMessage(
                                error instanceof Error ? error.message : String(error),
                              );
                            });
                          }}
                        >
                          복원
                        </button>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => {
                            void (async () => {
                              if (
                                !(await confirmAction(
                                  `"${snapshot.label}" 스냅샷을 삭제할까요?`,
                                ))
                              ) {
                                return;
                              }
                              await deleteExtensionSnapshot(snapshot.at);
                              setSnapshots(await getExtensionSnapshots());
                              setSnapshotMessage("스냅샷을 삭제했습니다.");
                            })().catch((error: unknown) => {
                              setSnapshotMessage(
                                error instanceof Error ? error.message : String(error),
                              );
                            });
                          }}
                        >
                          삭제
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="card-note">
            코드 레벨 확장 API입니다. 외부 매니페스트는 읽고 검증만 하며 코드를 실행하지
            않습니다. 새 킷은 워크스페이스 패키지로 등록합니다.
          </p>
        </article>

        <AssetIntegrityCard root={projectRoot} assetCount={project.assets.length} />

        <DiagnosticsCard />

        <PreferencesCard />

        <article className="card">
          <div className="card-head">
            <StatusDot state="ok" />
            <h3>Deterministic kernel</h3>
            <span className="tag">@aigm/engine</span>
          </div>
          <div className="details">
            <DetailRow label="rng" value="mulberry32 (seeded)" />
            <DetailRow label="loop" value="commands → systems → commands" />
            <DetailRow label="replay" value="command log + snapshot" />
            <DetailRow label="tests" value="13 kernel · 43 project" />
            <DetailRow label="kit" value="vn 16 · tcg 37" />
            <DetailRow label="kits" value="trpg 11 · rpg 23" />
          </div>
        </article>
      </section>

      {isTauri() ? (
        <GenerationSettingsPanel
          settings={settings}
          onSaved={setSettings}
          onHealthRetry={() => void runChecks()}
        />
      ) : (
        <section className="settings-panel">
          <p className="card-note">AI 서비스 설정은 데스크탑 앱에서 변경할 수 있습니다.</p>
        </section>
      )}

      <section className="lab">
        <div className="lab-head">
          <div>
            <span className="eyebrow">S1 harness</span>
            <h3>프로젝트 → 파일 → 커널 리플레이</h3>
            <p>
              데모 프로젝트를 별도 디렉터리에 저장·로드한 뒤, 같은 커맨드 로그로 커널을
              재실행하고 월드 해시가 일치하는지 확인합니다. 편집 중인 프로젝트는 건드리지
              않습니다.
            </p>
          </div>
          <button
            type="button"
            className="ghost-button"
            onClick={() => void runS1()}
            disabled={harness.state === "checking"}
          >
            {harness.state === "checking" ? "실행 중…" : "다시 실행"}
          </button>
        </div>

        {harness.state === "error" && <p className="lab-error">{harness.error}</p>}
        {harness.state === "ok" && <HarnessView report={harness.data} />}
      </section>

      <JobsPanel />

      <ExtensionCompareDialog
        open={compare !== null}
        file={compare?.file ?? ""}
        before={compare?.before}
        after={compare?.after}
        onClose={() => setCompare(null)}
      />
    </div>
  );
}
