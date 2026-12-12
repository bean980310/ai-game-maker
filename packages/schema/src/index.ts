import { z } from "zod";

/**
 * Single source of truth for the project document schema.
 *
 * The project is stored as a directory (see `@aigm/project`):
 *
 *   project.json        -> meta + settings
 *   entities/<id>.json  -> Entity
 *   flows/<id>.json     -> Flow
 *   assets/manifest.json-> Asset[]
 *
 * Genre-specific components are untyped `Record<string, unknown>` at this
 * layer; genre kits (VN, TCG, TRPG, RPG) register their own validators on top.
 */
export const SCHEMA_VERSION = 2;

/** Entity/flow ids double as file names, so they must be file-safe. */
export const IdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    "id must start with a letter or digit and contain only [a-zA-Z0-9._-]",
  );

export const ProjectMetaSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(200),
  description: z.string().max(4000).default(""),
  schemaVersion: z.literal(SCHEMA_VERSION),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  defaultLocale: z.string().min(2).default("ko"),
  /** App version that last wrote the project; used by diagnostics. */
  appVersion: z.string().max(40).default(""),
});

export type ProjectMeta = z.infer<typeof ProjectMetaSchema>;

export const GenreSchema = z.enum(["vn", "trpg", "tcg", "rpg", "custom"]);
export type Genre = z.infer<typeof GenreSchema>;

export const ResolutionSchema = z.object({
  width: z.number().int().positive().default(1920),
  height: z.number().int().positive().default(1080),
});

export const AudioSettingsSchema = z.object({
  master: z.number().min(0).max(1).default(0.8),
  bgm: z.number().min(0).max(1).default(0.5),
  voice: z.number().min(0).max(1).default(1),
  sfx: z.number().min(0).max(1).default(0.8),
  /** BGM multiplier while voice/SFX is playing (1 = no ducking). */
  duck: z.number().min(0).max(1).default(0.35),
});

export const DEFAULT_AUDIO_SETTINGS = {
  master: 0.8,
  bgm: 0.5,
  voice: 1,
  sfx: 0.8,
  duck: 0.35,
};

export const TCG_DECK_DEFAULT = [
  "scout",
  "scout",
  "scout",
  "scout",
  "guard",
  "guard",
  "guard",
  "striker",
  "striker",
  "titan",
];

export const TcgSettingsSchema = z.object({
  playerDeck: z.array(z.string().min(1)).default([...TCG_DECK_DEFAULT]),
  sideboard: z.array(z.string().min(1)).default([]),
});

export const DEFAULT_TCG_SETTINGS = {
  playerDeck: [...TCG_DECK_DEFAULT],
  sideboard: [] as string[],
};

/** Inclusive win-rate band (percent) used to judge an RPG enemy's tier. */
export const DifficultyRangeSchema = z.object({
  min: z.number().min(0).max(100).default(0),
  max: z.number().min(0).max(100).default(100),
});

export const RpgDifficultyTargetsSchema = z.object({
  easy: DifficultyRangeSchema.default({ min: 80, max: 100 }),
  normal: DifficultyRangeSchema.default({ min: 50, max: 80 }),
  hard: DifficultyRangeSchema.default({ min: 20, max: 50 }),
  boss: DifficultyRangeSchema.default({ min: 0, max: 20 }),
});

export const DEFAULT_RPG_DIFFICULTY_TARGETS = {
  easy: { min: 80, max: 100 },
  normal: { min: 50, max: 80 },
  hard: { min: 20, max: 50 },
  boss: { min: 0, max: 20 },
};

export const RpgSettingsSchema = z.object({
  difficultyTargets: RpgDifficultyTargetsSchema.default(DEFAULT_RPG_DIFFICULTY_TARGETS),
});

export const DEFAULT_RPG_SETTINGS = {
  difficultyTargets: DEFAULT_RPG_DIFFICULTY_TARGETS,
};

export const VnSettingsSchema = z.object({
  /** Typewriter speed in characters per second; 0 renders instantly. */
  textSpeed: z.number().min(0).max(200).default(40),
});

export const DEFAULT_VN_SETTINGS = { textSpeed: 40 };

export const KitSettingsSchema = z.object({
  tcg: TcgSettingsSchema.default(DEFAULT_TCG_SETTINGS),
  rpg: RpgSettingsSchema.default(DEFAULT_RPG_SETTINGS),
  vn: VnSettingsSchema.default(DEFAULT_VN_SETTINGS),
});

export const DEFAULT_KIT_SETTINGS = {
  tcg: DEFAULT_TCG_SETTINGS,
  rpg: DEFAULT_RPG_SETTINGS,
  vn: DEFAULT_VN_SETTINGS,
};

export const ProjectSettingsSchema = z.object({
  genre: GenreSchema.default("custom"),
  resolution: ResolutionSchema.default({ width: 1920, height: 1080 }),
  audio: AudioSettingsSchema.default(DEFAULT_AUDIO_SETTINGS),
  kits: KitSettingsSchema.default(DEFAULT_KIT_SETTINGS),
});

export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = {
  genre: "custom",
  resolution: { width: 1920, height: 1080 },
  audio: DEFAULT_AUDIO_SETTINGS,
  kits: DEFAULT_KIT_SETTINGS,
};

export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

export const EntitySchema = z.object({
  id: IdSchema,
  kind: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  tags: z.array(z.string()).default([]),
  components: z.record(z.string(), z.unknown()).default({}),
});

