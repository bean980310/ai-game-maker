import type { Asset, Entity, FlowNode, Project } from "@aigm/schema";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { confirmAction } from "../lib/dialogs";
import { fetchAssetPreview, isAssetResult } from "../lib/jobs";
import {
  SFX_CATEGORIES,
  SFX_ICON_CHOICES,
  SFX_TAG_SUGGESTIONS,
  allSfxPresets,
  categoryColor,
  categoryIcon,
  clearCustomSfxPresets,
  deleteCustomSfxPreset,
  importSfxPresets,
  loadSfxCategoryIcons,
  saveCustomSfxPreset,
  saveSfxCategoryIcon,
  updateCustomSfxPreset,
  updateCustomSfxPresetTags,
} from "../lib/sfxPresets";
import {
  exportSfxPresets,
  importSfxPresets as importSfxPresetFile,
} from "../lib/sfxPresetFiles";
import { nextAssetId } from "./assetIds";
import { normalizeColor, readComponent, stringField } from "./entityComponents";
import { GenerationPanel } from "./GenerationPanel";
import { useGenerationJob } from "./useGenerationJob";
import type { Selection } from "./useProjectEditor";

interface InspectorProps {
  project: Project;
  selection: Selection;
  projectRoot: string;
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
  onSelect: (selection: Selection) => void;
  onAddLine: (flowId: string) => void;
  onDeleteEntity: (id: string) => void;
  onDeleteAsset: (id: string) => void;
  onDeleteNode: (flowId: string, nodeId: string) => void;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

function TagsInput({
  value,
  onCommit,
}: {
  value: string[];
  onCommit: (tags: string[]) => void;
}) {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => {
    setText(value.join(", "));
  }, [value]);
  return (
    <input
      className="text-input"
      value={text}
      placeholder="tag, tag"
      onChange={(event) => setText(event.target.value)}
      onBlur={() =>
        onCommit(
          text
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        )
      }
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export function Inspector({
  project,
  selection,
  projectRoot,
  onUpdate,
  onSelect,
  onAddLine,
  onDeleteEntity,
  onDeleteAsset,
  onDeleteNode,
}: InspectorProps) {
  if (!selection) {
    return (
      <aside className="inspector" aria-label="인스펙터">
        <p className="inspector-empty">
          왼쪽 트리에서 장면, 캐릭터, 플로우 노드 또는 에셋을 선택하세요.
        </p>
      </aside>
    );
  }

  if (selection.kind === "entity") {
    const entity = project.entities.find((candidate) => candidate.id === selection.id);
    if (!entity) {
      return (
        <aside className="inspector">
          <p className="inspector-empty">선택한 엔티티를 찾을 수 없습니다.</p>
        </aside>
      );
    }
    return (
      <EntityInspector
        project={project}
        entity={entity}
        projectRoot={projectRoot}
        onUpdate={onUpdate}
        onDelete={() => {
          void confirmAction(`"${entity.name}" 엔티티를 삭제할까요?`).then((confirmed) => {
            if (confirmed) onDeleteEntity(entity.id);
          });
        }}
      />
    );
  }

  if (selection.kind === "asset") {
    const asset = project.assets.find((candidate) => candidate.id === selection.id);
    if (!asset) {
      return (
        <aside className="inspector">
          <p className="inspector-empty">선택한 에셋을 찾을 수 없습니다.</p>
        </aside>
      );
    }
    return (
      <AssetInspector
        asset={asset}
        projectRoot={projectRoot}
        onUpdate={onUpdate}
        onDelete={() => {
          void confirmAction(`"${asset.id}" 에셋을 삭제할까요?`).then((confirmed) => {
            if (confirmed) onDeleteAsset(asset.id);
          });
        }}
      />
    );
  }

  const flow = project.flows.find((candidate) => candidate.id === selection.id);
  if (!flow) {
    return (
      <aside className="inspector">
        <p className="inspector-empty">선택한 플로우를 찾을 수 없습니다.</p>
      </aside>
    );
  }

  if (!selection.nodeId) {
    return (
      <aside className="inspector" aria-label="플로우 인스펙터">
        <div className="inspector-inner">
          <div className="inspector-kicker">FLOW</div>
          <div className="inspector-heading">
            <h3>{flow.name}</h3>
            <code>{flow.id}</code>
          </div>
          <Field label="노드 수">
            <div className="static-value">{flow.nodes.length}</div>
          </Field>
          <Field label="엣지 수">
            <div className="static-value">{flow.edges.length}</div>
          </Field>
          <Field label="엔트리">
            <div className="static-value">{flow.entryNodeId ?? "—"}</div>
          </Field>
          <button type="button" className="toolbar-button" onClick={() => onAddLine(flow.id)}>
            + 라인 노드 추가
          </button>
          <p className="inspector-hint">
            테이블에서 노드를 선택하면 화자·대사·배경을 자세히 편집할 수 있습니다.
          </p>
        </div>
      </aside>
    );
  }

  const node = flow.nodes.find((candidate) => candidate.id === selection.nodeId);
  if (!node) {
    return (
      <aside className="inspector">
        <p className="inspector-empty">선택한 노드를 찾을 수 없습니다.</p>
      </aside>
    );
  }

  return (
    <NodeInspector
      project={project}
      projectRoot={projectRoot}
      flowId={flow.id}
      node={node}
      onUpdate={onUpdate}
      onBack={() => onSelect({ kind: "flow", id: flow.id })}
      onDelete={() => onDeleteNode(flow.id, node.id)}
    />
  );
}

/* -------------------------------------------------------------------------- */

interface EntityInspectorProps {
  project: Project;
  entity: Entity;
  projectRoot: string;
  onUpdate: InspectorProps["onUpdate"];
  onDelete: () => void;
}

function EntityInspector({
  project,
  entity,
  projectRoot,
  onUpdate,
  onDelete,
}: EntityInspectorProps) {
  const update = (mutate: (entity: Entity) => void, key?: string) =>
    onUpdate((draft) => {
      const target = draft.entities.find((candidate) => candidate.id === entity.id);
      if (target) mutate(target);
    }, key);

  const setComponent = (type: string, field: string, value: unknown, key: string) =>
    update((target) => {
      target.components[type] = {
        ...readComponent(target, type),
        [field]: value,
      };
    }, key);

  const background = readComponent(entity, "vn.background");
  const sprite = readComponent(entity, "vn.sprite");
  const prop = readComponent(entity, "vn.prop");

  return (
    <aside className="inspector" aria-label="엔티티 인스펙터">
      <div className="inspector-inner">
        <div className="inspector-kicker">ENTITY · {entity.kind}</div>
        <div className="inspector-heading">
          <h3>{entity.name}</h3>
          <code>{entity.id}</code>
        </div>

        <Field label="이름">
          <input
            className="text-input"
            value={entity.name}
            onChange={(event) =>
              update((target) => {
                target.name = event.target.value;
              }, `entity:${entity.id}:name`)
            }
          />
        </Field>

        <Field label="태그">
          <TagsInput
            value={entity.tags}
            onCommit={(tags) =>
              update((target) => {
                target.tags = tags;
              })
            }
          />
        </Field>

        {entity.kind === "scene" && (
          <>
            <Field label="배경색">
              <div className="color-row">
                <input
                  type="color"
                  className="color-input"
                  value={normalizeColor(background["color"])}
                  onChange={(event) =>
                    setComponent(
                      "vn.background",
                      "color",
                      event.target.value,
                      `entity:${entity.id}:bg:color`,
                    )
                  }
                />
                <input
                  className="text-input"
                  value={stringField(background, "color")}
                  onChange={(event) =>
                    setComponent(
                      "vn.background",
                      "color",
                      event.target.value,
                      `entity:${entity.id}:bg:color`,
                    )
                  }
                />
              </div>
            </Field>
            <Field label="설명">
              <textarea
                className="textarea-input"
                value={stringField(background, "description")}
                onChange={(event) =>
                  setComponent(
                    "vn.background",
                    "description",
                    event.target.value,
                    `entity:${entity.id}:bg:description`,
                  )
                }
              />
            </Field>
            <Field label="BGM 에셋">
              <select
                className="select-input"
                value={stringField(background, "musicAssetId")}
                onChange={(event) =>
                  setComponent(
                    "vn.background",
                    "musicAssetId",
                    event.target.value || undefined,
                    `entity:${entity.id}:bg:music`,
                  )
                }
              >
                <option value="">—</option>
                {project.assets
                  .filter((asset) => asset.kind === "music")
                  .map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.id}
                    </option>
                  ))}
              </select>
            </Field>
          </>
        )}

