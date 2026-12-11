import type { WorldState } from "@aigm/engine";
import { readBackground, readSprite } from "./components";
import { getVnResource } from "./runtime";
import type { VnSpriteView, VnView } from "./types";

function resolveBackgroundEntity(world: WorldState, backgroundId: string | null) {
  if (backgroundId) {
    return world.entities[backgroundId];
  }
  return Object.values(world.entities)
    .filter((entity) => entity.kind === "scene")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}

export function selectVnView(world: WorldState): VnView {
  const { state } = getVnResource(world);
  const speakerId = state.line?.speakerId ?? null;
  const sprites = Object.values(world.entities)
    .filter((entity) => entity.kind === "character")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((entity) => readSprite(entity, entity.id === speakerId))
    .filter((sprite): sprite is VnSpriteView => sprite !== null);

  return {
    status: state.status,
    flowId: state.flowId,
    nodeId: state.nodeId,
    speaker: state.line
      ? { id: state.line.speakerId ?? "narrator", name: state.line.speakerName }
      : null,
    text: state.line?.text ?? null,
    voiceAssetId: state.line?.voiceAssetId ?? null,
    sfxAssetId: state.line?.sfxAssetId ?? null,
    prompt: state.prompt,
    choices: state.choices.map((choice) => ({ ...choice })),
    background: readBackground(resolveBackgroundEntity(world, state.backgroundId)),
    sprites,
    history: [...state.history],
    backlog: state.backlog.map((entry) => ({ ...entry })),
    error: state.error,
  };
}
