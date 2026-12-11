import {
  DEFAULT_CARD_SET,
  STARTER_CARDS,
  TCG_CARD_COMPONENT,
  assessCard,
  assessCards,
  collectCardSets,
  readCardDefinition,
  type BalanceVerdict,
  type CardDefinition,
  type CardKeyword,
  type CardKind,
  type CardRarity,
  type SpellEffectKind,
} from "@aigm/kit-tcg";
import type { Asset, Project } from "@aigm/schema";
import { useCallback, useState } from "react";
import { CardArt } from "../components/CardArt";
import { confirmAction } from "../lib/dialogs";

function nextCardId(project: Project): string {
  let index = 1;
  while (project.entities.some((entity) => entity.id === `card-${index}`)) {
    index += 1;
  }
  return `card-${index}`;
}

function isCustomCard(project: Project, id: string): boolean {
  return project.entities.some((entity) => entity.id === id && entity.kind === "card");
}

export function TcgCardEditor({
  project,
  definitions,
  deck,
  root,
  assets,
  onUpdate,
}: {
  project: Project;
  definitions: Record<string, CardDefinition>;
  deck: string[];
  root: string;
  assets: Asset[];
  onUpdate: (mutate: (draft: Project) => void, key?: string) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filterText, setFilterText] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | CardKind>("all");
  const [setFilter, setSetFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"cost" | "name" | "rarity">("cost");

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const upsert = useCallback(
    (definition: CardDefinition) => {
      onUpdate((draft) => {
        const existing = draft.entities.find(
          (entity) => entity.id === definition.id && entity.kind === "card",
        );
        const components = {
          cost: definition.cost,
          attack: definition.attack,
          health: definition.health,
          text: definition.text,
          artAssetId: definition.artAssetId ?? null,
          kind: definition.kind ?? "unit",
          keywords: definition.keywords ?? [],
          rarity: definition.rarity ?? "common",
          faction: definition.faction ?? "",
          set: definition.set ?? "",
          ...(definition.spell ? { spell: definition.spell } : {}),
        };
        if (existing) {
          existing.name = definition.name;
          existing.components[TCG_CARD_COMPONENT] = components;
        } else {
          draft.entities.push({
            id: definition.id,
            kind: "card",
            name: definition.name,
            tags: [],
            components: { [TCG_CARD_COMPONENT]: components },
          });
        }
      }, `tcg-card:${definition.id}`);
    },
    [onUpdate],
  );

  const createCard = () => {
    const id = nextCardId(project);
    upsert({
      id,
      name: "새 카드",
      cost: 1,
      attack: 1,
      health: 1,
      text: "",
    });
  };

  const removeCard = async (definition: CardDefinition) => {
    if (!isCustomCard(project, definition.id)) return;
    const builtIn = STARTER_CARDS[definition.id] !== undefined;
    if (!builtIn && !(await confirmAction(`"${definition.name}" 카드를 삭제할까요?`))) {
      return;
    }
    onUpdate((draft) => {
      draft.entities = draft.entities.filter(
        (entity) => !(entity.id === definition.id && entity.kind === "card"),
      );
      if (!builtIn) {
        draft.settings.kits.tcg.playerDeck = draft.settings.kits.tcg.playerDeck.filter(
          (id) => id !== definition.id,
        );
      }
    }, `tcg-card:${definition.id}:delete`);
  };

  const changeDeck = (id: string, delta: number) => {
    onUpdate((draft) => {
      const next = [...draft.settings.kits.tcg.playerDeck];
      if (delta > 0) {
        next.push(id);
      } else {
        const index = next.lastIndexOf(id);
        if (index >= 0) next.splice(index, 1);
      }
      if (next.length >= 5) {
        draft.settings.kits.tcg.playerDeck = next;
      }
    }, `tcg-deck:${id}`);
  };

  const imageAssets = assets.filter((asset) => asset.kind === "image");
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));

  const clampValue = (field: "cost" | "attack" | "health", value: number) =>
    field === "cost"
      ? Math.max(0, Math.min(10, Math.round(value)))
      : field === "attack"
        ? Math.max(0, Math.min(20, Math.round(value)))
        : Math.max(1, Math.min(30, Math.round(value)));

  const bulkAdjust = (field: "cost" | "attack" | "health", delta: number) => {
    if (selected.size === 0) return;
    onUpdate((draft) => {
      for (const id of selected) {
        const existing = draft.entities.find(
          (entity) => entity.id === id && entity.kind === "card",
        );
        const current = existing ? readCardDefinition(existing) : definitions[id];
        if (!current) continue;
        const components = {
          cost: field === "cost" ? clampValue("cost", current.cost + delta) : current.cost,
          attack:
            field === "attack" ? clampValue("attack", current.attack + delta) : current.attack,
          health:
            field === "health" ? clampValue("health", current.health + delta) : current.health,
          text: current.text,
          artAssetId: current.artAssetId ?? null,
          kind: current.kind ?? "unit",
          keywords: current.keywords ?? [],
          rarity: current.rarity ?? "common",
          faction: current.faction ?? "",
          set: current.set ?? "",
          ...(current.spell ? { spell: current.spell } : {}),
        };
        if (existing) {
          existing.name = current.name;
          existing.components[TCG_CARD_COMPONENT] = components;
        } else {
          draft.entities.push({
            id,
            kind: "card",
            name: current.name,
            tags: [],
            components: { [TCG_CARD_COMPONENT]: components },
          });
        }
      }
    }, `tcg-bulk:${field}`);
  };

  const bulkArt = (artAssetId: string | null) => {
    if (selected.size === 0) return;
    onUpdate((draft) => {
      for (const id of selected) {
        const existing = draft.entities.find(
          (entity) => entity.id === id && entity.kind === "card",
        );
        const current = existing ? readCardDefinition(existing) : definitions[id];
        if (!current) continue;
        const components = {
          cost: current.cost,
          attack: current.attack,
          health: current.health,
          text: current.text,
          artAssetId,
          kind: current.kind ?? "unit",
          keywords: current.keywords ?? [],
          rarity: current.rarity ?? "common",
          faction: current.faction ?? "",
          set: current.set ?? "",
          ...(current.spell ? { spell: current.spell } : {}),
        };
        if (existing) {
          existing.components[TCG_CARD_COMPONENT] = components;
        } else {
          draft.entities.push({
            id,
            kind: "card",
            name: current.name,
            tags: [],
            components: { [TCG_CARD_COMPONENT]: components },
          });
        }
      }
    }, "tcg-bulk:art");
  };

  const bulkSet = (set: string) => {
    if (selected.size === 0) return;
    onUpdate((draft) => {
      for (const id of selected) {
        const existing = draft.entities.find(
          (entity) => entity.id === id && entity.kind === "card",
        );
        const current = existing ? readCardDefinition(existing) : definitions[id];
        if (!current) continue;
        const components = {
          cost: current.cost,
          attack: current.attack,
          health: current.health,
          text: current.text,
          artAssetId: current.artAssetId ?? null,
          kind: current.kind ?? "unit",
          keywords: current.keywords ?? [],
          rarity: current.rarity ?? "common",
          faction: current.faction ?? "",
          set,
          ...(current.spell ? { spell: current.spell } : {}),
        };
        if (existing) {
          existing.components[TCG_CARD_COMPONENT] = components;
        } else {
          draft.entities.push({
            id,
            kind: "card",
            name: current.name,
            tags: [],
            components: { [TCG_CARD_COMPONENT]: components },
          });
        }
      }
    }, "tcg-bulk:set");
  };

  const bulkDelete = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (!(await confirmAction(`${ids.length}개 카드를 삭제/기본값으로 되돌릴까요?`))) {
      return;
    }
    const customIds = ids.filter((id) => STARTER_CARDS[id] === undefined);
    onUpdate((draft) => {
      draft.entities = draft.entities.filter(
        (entity) => !(entity.kind === "card" && ids.includes(entity.id)),
      );
      draft.settings.kits.tcg.playerDeck = draft.settings.kits.tcg.playerDeck.filter(
        (id) => !customIds.includes(id),
      );
    }, "tcg-bulk:delete");
    setSelected(new Set());
  };

  const cards = Object.values(definitions).sort(
    (left, right) => left.cost - right.cost || left.name.localeCompare(right.name),
  );
  const sets = collectCardSets(definitions);
  const rarityOrder: Record<CardRarity, number> = {
    common: 0,
    uncommon: 1,
    rare: 2,
    legendary: 3,
  };
  const visibleCards = cards
    .filter((definition) => {
      if (kindFilter !== "all" && (definition.kind ?? "unit") !== kindFilter) {
        return false;
      }
      if (setFilter !== "all" && (definition.set?.trim() || DEFAULT_CARD_SET) !== setFilter) {
        return false;
      }
      const needle = filterText.trim().toLowerCase();
      if (!needle) return true;
      return (
        definition.name.toLowerCase().includes(needle) ||
        definition.id.toLowerCase().includes(needle) ||
        (definition.faction ?? "").toLowerCase().includes(needle)
      );
    })
    .sort((left, right) => {
      if (sortBy === "name") return left.name.localeCompare(right.name);
      if (sortBy === "rarity") {
        return (
          rarityOrder[left.rarity ?? "common"] - rarityOrder[right.rarity ?? "common"] ||
          left.cost - right.cost
        );
      }
      return left.cost - right.cost || left.name.localeCompare(right.name);
    });
  const assessments = assessCards(definitions);
  const balanceCount = (verdict: BalanceVerdict) =>
    assessments.filter((card) => card.verdict === verdict).length;

  return (
    <section className="card-editor">
      <div className="deck-editor-head">
        <h4>
          카드 편집{" "}
          <span className="count">
            {visibleCards.length}/{cards.length} cards
          </span>
        </h4>
        <div className="card-editor-tools">
          <span className="balance-summary" title="스탯 합계 기준의 휴리스틱">
            과함 {balanceCount("over")} · 적정 {balanceCount("ok")} · 부족{" "}
            {balanceCount("under")}
          </span>
          <button type="button" className="toolbar-button" onClick={createCard}>
            새 카드
          </button>
        </div>
      </div>

      <div className="card-set-summary">
        <span className="card-note">컬렉션</span>
        <button
          type="button"
          className={`search-scope${setFilter === "all" ? " active" : ""}`}
          onClick={() => setSetFilter("all")}
        >
          전체 {cards.length}
        </button>
        {sets.map((set) => (
          <button
            key={set.name}
            type="button"
            className={`search-scope${setFilter === set.name ? " active" : ""}`}
            onClick={() => setSetFilter(set.name)}
          >
            {set.name} {set.count}
          </button>
        ))}
      </div>

      {selected.size > 0 && (
        <div className="bulk-bar">
          <strong>{selected.size}개 선택</strong>
          <button type="button" className="ghost-button" onClick={() => bulkAdjust("cost", -1)}>
            비용 -1
          </button>
          <button type="button" className="ghost-button" onClick={() => bulkAdjust("cost", 1)}>
            비용 +1
          </button>
          <button
            type="button"
            className="ghost-button"
            onClick={() => bulkAdjust("attack", -1)}
          >
            공격 -1
          </button>
          <button
            type="button"
            className="ghost-button"
            onClick={() => bulkAdjust("attack", 1)}
          >
            공격 +1
          </button>
          <button
            type="button"
            className="ghost-button"
            onClick={() => bulkAdjust("health", -1)}
          >
            체력 -1
          </button>
          <button
            type="button"
            className="ghost-button"
            onClick={() => bulkAdjust("health", 1)}
          >
            체력 +1
          </button>
          <select
            className="select-input bulk-art"
            value=""
            onChange={(event) => bulkArt(event.target.value || null)}
          >
            <option value="">아트 일괄…</option>
            {imageAssets.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.id}
              </option>
            ))}
          </select>
          <select
            className="select-input bulk-set"
            aria-label="세트 일괄 지정"
            value=""
            onChange={(event) => bulkSet(event.target.value)}
          >
            <option value="">세트 일괄…</option>
            <option value={DEFAULT_CARD_SET}>기본</option>
            {sets
              .filter((set) => set.name !== DEFAULT_CARD_SET)
              .map((set) => (
                <option key={set.name} value={set.name}>
                  {set.name}
                </option>
              ))}
          </select>
          <button type="button" className="ghost-button" onClick={() => void bulkDelete()}>
            삭제/기본값
          </button>
          <button type="button" className="ghost-button" onClick={() => setSelected(new Set())}>
            해제
          </button>
        </div>
      )}

      <div className="card-editor-filters">
        <input
          className="text-input"
          aria-label="카드 검색"
          placeholder="카드 검색"
          value={filterText}
          onChange={(event) => setFilterText(event.target.value)}
        />
        <select
          className="select-input"
          aria-label="카드 종류"
          value={kindFilter}
          onChange={(event) => setKindFilter(event.target.value as "all" | CardKind)}
        >
          <option value="all">전체 종류</option>
          <option value="unit">유닛</option>
          <option value="spell">주문</option>
        </select>
        <select
          className="select-input"
          aria-label="카드 세트"
          value={setFilter}
          onChange={(event) => setSetFilter(event.target.value)}
        >
          <option value="all">전체 세트</option>
          {sets.map((set) => (
            <option key={set.name} value={set.name}>
              {set.name} ({set.count})
            </option>
          ))}
        </select>
        <select
          className="select-input"
          aria-label="카드 정렬"
          value={sortBy}
          onChange={(event) => setSortBy(event.target.value as "cost" | "name" | "rarity")}
        >
          <option value="cost">비용순</option>
          <option value="name">이름순</option>
          <option value="rarity">희귀도순</option>
        </select>
      </div>

      <div className="card-editor-list">
        {visibleCards.length === 0 && <p className="card-note">조건에 맞는 카드가 없습니다.</p>}
        {visibleCards.map((definition) => {
          const custom = isCustomCard(project, definition.id);
          const builtIn = STARTER_CARDS[definition.id] !== undefined;
          const count = deck.filter((id) => id === definition.id).length;
          const balance = assessCard(definition);
          const balanceLabel =
            balance.verdict === "over" ? "과함" : balance.verdict === "under" ? "부족" : "적정";
          return (
            <div key={definition.id} className="card-editor-row">
              <div className="card-editor-main">
                <input
                  key={`${definition.id}:name`}
                  className="text-input card-name-input"
                  defaultValue={definition.name}
                  maxLength={60}
                  title="카드 이름 (포커스를 벗어나면 저장)"
                  onBlur={(event) => {
                    const name = event.target.value.trim();
                    if (name && name !== definition.name) {
                      upsert({ ...definition, name });
                    } else {
                      event.target.value = definition.name;
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
                <div className="card-meta-row">
                  <select
                    className="select-input"
                    aria-label={`${definition.name} 종류`}
                    value={definition.kind ?? "unit"}
                    onChange={(event) => {
                      const kind = event.target.value as CardKind;
                      upsert({
                        ...definition,
                        kind,
                        spell:
                          kind === "spell"
                            ? (definition.spell ?? { kind: "damage", amount: 1 })
                            : undefined,
                      });
                    }}
                  >
                    <option value="unit">유닛</option>
                    <option value="spell">주문</option>
                  </select>
                  <select
                    className="select-input"
                    aria-label={`${definition.name} 희귀도`}
                    value={definition.rarity ?? "common"}
                    onChange={(event) =>
                      upsert({
                        ...definition,
                        rarity: event.target.value as CardRarity,
                      })
                    }
                  >
                    <option value="common">일반</option>
                    <option value="uncommon">고급</option>
                    <option value="rare">희귀</option>
                    <option value="legendary">전설</option>
                  </select>
                  <input
                    key={`${definition.id}:faction`}
                    className="text-input card-faction-input"
                    aria-label={`${definition.name} 진영`}
                    defaultValue={definition.faction ?? ""}
                    placeholder="진영"
                    onBlur={(event) =>
                      upsert({
                        ...definition,
                        faction: event.target.value.trim().slice(0, 40),
                      })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                  <input
                    key={`${definition.id}:set`}
                    className="text-input card-set-input"
                    aria-label={`${definition.name} 세트`}
                    defaultValue={definition.set ?? ""}
                    placeholder="세트"
                    onBlur={(event) =>
                      upsert({
                        ...definition,
                        set: event.target.value.trim().slice(0, 40),
                      })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                </div>
                {definition.kind === "spell" ? (
                  <div className="card-stat-inputs">
                    <label>
                      비용
                      <input
                        className="text-input"
                        type="number"
                        min={0}
                        max={10}
                        value={definition.cost}
                        onChange={(event) =>
                          upsert({
                            ...definition,
                            cost: Math.max(
                              0,
                              Math.min(10, Math.round(Number(event.target.value) || 0)),
                            ),
                          })
                        }
                      />
                    </label>
                    <label>
                      효과
                      <select
                        className="select-input"
                        value={(definition.spell ?? { kind: "damage" }).kind}
                        onChange={(event) =>
                          upsert({
                            ...definition,
                            kind: "spell",
                            spell: {
                              kind: event.target.value as SpellEffectKind,
                              amount: definition.spell?.amount ?? 1,
                            },
                          })
                        }
                      >
                        <option value="damage">피해</option>
                        <option value="heal">회복</option>
                        <option value="draw">드로우</option>
                      </select>
                    </label>
                    <label>
                      수치
                      <input
                        className="text-input"
                        type="number"
                        min={1}
                        max={20}
                        value={definition.spell?.amount ?? 1}
                        onChange={(event) =>
                          upsert({
                            ...definition,
                            kind: "spell",
                            spell: {
                              kind: definition.spell?.kind ?? "damage",
                              amount: Math.max(
                                1,
                                Math.min(20, Math.round(Number(event.target.value) || 1)),
                              ),
                            },
                          })
                        }
                      />
                    </label>
                  </div>
                ) : (
                  <>
                    <div className="card-stat-inputs">
                      <label>
                        비용
                        <input
                          className="text-input"
                          type="number"
                          min={0}
                          max={10}
                          value={definition.cost}
                          onChange={(event) =>
                            upsert({
                              ...definition,
                              cost: Math.max(
                                0,
                                Math.min(10, Math.round(Number(event.target.value) || 0)),
                              ),
                            })
                          }
                        />
                      </label>
                      <label>
                        공격
                        <input
                          className="text-input"
                          type="number"
                          min={0}
                          max={20}
                          value={definition.attack}
                          onChange={(event) =>
                            upsert({
                              ...definition,
                              attack: Math.max(
                                0,
                                Math.min(20, Math.round(Number(event.target.value) || 0)),
                              ),
                            })
                          }
                        />
                      </label>
                      <label>
                        체력
                        <input
                          className="text-input"
                          type="number"
                          min={1}
                          max={30}
                          value={definition.health}
                          onChange={(event) =>
                            upsert({
                              ...definition,
                              health: Math.max(
                                1,
                                Math.min(30, Math.round(Number(event.target.value) || 1)),
                              ),
                            })
                          }
                        />
                      </label>
                    </div>
                    <div className="card-keyword-row">
                      {(["taunt", "rush"] as CardKeyword[]).map((keyword) => (
                        <label key={keyword}>
                          <input
                            type="checkbox"
                            checked={(definition.keywords ?? []).includes(keyword)}
                            onChange={(event) => {
                              const current = definition.keywords ?? [];
                              upsert({
                                ...definition,
                                keywords: event.target.checked
                                  ? [...current, keyword]
                                  : current.filter((entry) => entry !== keyword),
                              });
                            }}
                          />
                          {keyword === "taunt" ? "도발" : "돌진"}
                        </label>
                      ))}
                    </div>
                  </>
                )}
                <input
                  className="text-input card-text-input"
                  value={definition.text}
                  maxLength={200}
                  placeholder="카드 설명"
                  onChange={(event) => upsert({ ...definition, text: event.target.value })}
                />
                <div className="card-art-row">
                  <CardArt
                    root={root}
                    logicalPath={
                      definition.artAssetId
                        ? assetById.get(definition.artAssetId)?.logicalPath
                        : null
                    }
                    className="card-art-thumb"
                  />
                  <select
                    className="select-input"
                    value={definition.artAssetId ?? ""}
                    onChange={(event) =>
                      upsert({
                        ...definition,
                        artAssetId: event.target.value || null,
                      })
                    }
                  >
                    <option value="">아트 없음</option>
                    {imageAssets.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.id}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="card-editor-actions">
                <input
                  type="checkbox"
                  aria-label={`${definition.name} 선택`}
                  checked={selected.has(definition.id)}
                  onChange={() => toggleSelected(definition.id)}
                />
                <span className="tag">{builtIn ? "기본" : "커스텀"}</span>
                <span
                  className={`balance-badge ${balance.verdict}`}
                  title={balance.notes.join(" ") || "스탯 합계가 비용대비 적정합니다."}
                >
                  {balanceLabel}
                </span>
                <div className="deck-stepper">
                  <button
                    type="button"
                    className="icon-button"
                    disabled={count === 0 || deck.length <= 5}
                    onClick={() => changeDeck(definition.id, -1)}
                  >
                    −
                  </button>
                  <code>{count}</code>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => changeDeck(definition.id, 1)}
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() =>
                    upsert({
                      ...definition,
                      id: nextCardId(project),
                      name: `${definition.name} 복사`,
                    })
                  }
                >
                  복제
                </button>
                {custom && (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => void removeCard(definition)}
                  >
                    {builtIn ? "기본값" : "삭제"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="inspector-hint">
        카드 정의는 프로젝트의 `card` 엔티티로 저장됩니다. 변경 사항은 새 게임부터 적용되며,
        기본 카드를 수정하면 이 프로젝트에만 덮어쓰기가 생성됩니다.
      </p>
    </section>
  );
}
