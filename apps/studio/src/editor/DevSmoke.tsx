import type { Project } from "@aigm/schema";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";
import { projectFromFiles } from "@aigm/project";
import { buildExportHtml } from "../lib/export";
import {
  enqueueJob,
  getJob,
  isAssetResult,
  isScriptResult,
  type JobRecord,
} from "../lib/jobs";

async function waitForJob(job: JobRecord): Promise<JobRecord> {
  let current = job;
  for (
    let index = 0;
    index < 80 && (current.status === "queued" || current.status === "running");
    index += 1
  ) {
    await new Promise((resolve) => {
      setTimeout(resolve, 250);
    });
    current = await getJob(current.id);
  }
  return current;
}

/**
 * Dev-only end-to-end smoke test. Enable with `VITE_AIGM_SMOKE=1` when running
 * the desktop app: it exercises the real Rust job queue + Python provider and
 * writes `asset-smoke-*.{png,wav}` into the project.
 */
export function DevSmoke({
  root,
  project,
  update,
  save,
}: {
  root: string;
  project: Project;
  update: (mutate: (draft: Project) => void, key?: string) => void;
  save: () => Promise<void>;
}) {
  const started = useRef(false);

  useEffect(() => {
    if (!import.meta.env.VITE_AIGM_SMOKE || !root || started.current) return;
    if (!isTauri()) return;
    started.current = true;

    void (async () => {
      const image = await waitForJob(
        await enqueueJob("image", {
          root,
          assetId: "asset-smoke-image",
          prompt: "smoke image",
          width: 320,
          height: 180,
          seed: 7,
        }),
      );
      const voice = await waitForJob(
        await enqueueJob("voice", {
          root,
          assetId: "asset-smoke-voice",
          text: "안녕하세요 스모크 테스트입니다",
          voice: "smoke",
          speed: 1,
        }),
      );
      const script = await waitForJob(
        await enqueueJob("script", {
          prompt: "별빛 우주선의 첫 조우",
          locale: "ko",
          existing: { entities: [], flows: [] },
        }),
      );
      const imageAsset = isAssetResult(image.result) ? image.result : null;
      const voiceAsset = isAssetResult(voice.result) ? voice.result : null;
      if (imageAsset || voiceAsset) {
        update((draft) => {
          if (imageAsset) {
            draft.assets = draft.assets.filter((asset) => asset.id !== imageAsset.assetId);
            draft.assets.push({
              id: imageAsset.assetId,
              kind: imageAsset.kind,
              logicalPath: imageAsset.logicalPath,
              hash: imageAsset.hash,
              bytes: imageAsset.bytes,
              tags: ["smoke"],
              provenance: {
                provider: imageAsset.provider,
                model: imageAsset.model,
                prompt: imageAsset.prompt,
                seed: imageAsset.seed ?? undefined,
              },
            });
            const scene = draft.entities.find((entity) => entity.id === "scene-rooftop");
            if (scene) {
              const current = scene.components["vn.background"];
              scene.components["vn.background"] = {
                ...(typeof current === "object" && current !== null ? current : {}),
                imageAssetId: imageAsset.assetId,
              };
            }
            const lina = draft.entities.find((entity) => entity.id === "char-lina");
            if (lina) {
              const current = lina.components["vn.sprite"];
              lina.components["vn.sprite"] = {
                ...(typeof current === "object" && current !== null ? current : {}),
                imageAssetId: imageAsset.assetId,
              };
            }
          }
          if (voiceAsset) {
            draft.assets = draft.assets.filter((asset) => asset.id !== voiceAsset.assetId);
            draft.assets.push({
              id: voiceAsset.assetId,
              kind: voiceAsset.kind,
              logicalPath: voiceAsset.logicalPath,
              hash: voiceAsset.hash,
              bytes: voiceAsset.bytes,
              tags: ["smoke", "voice"],
              provenance: {
                provider: voiceAsset.provider,
                model: voiceAsset.model,
                prompt: voiceAsset.prompt,
                seed: voiceAsset.seed ?? undefined,
              },
            });
            const flow = draft.flows.find((candidate) => candidate.id === "flow-intro");
            for (const nodeId of ["n-1", "n-2"]) {
              const line = flow?.nodes.find((candidate) => candidate.id === nodeId);
              if (line) line.data.voiceAssetId = voiceAsset.assetId;
            }
          }
        });
        // Let React commit the editor state before saving with the real hook.
        await new Promise((resolve) => {
          setTimeout(resolve, 800);
        });
        await save();
      }

      const files = await invoke<Record<string, string>>("project_read", { root });
      const saved = projectFromFiles(files);
      const html = await buildExportHtml(saved, root);
      const exportPath = await invoke<string>("export_project", {
        html,
        name: saved.meta.name,
      });
      console.log(
        "AIGM_SMOKE_OK",
        JSON.stringify({
          image: image.status,
          imagePath: isAssetResult(image.result) ? image.result.logicalPath : null,
          voice: voice.status,
          voicePath: isAssetResult(voice.result) ? voice.result.logicalPath : null,
          script: script.status,
          scriptSummary: isScriptResult(script.result)
            ? script.result.patch.summary
            : null,
          exportPath,
        }),
      );
    })().catch((error: unknown) => {
      console.error("AIGM_SMOKE_FAILED", error);
    });
  }, [root]);

  return null;
}