        {entity.kind === "character" && (
          <>
            <Field label="스프라이트 색">
              <div className="color-row">
                <input
                  type="color"
                  className="color-input"
                  value={normalizeColor(sprite["color"])}
                  onChange={(event) =>
                    setComponent(
                      "vn.sprite",
                      "color",
                      event.target.value,
                      `entity:${entity.id}:sprite:color`,
                    )
                  }
                />
                <input
                  className="text-input"
                  value={stringField(sprite, "color")}
                  onChange={(event) =>
                    setComponent(
                      "vn.sprite",
                      "color",
                      event.target.value,
                      `entity:${entity.id}:sprite:color`,
                    )
                  }
                />
              </div>
            </Field>
            <div className="field-grid">
              <Field label="표정">
                <input
                  className="text-input"
                  value={stringField(sprite, "expression")}
                  onChange={(event) =>
                    setComponent(
                      "vn.sprite",
                      "expression",
                      event.target.value,
                      `entity:${entity.id}:sprite:expression`,
                    )
                  }
                />
              </Field>
              <Field label="보이스">
                <input
                  className="text-input"
                  value={stringField(sprite, "voice")}
                  placeholder="voice profile"
                  onChange={(event) =>
                    setComponent(
                      "vn.sprite",
                      "voice",
                      event.target.value || undefined,
                      `entity:${entity.id}:sprite:voice`,
                    )
                  }
                />
              </Field>
            </div>
          </>
        )}

