import type { GameCommand } from "@aigm/engine";
import {
  createVnRuntime,
  deleteVnSaveSlot,
  listVnSaveSlots,
  loadVnSaveSlot,
  saveVnSlot,
  selectVnView,
  snapshotVnSaveFromWorld,
} from "@aigm/kit-vn";
import { VnAudio, VnStage } from "@aigm/runtime-web";
import { ProjectSchema } from "@aigm/schema";
import "./styles.css";

interface ExportBundle {
  project: unknown;
  assets: Record<string, string>;
}

function readBundle(value: unknown): ExportBundle {
  if (typeof value === "object" && value !== null && "project" in value) {
    const record = value as { project: unknown; assets?: unknown };
    const assets: Record<string, string> = {};
    if (record.assets && typeof record.assets === "object") {
      for (const [key, url] of Object.entries(record.assets as Record<string, unknown>)) {
        if (typeof url === "string") assets[key] = url;
      }
    }
    return { project: record.project, assets };
  }
  return { project: value, assets: {} };
}

async function main(): Promise<void> {
  const payload = document.getElementById("aigm-project")?.textContent;
  if (!payload) throw new Error("내장된 프로젝트 JSON이 없습니다.");

  const bundle = readBundle(JSON.parse(payload));
  const project = ProjectSchema.parse(bundle.project);
  const title = document.getElementById("game-title");
  if (title) title.textContent = project.meta.name;

  const { kernel } = createVnRuntime(project, { seed: 7 });
  const flowId = project.flows[0]?.id;

  const host = document.getElementById("stage");
  if (!host) throw new Error("#stage 엘리먼트가 없습니다.");

  let stage: VnStage | null = null;
  const imageAssets: Record<string, string> = {};
  const voiceAssets: Record<string, string> = {};
  const musicAssets: Record<string, string> = {};
  const sfxAssets: Record<string, string> = {};
  for (const asset of project.assets) {
    const url = bundle.assets[asset.id];
    if (!url) continue;
    if (asset.kind === "image") imageAssets[asset.id] = url;
    else if (asset.kind === "voice") voiceAssets[asset.id] = url;
    else if (asset.kind === "music") musicAssets[asset.id] = url;
    else if (asset.kind === "sfx") sfxAssets[asset.id] = url;
  }

  const audio = new VnAudio(project.settings.audio);
  const backlogPanel = document.getElementById("backlog-panel");
  const backlogList = document.getElementById("backlog-list");
  const autoButton = document.getElementById("auto-toggle");
  const backlogButton = document.getElementById("backlog-toggle");
  let auto = false;
  let autoTimer: number | undefined;

  const renderBacklog = (view: ReturnType<typeof selectVnView>) => {
    if (!backlogList) return;
    backlogList.replaceChildren(
      ...view.backlog.slice(-30).map((entry) => {
        const row = document.createElement("div");
        row.className = "player-backlog-entry";
        const speaker = document.createElement("strong");
        speaker.textContent = entry.speakerName;
        const text = document.createElement("span");
        text.textContent = entry.text;
        row.append(speaker, text);
        return row;
      }),
    );
  };

  const syncAuto = () => {
    window.clearTimeout(autoTimer);
    if (!auto) return;
    const view = selectVnView(kernel.state);
    if (view.status !== "line") return;
    const hasVoice = Boolean(view.voiceAssetId && voiceAssets[view.voiceAssetId]);
    autoTimer = window.setTimeout(
      () => {
        dispatch({ type: "vn.advance" });
      },
      hasVoice ? 10_000 : 1800,
    );
  };

  const render = () => {
    const view = selectVnView(kernel.state);
    stage?.render(view);
    renderBacklog(view);
    audio.playVoice(
      view.voiceAssetId,
      view.voiceAssetId ? voiceAssets[view.voiceAssetId] : undefined,
    );
    audio.playBgm(
      view.background?.musicAssetId ?? null,
      view.background?.musicAssetId ? musicAssets[view.background.musicAssetId] : undefined,
    );
    audio.playSfx(
      view.sfxAssetId,
      view.sfxAssetId ? sfxAssets[view.sfxAssetId] : undefined,
      `${view.nodeId ?? ""}:${view.history.length}`,
    );
  };

  const dispatch = (command: GameCommand) => {
    kernel.enqueue(command);
    kernel.step();
    render();
    syncAuto();
  };

  audio.setVoiceEndedHandler(() => {
    if (auto) dispatch({ type: "vn.advance" });
  });

  autoButton?.addEventListener("click", () => {
    auto = !auto;
    if (autoButton) autoButton.textContent = `자동 ${auto ? "ON" : "OFF"}`;
    syncAuto();
  });
  backlogButton?.addEventListener("click", () => {
    if (!backlogPanel) return;
    backlogPanel.hidden = !backlogPanel.hidden;
  });

  const saveSlotSelect = document.getElementById("save-slot") as HTMLSelectElement | null;
  const saveButton = document.getElementById("save-toggle");
  const loadButton = document.getElementById("load-toggle");
  const deleteButton = document.getElementById("delete-save");

  const refreshSlots = (selectedId?: string) => {
    if (!saveSlotSelect) return;
    const slots = listVnSaveSlots(project.meta.id);
    saveSlotSelect.replaceChildren(
      ...slots.map((slot) => {
        const option = document.createElement("option");
        option.value = slot.id;
        option.textContent = `${slot.name} · ${new Date(slot.savedAt).toLocaleString("ko-KR")}`;
        return option;
      }),
    );
    if (selectedId) saveSlotSelect.value = selectedId;
    else if (slots[0]) saveSlotSelect.value = slots[0].id;
  };
  refreshSlots();

  const saveGame = () => {
    try {
      const name = window.prompt("세이브 이름", `세이브 ${new Date().toLocaleString("ko-KR")}`);
      if (name === null) return;
      const save = snapshotVnSaveFromWorld(kernel.state);
      const slot = saveVnSlot(project.meta.id, name, save);
      refreshSlots(slot.id);
      if (saveButton) {
        saveButton.textContent = "저장됨";
        window.setTimeout(() => {
          saveButton.textContent = "저장";
        }, 1200);
      }
    } catch {
      if (saveButton) saveButton.textContent = "저장 실패";
    }
  };

  const loadGame = () => {
    const id = saveSlotSelect?.value;
    if (!id) return;
    const save = loadVnSaveSlot(project.meta.id, id);
    if (!save) return;
    dispatch({ type: "vn.load", payload: save });
  };

  const deleteGame = () => {
    const id = saveSlotSelect?.value;
    if (!id) return;
    if (!window.confirm("선택한 세이브를 삭제할까요?")) return;
    deleteVnSaveSlot(project.meta.id, id);
    refreshSlots();
  };

  saveButton?.addEventListener("click", saveGame);
  loadButton?.addEventListener("click", loadGame);
  deleteButton?.addEventListener("click", deleteGame);

  stage = await VnStage.create(host, {
    onAdvance: () => dispatch({ type: "vn.advance" }),
    onChoice: (targetId) => dispatch({ type: "vn.choose", payload: { targetId } }),
  });
  stage.setTextSpeed(project.settings.kits.vn.textSpeed);
  await stage.setImages(imageAssets);

  if (flowId) {
    kernel.enqueue({ type: "vn.start", payload: { flowId } });
    kernel.step();
  }
  render();

  window.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() === "a") {
      autoButton?.click();
      return;
    }
    if (event.key.toLowerCase() === "b") {
      backlogButton?.click();
      return;
    }
    if (event.key.toLowerCase() === "s") {
      saveGame();
      return;
    }
    if (event.key.toLowerCase() === "l") {
      loadGame();
      return;
    }
    const view = selectVnView(kernel.state);
    if (view.status === "line" && (event.code === "Space" || event.key === "Enter")) {
      event.preventDefault();
      dispatch({ type: "vn.advance" });
      return;
    }
    if (view.status === "choice") {
      const index = Number.parseInt(event.key, 10);
      const choice = Number.isNaN(index) ? undefined : view.choices[index - 1];
      if (choice) {
        dispatch({ type: "vn.choose", payload: { targetId: choice.targetId } });
      }
    }
  });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const app = document.getElementById("app");
  if (app) {
    app.innerHTML = `<pre class="player-error">플레이어를 시작할 수 없습니다.\n${message}</pre>`;
  }
});
