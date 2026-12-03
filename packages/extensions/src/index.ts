/** Version of the code-level extension contract. */
export const EXTENSION_API_VERSION = 1;

export interface KitExtension {
  id: string;
  /** Short label used by tabs and menus. */
  name: string;
  version: string;
  description: string;
  genre: string;
  /** Entity kinds contributed by the kit. */
  entityKinds: string[];
  /** Component keys contributed by the kit. */
  componentKeys: string[];
  /** Studio/export capabilities advertised by the kit. */
  capabilities: string[];
}

export const EXTENSIONS: readonly KitExtension[] = [
  {
    id: "vn",
    name: "VN",
    version: "0.1.0",
    description: "비주얼 노벨 라인/선택지/오디오/익스포트",
    genre: "vn",
    entityKinds: ["scene", "character", "prop"],
    componentKeys: ["vn.background", "vn.sprite", "vn.prop"],
    capabilities: ["lines", "choices", "audio", "export"],
  },
  {
    id: "tcg",
    name: "TCG",
    version: "0.1.0",
    description: "카드 정의/덱/매치/밸런스 시뮬레이션",
    genre: "tcg",
    entityKinds: ["card"],
    componentKeys: ["tcg.card"],
    capabilities: ["deck", "match", "simulation", "art"],
  },
  {
    id: "trpg",
    name: "TRPG",
    version: "0.1.0",
    description: "캠페인 장면/NPC/판정/세션 저장",
    genre: "trpg",
    entityKinds: ["trpg.scene", "trpg.npc", "trpg.session"],
    componentKeys: ["trpg.scene", "trpg.npc", "trpg.session"],
    capabilities: ["campaign", "rolls", "sessions"],
  },
  {
    id: "rpg",
    name: "RPG",
    version: "0.1.0",
    description: "전투/인벤토리/레벨업/세션 저장",
    genre: "rpg",
    entityKinds: ["rpg.session"],
    componentKeys: ["rpg.session"],
    capabilities: ["battle", "inventory", "sessions"],
  },
];

export function listExtensions(): readonly KitExtension[] {
  return EXTENSIONS;
}

export function getExtension(id: string): KitExtension | undefined {
  return EXTENSIONS.find((extension) => extension.id === id);
}

export function extensionForEntityKind(kind: string): KitExtension | undefined {
  return EXTENSIONS.find((extension) => extension.entityKinds.includes(kind));
}

export * from "./validate";