        {entity.kind === "prop" && (
          <>
            <Field label="라벨">
              <input
                className="text-input"
                value={stringField(prop, "label")}
                onChange={(event) =>
                  setComponent(
                    "vn.prop",
                    "label",
                    event.target.value,
                    `entity:${entity.id}:prop:label`,
                  )
                }
              />
            </Field>
            <Field label="색">
              <div className="color-row">
                <input
                  type="color"
                  className="color-input"
                  value={normalizeColor(prop["color"])}
                  onChange={(event) =>
                    setComponent(
                      "vn.prop",
                      "color",
                      event.target.value,
                      `entity:${entity.id}:prop:color`,
                    )
                  }
                />
                <input
                  className="text-input"
                  value={stringField(prop, "color")}
                  onChange={(event) =>
                    setComponent(
                      "vn.prop",
                      "color",
                      event.target.value,
                      `entity:${entity.id}:prop:color`,
                    )
                  }
                />
              </div>
            </Field>
          </>
        )}

        {entity.kind !== "scene" && entity.kind !== "character" && entity.kind !== "prop" && (
          <p className="inspector-hint">
            이 종류에는 아직 전용 컴포넌트 편집기가 없습니다. 이름과 태그만 수정할 수 있습니다.
          </p>
        )}

        {(entity.kind === "scene" || entity.kind === "character") && (
          <GenerationPanel
            entity={entity}
            project={project}
            projectRoot={projectRoot}
            onUpdate={onUpdate}
          />
        )}

        <div className="inspector-footer">
          <span className="inspector-meta">{project.meta.name}</span>
          <button type="button" className="danger-button" onClick={onDelete}>
            엔티티 삭제
          </button>
        </div>
      </div>
    </aside>
  );
}

/* -------------------------------------------------------------------------- */

interface NodeInspectorProps {
  project: Project;
  projectRoot: string;
  flowId: string;
  node: FlowNode;
  onUpdate: InspectorProps["onUpdate"];
  onBack: () => void;
  onDelete: () => void;
}

