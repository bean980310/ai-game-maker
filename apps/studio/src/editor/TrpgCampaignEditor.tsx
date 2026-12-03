import {
  TRPG_NPC_COMPONENT,
  TRPG_SCENE_COMPONENT,
  readTrpgNpc,
  readTrpgScene,
} from "@aigm/kit-trpg";
import type { Project } from "@aigm/schema";
import { confirmAction } from "../lib/dialogs";
import { useCallback } from "react";

function nextEntityId(project: Project, prefix: string): string {
  let index = 1;
  while (project.entities.some((entity) => entity.id === `${prefix}-${index}`)) {
    index += 1;
  }
  return `${prefix}-${index}`;
}

export function TrpgCampaignEditor({
  project,
  onUpdate,
  onUseScene,
}: {
  project: Project;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
  onUseScene: (name: string) => void;
}) {
  const scenes = project.entities
    .filter((entity) => entity.kind === "trpg.scene")
    .map(readTrpgScene);
  const npcs = project.entities.filter((entity) => entity.kind === "trpg.npc").map(readTrpgNpc);

  const addScene = useCallback(() => {
    onUpdate((draft) => {
      draft.entities.push({
        id: nextEntityId(draft, "scene"),
        kind: "trpg.scene",
        name: "새 장면",
        tags: [],
        components: { [TRPG_SCENE_COMPONENT]: { summary: "" } },
      });
    }, "trpg:scene:add");
  }, [onUpdate]);

  const addNpc = useCallback(() => {
    onUpdate((draft) => {
      draft.entities.push({
        id: nextEntityId(draft, "npc"),
        kind: "trpg.npc",
        name: "새 NPC",
        tags: [],
        components: { [TRPG_NPC_COMPONENT]: { role: "", notes: "" } },
      });
    }, "trpg:npc:add");
  }, [onUpdate]);

  const updateName = (id: string, fallback: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === fallback) return;
    onUpdate((draft) => {
      const entity = draft.entities.find((candidate) => candidate.id === id);
      if (entity) entity.name = trimmed;
    }, `trpg:${id}:name`);
  };

  const updateField = (
    id: string,
    kind: "trpg.scene" | "trpg.npc",
    key: string,
    value: string,
  ) => {
    const componentKey = kind === "trpg.scene" ? TRPG_SCENE_COMPONENT : TRPG_NPC_COMPONENT;
    onUpdate((draft) => {
      const entity = draft.entities.find((candidate) => candidate.id === id);
      if (!entity) return;
      const current = entity.components[componentKey];
      entity.components[componentKey] = {
        ...(typeof current === "object" && current !== null ? current : {}),
        [key]: value,
      };
    }, `trpg:${id}:${key}`);
  };

  const remove = async (id: string, name: string) => {
    if (!(await confirmAction(`"${name}" 항목을 삭제할까요?`))) return;
    onUpdate((draft) => {
      draft.entities = draft.entities.filter((entity) => entity.id !== id);
    }, `trpg:${id}:delete`);
  };

  return (
    <section className="campaign-editor">
      <div className="deck-editor-head">
        <h4>
          캠페인 <span className="count">{scenes.length + npcs.length} entries</span>
        </h4>
        <div className="campaign-add">
          <button type="button" className="toolbar-button" onClick={addScene}>
            새 장면
          </button>
          <button type="button" className="toolbar-button" onClick={addNpc}>
            새 NPC
          </button>
        </div>
      </div>

      <div className="campaign-grid">
        <div className="campaign-column">
          <h5>장면 {scenes.length}</h5>
          {scenes.length === 0 && (
            <p className="card-note">장면을 추가해 캠페인 흐름을 정리하세요.</p>
          )}
          {scenes.map((scene) => (
            <article key={scene.id} className="campaign-card">
              <input
                key={`${scene.id}:name`}
                className="text-input"
                defaultValue={scene.name}
                onBlur={(event) => updateName(scene.id, scene.name, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
              <textarea
                key={`${scene.id}:summary`}
                className="text-input campaign-textarea"
                defaultValue={scene.summary}
                placeholder="장면 설명"
                onBlur={(event) =>
                  updateField(scene.id, "trpg.scene", "summary", event.target.value)
                }
              />
              <div className="campaign-actions">
                <button
                  type="button"
                  className="toolbar-button"
                  onClick={() => onUseScene(scene.name)}
                >
                  세션에 사용
                </button>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => void remove(scene.id, scene.name)}
                >
                  삭제
                </button>
              </div>
            </article>
          ))}
        </div>

        <div className="campaign-column">
          <h5>NPC {npcs.length}</h5>
          {npcs.length === 0 && <p className="card-note">NPC와 역할을 기록해 두세요.</p>}
          {npcs.map((npc) => (
            <article key={npc.id} className="campaign-card">
              <input
                key={`${npc.id}:name`}
                className="text-input"
                defaultValue={npc.name}
                onBlur={(event) => updateName(npc.id, npc.name, event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur();
                }}
              />
              <input
                key={`${npc.id}:role`}
                className="text-input"
                defaultValue={npc.role}
                placeholder="역할"
                onBlur={(event) => updateField(npc.id, "trpg.npc", "role", event.target.value)}
              />
              <textarea
                key={`${npc.id}:notes`}
                className="text-input campaign-textarea"
                defaultValue={npc.notes}
                placeholder="메모"
                onBlur={(event) => updateField(npc.id, "trpg.npc", "notes", event.target.value)}
              />
              <div className="campaign-actions">
                <span className="tag">trpg.npc</span>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => void remove(npc.id, npc.name)}
                >
                  삭제
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>

      <p className="inspector-hint">
        장면과 NPC는 프로젝트 엔티티로 저장됩니다. `세션에 사용`은 현재 세션의 장면을 바꾸고
        로그에 기록합니다.
      </p>
    </section>
  );
}