export type Entity = z.infer<typeof EntitySchema>;

export const FlowNodeSchema = z.object({
  id: IdSchema,
  type: z.string().min(1).max(64),
  label: z.string().max(200).optional(),
  data: z.record(z.string(), z.unknown()).default({}),
});

export type FlowNode = z.infer<typeof FlowNodeSchema>;

export const FlowEdgeSchema = z.object({
  id: IdSchema,
  from: IdSchema,
  to: IdSchema,
  label: z.string().max(200).optional(),
});

export type FlowEdge = z.infer<typeof FlowEdgeSchema>;

export const FlowSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(200),
  entryNodeId: IdSchema.optional(),
  nodes: z.array(FlowNodeSchema).default([]),
  edges: z.array(FlowEdgeSchema).default([]),
});

export type Flow = z.infer<typeof FlowSchema>;

export const AssetKindSchema = z.enum(["image", "voice", "music", "sfx", "font", "other"]);

export type AssetKind = z.infer<typeof AssetKindSchema>;

/** Reproducibility metadata for generated assets. */
export const ProvenanceSchema = z.object({
  provider: z.string().optional(),
  model: z.string().optional(),
  prompt: z.string().optional(),
  seed: z.number().int().optional(),
  workflowHash: z.string().optional(),
  license: z.string().optional(),
});

export type Provenance = z.infer<typeof ProvenanceSchema>;

export const AssetSchema = z.object({
  id: IdSchema,
  kind: AssetKindSchema,
  /** Path relative to the project root, e.g. `assets/images/hero.png`. */
  logicalPath: z.string().min(1).max(1024),
  /** blake3 hex digest once the bytes are in the content-addressed store. */
  hash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  bytes: z.number().int().nonnegative().optional(),
  tags: z.array(z.string()).default([]),
  provenance: ProvenanceSchema.optional(),
});

export type Asset = z.infer<typeof AssetSchema>;

export const ProjectSchema = z.object({
  meta: ProjectMetaSchema,
  settings: ProjectSettingsSchema.default(DEFAULT_PROJECT_SETTINGS),
  entities: z.array(EntitySchema).default([]),
  flows: z.array(FlowSchema).default([]),
  assets: z.array(AssetSchema).default([]),
});

export type Project = z.infer<typeof ProjectSchema>;

/** Shape written to `project.json` (meta + settings only). */
export const ProjectManifestSchema = z.object({
  meta: ProjectMetaSchema,
  settings: ProjectSettingsSchema,
});

export type ProjectManifest = z.infer<typeof ProjectManifestSchema>;

/* -------------------------------------------------------------------------- */
/* AI script patches                                                           */
/* -------------------------------------------------------------------------- */

export const ScriptEntitySchema = z.object({
  id: IdSchema,
  kind: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  tags: z.array(z.string()).default([]),
  components: z.record(z.string(), z.unknown()).default({}),
});

export type ScriptEntity = z.infer<typeof ScriptEntitySchema>;

export const ScriptNodeSchema = z.object({
  id: IdSchema,
  type: z.string().min(1).max(64),
  label: z.string().max(200).nullish(),
  data: z.record(z.string(), z.unknown()).default({}),
});

export type ScriptNode = z.infer<typeof ScriptNodeSchema>;

export const ScriptEdgeSchema = z.object({
  id: IdSchema,
  from: IdSchema,
  to: IdSchema,
  label: z.string().max(200).nullish(),
});

export type ScriptEdge = z.infer<typeof ScriptEdgeSchema>;

export const ScriptFlowSchema = z
  .object({
    idHint: IdSchema.default("flow-ai"),
    name: z.string().min(1).max(200),
    entryNodeId: IdSchema,
    nodes: z.array(ScriptNodeSchema).min(1),
    edges: z.array(ScriptEdgeSchema).default([]),
  })
  .superRefine((flow, ctx) => {
    const ids = new Set(flow.nodes.map((node) => node.id));
    if (ids.size !== flow.nodes.length) {
      ctx.addIssue({
        code: "custom",
        message: "flow contains duplicate node ids",
        path: ["nodes"],
      });
    }
    if (!ids.has(flow.entryNodeId)) {
      ctx.addIssue({
        code: "custom",
        message: "entryNodeId does not reference a node",
        path: ["entryNodeId"],
      });
    }
    flow.edges.forEach((edge, index) => {
      if (!ids.has(edge.from)) {
        ctx.addIssue({
          code: "custom",
          message: `edge ${edge.id} has an unknown source ${edge.from}`,
          path: ["edges", index, "from"],
        });
      }
      if (!ids.has(edge.to)) {
        ctx.addIssue({
          code: "custom",
          message: `edge ${edge.id} has an unknown target ${edge.to}`,
          path: ["edges", index, "to"],
        });
      }
    });
  });

export type ScriptFlow = z.infer<typeof ScriptFlowSchema>;

export const ScriptPatchSchema = z.object({
  summary: z.string().min(1).max(500),
  locale: z.string().min(2).max(16).default("ko"),
  entities: z.array(ScriptEntitySchema).default([]),
  flow: ScriptFlowSchema,
});

export type ScriptPatch = z.infer<typeof ScriptPatchSchema>;

export const ScriptResponseSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  patch: ScriptPatchSchema,
});

export type ScriptResponse = z.infer<typeof ScriptResponseSchema>;
