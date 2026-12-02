import type { Asset, Entity, Project } from "@aigm/schema";
import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { fetchAssetPreview, isAssetResult, type GeneratedAssetResult } from "../lib/jobs";
import { nextAssetId } from "./assetIds";
import { readComponent, stringField } from "./entityComponents";
import { useGenerationJob } from "./useGenerationJob";

interface GenerationPanelProps {
  entity: Entity;
  project: Project;
  projectRoot: string;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}

function defaultPrompt(entity: Entity, isScene: boolean, component: Record<string, unknown>): string {
  if (isScene) {
    return `${entity.name} 배경, 비주얼 노벨 아트, 밤`;
  }
  const expression = stringField(component, "expression") || "neutral";
  return `${entity.name} 캐릭터 스프라이트, ${expression}, 비주얼 노벨 아트`;
}

/**
 * S4 generation panel. The Rust job queue calls the Python mock provider,
 * writes `assets/generated/<id>.<ext>` and returns manifest metadata. The
 * editor then links the asset to the entity component.
 */
export function GenerationPanel({
  entity,
  project,
  projectRoot,
  onUpdate,
}: GenerationPanelProps) {
  const isScene = entity.kind === "scene";
  if (!isScene && entity.kind !== "character") return null;

  const componentType = isScene ? "vn.background" : "vn.sprite";
  const component = readComponent(entity, componentType);

  const [prompt, setPrompt] = useState(() =>
    typeof component["genPrompt"] === "string"
      ? component["genPrompt"]
      : defaultPrompt(entity, isScene, component),
  );
  const [width, setWidth] = useState(960);
  const [height, setHeight] = useState(540);
  const [voiceText, setVoiceText] = useState(`안녕하세요, 저는 ${entity.name}입니다.`);
  const [musicPrompt, setMusicPrompt] = useState(
    `${entity.name} BGM, 비주얼 노벨 배경 음악`,
  );
  const [preview, setPreview] = useState<string | null>(null);

  const imageJob = useGenerationJob();
  const voiceJob = useGenerationJob();
  const musicJob = useGenerationJob();
  const canGenerate = isTauri();

  useEffect(() => {
    const current = readComponent(entity, componentType);
    setPrompt(
      typeof current["genPrompt"] === "string"
        ? current["genPrompt"]
        : defaultPrompt(entity, isScene, current),
    );
    setVoiceText(`안녕하세요, 저는 ${entity.name}입니다.`);
    setMusicPrompt(`${entity.name} BGM, 비주얼 노벨 배경 음악`);

    const imageAssetId =
      typeof current["imageAssetId"] === "string" ? current["imageAssetId"] : null;
    const asset = imageAssetId
      ? project.assets.find((candidate) => candidate.id === imageAssetId)
      : undefined;

    let cancelled = false;
    if (asset && projectRoot) {
      fetchAssetPreview(projectRoot, asset.logicalPath)
        .then((url) => {
          if (!cancelled) setPreview(url);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        });
    } else {
      setPreview(null);
    }
    return () => {
      cancelled = true;
    };
  }, [entity.id, componentType, isScene, projectRoot]);

  const applyGenerated = async (
    result: GeneratedAssetResult,
    kind: "image" | "voice" | "music",
  ) => {
    onUpdate((draft) => {
      const target = draft.entities.find((candidate) => candidate.id === entity.id);
      if (!target) return;
      const current = readComponent(target, componentType);
      target.components[componentType] = {
        ...current,
        genPrompt: prompt,
        ...(kind === "image"
          ? { imageAssetId: result.assetId }
          : kind === "voice"
            ? { voiceAssetId: result.assetId }
            : { musicAssetId: result.assetId }),
      };

      const entry: Asset = {
        id: result.assetId,
        kind: result.kind,
        logicalPath: result.logicalPath,
        hash: result.hash,
        bytes: result.bytes,
        tags: ["generated"],
        provenance: {
          provider: result.provider,
          model: result.model,
          prompt: result.prompt,
          seed: result.seed ?? undefined,
          license: "placeholder",
        },
      };
      const existing = draft.assets.find((asset) => asset.id === result.assetId);
      if (existing) Object.assign(existing, entry);
      else draft.assets.push(entry);
    });

    if (kind === "image") {
      const url = await fetchAssetPreview(projectRoot, result.logicalPath).catch(
        () => null,
      );
      setPreview(url);
    }
  };

  const runImage = async () => {
    const final = await imageJob.run("image", {
      root: projectRoot,
      assetId: nextAssetId(),
      prompt: prompt.trim() || defaultPrompt(entity, isScene, component),
      width: Math.max(64, Math.min(2048, Math.round(width))),
      height: Math.max(64, Math.min(2048, Math.round(height))),
      seed: null,
    });
    if (final?.status === "succeeded" && isAssetResult(final.result)) {
      await applyGenerated(final.result, "image");
    }
  };

  const runVoice = async () => {
    const final = await voiceJob.run("voice", {
      root: projectRoot,
      assetId: nextAssetId(),
      text: voiceText,
      voice: stringField(component, "voice") || entity.id,
      speed: 1.0,
    });
    if (final?.status === "succeeded" && isAssetResult(final.result)) {
      await applyGenerated(final.result, "voice");
    }
  };

  const runMusic = async () => {
    const final = await musicJob.run("music", {
      root: projectRoot,
      assetId: nextAssetId(),
      prompt: musicPrompt.trim() || `${entity.name} BGM`,
      seconds: 8,
    });
    if (final?.status === "succeeded" && isAssetResult(final.result)) {
      await applyGenerated(final.result, "music");
    }
  };

  const linkedImage =
    typeof component["imageAssetId"] === "string" ? component["imageAssetId"] : null;
  const linkedVoice =
    typeof component["voiceAssetId"] === "string" ? component["voiceAssetId"] : null;
  const linkedMusic =
    typeof component["musicAssetId"] === "string" ? component["musicAssetId"] : null;

  return (
    <div className="generation-panel">
      <div className="inspector-divider">GENERATE</div>
      <p className="inspector-hint">
        Python mock provider가 실제 PNG/WAV를 생성합니다. 결과는 프로젝트
        `assets/generated/`에 저장됩니다.
      </p>
      {!canGenerate && (
        <p className="inspector-hint">
          브라우저 모드에서는 생성할 수 없습니다. `pnpm dev`로 데스크탑 앱을 여세요.
        </p>
      )}

      <div className="field">
        <span className="field-label">이미지 프롬프트</span>
        <textarea
          className="textarea-input"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </div>
      <div className="field-grid">
        <div className="field">
          <span className="field-label">width</span>
          <input
            className="text-input"
            type="number"
            min={64}
            max={2048}
            value={width}
            onChange={(event) => setWidth(Number.parseInt(event.target.value, 10) || 960)}
          />
        </div>
        <div className="field">
          <span className="field-label">height</span>
          <input
            className="text-input"
            type="number"
            min={64}
            max={2048}
            value={height}
            onChange={(event) => setHeight(Number.parseInt(event.target.value, 10) || 540)}
          />
        </div>
      </div>
      <button
        type="button"
        className="toolbar-button primary"
        disabled={!canGenerate || imageJob.busy}
        onClick={() => void runImage()}
      >
        {imageJob.busy
          ? `생성 중 ${Math.round((imageJob.job?.progress ?? 0) * 100)}%`
          : "이미지 생성"}
      </button>
      {imageJob.error && <p className="generation-error">{imageJob.error}</p>}
      {preview && (
        <img className="generation-preview" src={preview} alt={`${entity.name} 생성 결과`} />
      )}
      {linkedImage && <p className="inspector-meta">image asset: {linkedImage}</p>}

      {entity.kind === "character" && (
        <>
          <div className="field">
            <span className="field-label">보이스 텍스트</span>
            <textarea
              className="textarea-input"
              value={voiceText}
              onChange={(event) => setVoiceText(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="toolbar-button"
            disabled={!canGenerate || voiceJob.busy}
            onClick={() => void runVoice()}
          >
            {voiceJob.busy
              ? `보이스 생성 중 ${Math.round((voiceJob.job?.progress ?? 0) * 100)}%`
              : "보이스 생성"}
          </button>
          {voiceJob.error && <p className="generation-error">{voiceJob.error}</p>}
          {linkedVoice && <p className="inspector-meta">voice asset: {linkedVoice}</p>}
        </>
      )}

      {isScene && (
        <>
          <div className="inspector-divider">BGM</div>
          <div className="field">
            <span className="field-label">BGM 프롬프트</span>
            <textarea
              className="textarea-input"
              value={musicPrompt}
              onChange={(event) => setMusicPrompt(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="toolbar-button"
            disabled={!canGenerate || musicJob.busy}
            onClick={() => void runMusic()}
          >
            {musicJob.busy
              ? `BGM 생성 중 ${Math.round((musicJob.job?.progress ?? 0) * 100)}%`
              : "BGM 생성"}
          </button>
          {musicJob.error && <p className="generation-error">{musicJob.error}</p>}
          {linkedMusic && <p className="inspector-meta">music asset: {linkedMusic}</p>}
        </>
      )}
    </div>
  );
}