function NodeInspector({
  project,
  projectRoot,
  flowId,
  node,
  onUpdate,
  onBack,
  onDelete,
}: NodeInspectorProps) {
  const voiceJob = useGenerationJob();
  const sfxJob = useGenerationJob();
  const [sfxPrompt, setSfxPrompt] = useState("");
  const [sfxPresets, setSfxPresets] = useState(() => allSfxPresets());
  const [sfxCategory, setSfxCategory] = useState("전체");
  const [sfxCategoryIcons, setSfxCategoryIcons] = useState<Record<string, string>>(() =>
    loadSfxCategoryIcons(),
  );
  const [sfxSort, setSfxSort] = useState<"name" | "category">("name");
  const [sfxTag, setSfxTag] = useState("전체");
  const [sfxMessage, setSfxMessage] = useState<string | null>(null);
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingCategory, setEditingCategory] = useState("사용자");
  const [editingTags, setEditingTags] = useState("");
  const [bulkPresetIds, setBulkPresetIds] = useState<string[]>([]);
  const [bulkTags, setBulkTags] = useState("");
  const update = (mutate: (node: FlowNode) => void, key?: string) =>
    onUpdate((draft) => {
      const flow = draft.flows.find((candidate) => candidate.id === flowId);
      const target = flow?.nodes.find((candidate) => candidate.id === node.id);
      if (target) mutate(target);
    }, key);

  const updateEdgeLabel = (edgeId: string, label: string) =>
    onUpdate((draft) => {
      const flow = draft.flows.find((candidate) => candidate.id === flowId);
      const edge = flow?.edges.find((candidate) => candidate.id === edgeId);
      if (edge) edge.label = label || undefined;
    }, `edge:${edgeId}:label`);

  const characters = project.entities.filter((entity) => entity.kind === "character");
  const scenes = project.entities.filter((entity) => entity.kind === "scene");
  const flow = project.flows.find((candidate) => candidate.id === flowId);
  const outgoing = flow?.edges.filter((edge) => edge.from === node.id) ?? [];
  const jumpFlowId = typeof node.data["flowId"] === "string" ? node.data["flowId"] : flowId;
  const jumpFlow = project.flows.find((candidate) => candidate.id === jumpFlowId);

  const dataValue = (key: string): string => {
    const value = node.data[key];
    return typeof value === "string" ? value : "";
  };
  const setData = (key: string, value: unknown, coalesce?: string) =>
    update((target) => {
      target.data[key] = value;
    }, coalesce);

  const speakerId = typeof node.data["speaker"] === "string" ? node.data["speaker"] : null;
  const speaker = speakerId
    ? project.entities.find((candidate) => candidate.id === speakerId)
    : undefined;
  const voiceProfile = speaker ? readComponent(speaker, "vn.sprite")["voice"] : undefined;
  const lineText = dataValue("text");

  const generateLineVoice = async () => {
    const final = await voiceJob.run("voice", {
      root: projectRoot,
      assetId: nextAssetId(),
      text: lineText,
      voice:
        typeof voiceProfile === "string" && voiceProfile
          ? voiceProfile
          : (speakerId ?? "narrator"),
      speed: 1.0,
    });
    if (final?.status !== "succeeded" || !isAssetResult(final.result)) return;
    const generated = final.result;
    onUpdate((draft) => {
      const flow = draft.flows.find((candidate) => candidate.id === flowId);
      const target = flow?.nodes.find((candidate) => candidate.id === node.id);
      if (target) target.data.voiceAssetId = generated.assetId;
      draft.assets = draft.assets.filter((asset) => asset.id !== generated.assetId);
      draft.assets.push({
        id: generated.assetId,
        kind: "voice",
        logicalPath: generated.logicalPath,
        hash: generated.hash,
        bytes: generated.bytes,
        tags: ["generated", "voice"],
        provenance: {
          provider: generated.provider,
          model: generated.model,
          prompt: generated.prompt,
          seed: generated.seed ?? undefined,
          license: "placeholder",
        },
      });
    });
  };

  const generateLineSfx = async (prompt: string) => {
    const final = await sfxJob.run("sfx", {
      root: projectRoot,
      assetId: nextAssetId(),
      prompt,
      seconds: 0.6,
    });
    if (final?.status !== "succeeded" || !isAssetResult(final.result)) return;
    const generated = final.result;
    onUpdate((draft) => {
      const flow = draft.flows.find((candidate) => candidate.id === flowId);
      const target = flow?.nodes.find((candidate) => candidate.id === node.id);
      if (target) target.data.sfxAssetId = generated.assetId;
      draft.assets = draft.assets.filter((asset) => asset.id !== generated.assetId);
      draft.assets.push({
        id: generated.assetId,
        kind: "sfx",
        logicalPath: generated.logicalPath,
        hash: generated.hash,
        bytes: generated.bytes,
        tags: ["generated", "sfx"],
        provenance: {
          provider: generated.provider,
          model: generated.model,
          prompt: generated.prompt,
          seed: generated.seed ?? undefined,
          license: "placeholder",
        },
      });
    });
  };

  const saveSfxPreset = () => {
    const preset = editingPresetId
      ? updateCustomSfxPreset(
          editingPresetId,
          sfxPrompt,
          sfxPrompt,
          editingCategory,
          editingTags,
        )
      : saveCustomSfxPreset(sfxPrompt, sfxPrompt, editingCategory, editingTags);
    if (!preset) return;
    setSfxPresets(allSfxPresets());
    setSfxCategory(preset.category);
    setSfxTag("전체");
    setEditingPresetId(preset.id);
    setEditingCategory(preset.category);
    setEditingTags((preset.tags ?? []).join(", "));
    setSfxMessage(editingPresetId ? "프리셋을 수정했습니다." : "프리셋을 저장했습니다.");
  };

  const removeSfxPreset = () => {
    if (!editingPresetId) return;
    deleteCustomSfxPreset(editingPresetId);
    setSfxPresets(allSfxPresets());
    setSfxTag("전체");
    setEditingPresetId(null);
    setEditingCategory("사용자");
    setEditingTags("");
    setSfxPrompt("");
    setSfxMessage("프리셋을 삭제했습니다.");
  };

  const newSfxPreset = () => {
    setEditingPresetId(null);
    setEditingCategory("사용자");
    setEditingTags("");
    setSfxPrompt("");
    setSfxMessage(null);
  };

  const resetSfxPresets = () => {
    clearCustomSfxPresets();
    setSfxPresets(allSfxPresets());
    setSfxCategory("전체");
    setSfxTag("전체");
    setEditingPresetId(null);
    setEditingCategory("사용자");
    setEditingTags("");
    setSfxMessage("사용자 프리셋을 초기화했습니다.");
  };

  const exportPresets = async () => {
    try {
      const path = await exportSfxPresets();
      if (path) setSfxMessage(`저장됨: ${path}`);
    } catch (error) {
      setSfxMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const importPresets = async () => {
    try {
      const presets = await importSfxPresetFile();
      if (presets.length === 0) return;
      importSfxPresets(presets);
      setSfxPresets(allSfxPresets());
      setSfxCategory("사용자");
      setSfxTag("전체");
      setSfxMessage(`${presets.length}개 프리셋을 가져왔습니다.`);
    } catch (error) {
      setSfxMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const changeCategoryIcon = (icon: string) => {
    if (sfxCategory === "전체") return;
    saveSfxCategoryIcon(sfxCategory, icon);
    setSfxCategoryIcons(loadSfxCategoryIcons());
    setSfxMessage(
      icon ? `카테고리 아이콘을 변경했습니다: ${icon}` : "기본 아이콘으로 되돌렸습니다.",
    );
  };

  const applyBulkTags = (mode: "add" | "remove" | "replace") => {
    if (bulkPresetIds.length === 0) return;
    const changed = updateCustomSfxPresetTags(
      bulkPresetIds,
      mode === "replace" ? "" : bulkTags,
      mode,
    );
    const nextPresets = allSfxPresets();
    setSfxPresets(nextPresets);
    setSfxTag("전체");
    const editing = editingPresetId
      ? nextPresets.find((preset) => preset.id === editingPresetId)
      : null;
    if (editing) setEditingTags((editing.tags ?? []).join(", "));
    const label = mode === "add" ? "추가" : mode === "remove" ? "제거" : "비우기";
    setSfxMessage(`태그 ${label}: ${changed}개 프리셋 변경`);
  };

  const builtinCategories: string[] = SFX_CATEGORIES.filter((category) => category !== "전체");
  const customCategories = [...new Set(sfxPresets.map((preset) => preset.category))]
    .filter((category) => !builtinCategories.includes(category))
    .sort((left, right) => left.localeCompare(right));
  const sfxCategories = ["전체", ...builtinCategories, ...customCategories];
  const sfxTags = [...new Set(sfxPresets.flatMap((preset) => preset.tags ?? []))].sort(
    (left, right) => left.localeCompare(right),
  );
  const sfxTagSuggestions = [...new Set([...SFX_TAG_SUGGESTIONS, ...sfxTags])].sort(
    (left, right) => left.localeCompare(right),
  );
  const visibleSfxPresets = sfxPresets
    .filter((preset) => sfxCategory === "전체" || preset.category === sfxCategory)
    .filter((preset) => sfxTag === "전체" || (preset.tags ?? []).includes(sfxTag))
    .sort((left, right) =>
      sfxSort === "category"
        ? left.category.localeCompare(right.category) || left.name.localeCompare(right.name)
        : left.name.localeCompare(right.name),
    );

  return (
    <aside className="inspector" aria-label="노드 인스펙터">
      <div className="inspector-inner">
        <div className="inspector-kicker">NODE · {flowId}</div>
        <div className="inspector-heading">
          <h3>{node.id}</h3>
          <button type="button" className="link-button" onClick={onBack}>
            플로우로
          </button>
        </div>

        <Field label="타입">
          <select
            className="select-input"
            value={node.type}
            onChange={(event) =>
              update((target) => {
                target.type = event.target.value;
              })
            }
          >
            {["line", "choice", "end", "bg", "set", "jump"].map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </Field>

        <Field label="라벨">
          <input
            className="text-input"
            value={node.label ?? ""}
            onChange={(event) =>
              update((target) => {
                target.label = event.target.value || undefined;
              }, `node:${node.id}:label`)
            }
          />
        </Field>

        {node.type === "line" && (
          <>
            <Field label="화자">
              <select
                className="select-input"
                value={dataValue("speaker")}
                onChange={(event) =>
                  setData("speaker", event.target.value || undefined, `node:${node.id}:speaker`)
                }
              >
                <option value="">나레이션</option>
                {characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {character.name} ({character.id})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="대사">
              <textarea
                className="textarea-input"
                value={dataValue("text")}
                onChange={(event) =>
                  setData("text", event.target.value, `node:${node.id}:text`)
                }
              />
            </Field>
            <Field label="배경 변경">
              <select
                className="select-input"
                value={dataValue("background")}
                onChange={(event) => setData("background", event.target.value || undefined)}
              >
                <option value="">—</option>
                {scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>
                    {scene.name} ({scene.id})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="SFX 에셋">
              <select
                className="select-input"
                value={dataValue("sfxAssetId")}
                onChange={(event) =>
                  setData("sfxAssetId", event.target.value || undefined, `node:${node.id}:sfx`)
                }
              >
                <option value="">—</option>
                {project.assets
                  .filter((asset) => asset.kind === "sfx")
                  .map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.id}
                    </option>
                  ))}
              </select>
            </Field>
            <div className="inspector-divider">SFX</div>
            <p className="inspector-hint">
              짧은 효과음을 생성해 이 줄에 연결합니다. 생성된 에셋은 프로젝트에 저장됩니다.
            </p>
            <div className="campaign-add">
              <input
                className="text-input"
                placeholder="효과음 설명"
                value={sfxPrompt}
                onChange={(event) => setSfxPrompt(event.target.value)}
              />
              <button
                type="button"
                className="toolbar-button"
                disabled={!isTauri() || sfxJob.busy || !sfxPrompt.trim()}
                onClick={() => void generateLineSfx(sfxPrompt.trim())}
              >
                {sfxJob.busy ? "SFX 생성 중…" : "SFX 생성"}
              </button>
            </div>
            <div className="campaign-add">
              <select
                className="select-input"
                aria-label="사용자 프리셋"
                value={editingPresetId ?? ""}
                onChange={(event) => {
                  const preset = sfxPresets.find((entry) => entry.id === event.target.value);
                  setEditingPresetId(preset?.id ?? null);
                  setSfxPrompt(preset?.prompt ?? "");
                  setEditingCategory(preset?.category ?? "사용자");
                  setEditingTags((preset?.tags ?? []).join(", "));
                }}
              >
                <option value="">새 프리셋</option>
                {sfxPresets
                  .filter((preset) => !preset.builtin)
                  .sort((left, right) => left.name.localeCompare(right.name))
                  .map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
              </select>
              <input
                className="text-input"
                aria-label="프리셋 카테고리"
                placeholder="카테고리"
                value={editingCategory}
                onChange={(event) => setEditingCategory(event.target.value)}
              />
              <input
                className="text-input"
                aria-label="프리셋 태그"
                placeholder="태그, 태그"
                list="sfx-tag-suggestions"
                value={editingTags}
                onChange={(event) => setEditingTags(event.target.value)}
              />
              <button type="button" className="ghost-button" onClick={newSfxPreset}>
                새 프리셋
              </button>
              <button
                type="button"
                className="ghost-button"
                disabled={!editingPresetId}
                onClick={removeSfxPreset}
              >
                삭제
              </button>
            </div>
            <div className="campaign-add">
              <select
                className="select-input"
                aria-label="SFX 카테고리"
                value={sfxCategory}
                onChange={(event) => setSfxCategory(event.target.value)}
              >
                {sfxCategories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              <select
                className="select-input"
                aria-label="SFX 정렬"
                value={sfxSort}
                onChange={(event) => setSfxSort(event.target.value as "name" | "category")}
              >
                <option value="name">이름순</option>
                <option value="category">카테고리순</option>
              </select>
              <select
                className="select-input"
                aria-label="카테고리 아이콘"
                value={sfxCategoryIcons[sfxCategory] ?? ""}
                disabled={sfxCategory === "전체"}
                onChange={(event) => changeCategoryIcon(event.target.value)}
              >
                <option value="">기본값 {categoryIcon(sfxCategory, {})}</option>
                {SFX_ICON_CHOICES.map((icon) => (
                  <option key={icon} value={icon}>
                    {icon}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ghost-button"
                disabled={!sfxPrompt.trim()}
                onClick={saveSfxPreset}
              >
                프리셋 저장
              </button>
              <button type="button" className="ghost-button" onClick={resetSfxPresets}>
                사용자 초기화
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => void exportPresets()}
              >
                내보내기
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => void importPresets()}
              >
                가져오기
              </button>
            </div>
            <datalist id="sfx-tag-suggestions">
              {sfxTagSuggestions.map((tag) => (
                <option key={tag} value={tag} />
              ))}
            </datalist>
            {sfxMessage && <p className="card-note">{sfxMessage}</p>}
            {sfxPresets.some((preset) => !preset.builtin) && (
              <div className="sfx-bulk-tags">
                <div className="inspector-hint">태그 일괄 편집</div>
                <div className="sfx-bulk-presets">
                  {sfxPresets
                    .filter((preset) => !preset.builtin)
                    .sort((left, right) => left.name.localeCompare(right.name))
                    .map((preset) => (
                      <label key={preset.id} className="sfx-bulk-preset">
                        <input
                          type="checkbox"
                          aria-label={`일괄 선택 ${preset.name}`}
                          checked={bulkPresetIds.includes(preset.id)}
                          onChange={(event) => {
                            setBulkPresetIds((current) =>
                              event.target.checked
                                ? [...new Set([...current, preset.id])]
                                : current.filter((id) => id !== preset.id),
                            );
                          }}
                        />
                        {preset.name}
                      </label>
                    ))}
                </div>
                <div className="campaign-add">
                  <input
                    className="text-input"
                    aria-label="일괄 태그"
                    placeholder="태그, 태그"
                    list="sfx-tag-suggestions"
                    value={bulkTags}
                    onChange={(event) => setBulkTags(event.target.value)}
                  />
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={bulkPresetIds.length === 0 || !bulkTags.trim()}
                    onClick={() => applyBulkTags("add")}
                  >
                    태그 추가
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={bulkPresetIds.length === 0 || !bulkTags.trim()}
                    onClick={() => applyBulkTags("remove")}
                  >
                    태그 제거
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={bulkPresetIds.length === 0}
                    onClick={() => applyBulkTags("replace")}
                  >
                    태그 비우기
                  </button>
                </div>
              </div>
            )}
            <div className="sfx-category-chips">
              {sfxCategories.map((category) => (
                <button
                  key={category}
                  type="button"
                  className={`sfx-category-chip${sfxCategory === category ? " active" : ""}`}
                  style={{ "--sfx-color": categoryColor(category) } as CSSProperties}
                  onClick={() => setSfxCategory(category)}
                >
                  <span className="sfx-category-dot" />
                  <span aria-hidden="true">{categoryIcon(category, sfxCategoryIcons)}</span>
                  {category}
                </button>
              ))}
            </div>
            {sfxTags.length > 0 && (
              <div className="sfx-category-chips sfx-tag-chips">
                <button
                  type="button"
                  className={`sfx-category-chip${sfxTag === "전체" ? " active" : ""}`}
                  style={{ "--sfx-color": categoryColor("사용자") } as CSSProperties}
                  onClick={() => setSfxTag("전체")}
                >
                  전체 태그
                </button>
                {sfxTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={`sfx-category-chip${sfxTag === tag ? " active" : ""}`}
                    style={{ "--sfx-color": categoryColor("사용자") } as CSSProperties}
                    onClick={() => setSfxTag(tag)}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
            <div className="campaign-add sfx-preset-grid">
              {visibleSfxPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="ghost-button sfx-preset-button"
                  style={{ "--sfx-color": categoryColor(preset.category) } as CSSProperties}
                  title={preset.prompt}
                  disabled={!isTauri() || sfxJob.busy}
                  onClick={() => void generateLineSfx(preset.prompt)}
                >
                  <span aria-hidden="true">
                    {categoryIcon(preset.category, sfxCategoryIcons)}
                  </span>{" "}
                  {preset.name}
                </button>
              ))}
            </div>
            {sfxJob.error && <p className="generation-error">{sfxJob.error}</p>}
            {typeof node.data["sfxAssetId"] === "string" && (
              <p className="inspector-meta">sfx asset: {node.data["sfxAssetId"]}</p>
            )}
            <div className="inspector-divider">VOICE</div>
            <p className="inspector-hint">
              현재 대사 텍스트로 보이스를 생성합니다. 프리뷰/익스포트에서 자동 재생됩니다.
            </p>
            <button
              type="button"
              className="toolbar-button"
              disabled={!isTauri() || voiceJob.busy || !lineText.trim()}
              onClick={() => void generateLineVoice()}
            >
              {voiceJob.busy
                ? `보이스 생성 중 ${Math.round((voiceJob.job?.progress ?? 0) * 100)}%`
                : "이 줄 보이스 생성"}
            </button>
            {voiceJob.error && <p className="generation-error">{voiceJob.error}</p>}
            {typeof node.data["voiceAssetId"] === "string" && (
              <p className="inspector-meta">voice asset: {node.data["voiceAssetId"]}</p>
            )}
          </>
        )}

        {node.type === "choice" && (
          <>
            <Field label="질문">
              <textarea
                className="textarea-input"
                value={dataValue("prompt")}
                onChange={(event) =>
                  setData("prompt", event.target.value, `node:${node.id}:prompt`)
                }
              />
            </Field>
            <Field label="선택지 (나가는 엣지)">
              <div className="edge-list">
                {outgoing.length === 0 && <span className="cell-muted">엣지 없음</span>}
                {outgoing.map((edge) => (
                  <div key={edge.id} className="edge-row">
                    <input
                      className="text-input"
                      value={edge.label ?? ""}
                      placeholder="선택지 라벨"
                      onChange={(event) => updateEdgeLabel(edge.id, event.target.value)}
                    />
                    <code>→ {edge.to}</code>
                  </div>
                ))}
              </div>
            </Field>
          </>
        )}

        {node.type === "bg" && (
          <Field label="배경">
            <select
              className="select-input"
              value={dataValue("background")}
              onChange={(event) => setData("background", event.target.value || undefined)}
            >
              <option value="">—</option>
              {scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {scene.name} ({scene.id})
                </option>
              ))}
            </select>
          </Field>
        )}

        {node.type === "set" && (
          <div className="field-grid">
            <Field label="key">
              <input
                className="text-input"
                value={dataValue("key")}
                onChange={(event) => setData("key", event.target.value, `node:${node.id}:key`)}
              />
            </Field>
            <Field label="value">
              <input
                className="text-input"
                value={dataValue("value")}
                onChange={(event) =>
                  setData("value", event.target.value, `node:${node.id}:value`)
                }
              />
            </Field>
          </div>
        )}

        {node.type === "jump" && (
          <>
            <Field label="대상 플로우">
              <select
                className="select-input"
                value={jumpFlowId}
                onChange={(event) => setData("flowId", event.target.value)}
              >
                {project.flows.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="대상 노드">
              <select
                className="select-input"
                value={dataValue("nodeId")}
                onChange={(event) => setData("nodeId", event.target.value)}
              >
                <option value="">—</option>
                {(jumpFlow?.nodes ?? []).map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.id} · {candidate.type}
                  </option>
                ))}
              </select>
            </Field>
          </>
        )}

        {node.type === "end" && (
          <p className="inspector-hint">이 노드에 도달하면 플로우가 종료됩니다.</p>
        )}

        <div className="inspector-footer">
          <span className="inspector-meta">id {node.id}</span>
          <button type="button" className="danger-button" onClick={onDelete}>
            노드 삭제
          </button>
        </div>
      </div>
    </aside>
  );
}

/* -------------------------------------------------------------------------- */

interface AssetInspectorProps {
  asset: Asset;
  projectRoot: string;
  onUpdate: InspectorProps["onUpdate"];
  onDelete: () => void;
}

function AssetInspector({ asset, projectRoot, onUpdate, onDelete }: AssetInspectorProps) {
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (asset.kind !== "image") {
      setPreview(null);
      return;
    }
    fetchAssetPreview(projectRoot, asset.logicalPath)
      .then((url) => {
        if (!cancelled) setPreview(url);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [asset.id, asset.kind, asset.logicalPath, projectRoot]);

  const update = (mutate: (asset: Asset) => void, key?: string) =>
    onUpdate((draft) => {
      const target = draft.assets.find((candidate) => candidate.id === asset.id);
      if (target) mutate(target);
    }, key);

  const setProvenance = (
    mutate: (provenance: NonNullable<Asset["provenance"]>) => void,
    key: string,
  ) =>
    update((target) => {
      const provenance = target.provenance ?? {};
      mutate(provenance);
      target.provenance = provenance;
    }, key);

  const provenance = asset.provenance ?? {};

  return (
    <aside className="inspector" aria-label="에셋 인스펙터">
      <div className="inspector-inner">
        <div className="inspector-kicker">ASSET · {asset.kind}</div>
        <div className="inspector-heading">
          <h3>{asset.id}</h3>
          <code>{asset.logicalPath.split("/").pop()}</code>
        </div>

        <Field label="종류">
          <select
            className="select-input"
            value={asset.kind}
            onChange={(event) =>
              update((target) => {
                target.kind = event.target.value as Asset["kind"];
              })
            }
          >
            {["image", "voice", "music", "sfx", "font", "other"].map((kind) => (
              <option key={kind} value={kind}>
                {kind}
              </option>
            ))}
          </select>
        </Field>

        <Field label="파일 경로">
          <input
            className="text-input"
            value={asset.logicalPath}
            onChange={(event) =>
              update((target) => {
                target.logicalPath = event.target.value;
              }, `asset:${asset.id}:path`)
            }
          />
        </Field>

        <Field label="태그">
          <TagsInput
            value={asset.tags}
            onCommit={(tags) =>
              update((target) => {
                target.tags = tags;
              })
            }
          />
        </Field>

        <div className="inspector-divider">PROVENANCE</div>

        {preview && <img className="asset-preview" src={preview} alt={asset.id} />}

        <Field label="provider">
          <input
            className="text-input"
            value={typeof provenance.provider === "string" ? provenance.provider : ""}
            onChange={(event) =>
              setProvenance((value) => {
                value.provider = event.target.value || undefined;
              }, `asset:${asset.id}:provider`)
            }
          />
        </Field>
        <div className="field-grid">
          <Field label="model">
            <input
              className="text-input"
              value={typeof provenance.model === "string" ? provenance.model : ""}
              onChange={(event) =>
                setProvenance((value) => {
                  value.model = event.target.value || undefined;
                }, `asset:${asset.id}:model`)
              }
            />
          </Field>
          <Field label="seed">
            <input
              className="text-input"
              inputMode="numeric"
              value={typeof provenance.seed === "number" ? String(provenance.seed) : ""}
              onChange={(event) => {
                const raw = event.target.value.trim();
                const parsed = raw === "" ? undefined : Number.parseInt(raw, 10);
                setProvenance((value) => {
                  value.seed =
                    parsed !== undefined && Number.isFinite(parsed) ? parsed : undefined;
                }, `asset:${asset.id}:seed`);
              }}
            />
          </Field>
        </div>
        <Field label="prompt">
          <textarea
            className="textarea-input"
            value={typeof provenance.prompt === "string" ? provenance.prompt : ""}
            onChange={(event) =>
              setProvenance((value) => {
                value.prompt = event.target.value || undefined;
              }, `asset:${asset.id}:prompt`)
            }
          />
        </Field>
        <Field label="license">
          <input
            className="text-input"
            value={typeof provenance.license === "string" ? provenance.license : ""}
            onChange={(event) =>
              setProvenance((value) => {
                value.license = event.target.value || undefined;
              }, `asset:${asset.id}:license`)
            }
          />
        </Field>

        <div className="inspector-meta-block">
          <div>
            <span>hash</span>
            <code>{asset.hash ?? "—"}</code>
          </div>
          <div>
            <span>bytes</span>
            <code>{asset.bytes ?? "—"}</code>
          </div>
        </div>

        <div className="inspector-footer">
          <span className="inspector-meta">metadata only (S4에서 생성)</span>
          <button type="button" className="danger-button" onClick={onDelete}>
            에셋 삭제
          </button>
        </div>
      </div>
    </aside>
  );
}
