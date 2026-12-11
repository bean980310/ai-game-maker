import type { Entity, FlowNode } from "@aigm/schema";
import { z } from "zod";
import { VN_COMPONENT, type VnBackgroundView, type VnSpriteView } from "./types";

const HexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "expected a #rrggbb color")
  .default("#8fb8ff");

export const VnBackgroundComponentSchema = z.object({
  color: HexColor,
  description: z.string().optional(),
  imageAssetId: z.string().optional(),
  musicAssetId: z.string().optional(),
});

export const VnSpriteComponentSchema = z.object({
  color: HexColor,
  expression: z.string().default("neutral"),
  voice: z.string().optional(),
  imageAssetId: z.string().optional(),
});

export const VnLineDataSchema = z.object({
  speaker: z.string().optional(),
  text: z.string().default(""),
  background: z.string().optional(),
  sprites: z.array(z.string()).optional(),
  prompt: z.string().optional(),
  voiceAssetId: z.string().optional(),
  sfxAssetId: z.string().optional(),
});

export type VnLineData = z.infer<typeof VnLineDataSchema>;

const DEFAULT_BACKGROUND = "#101820";

export function readBackground(entity: Entity | undefined): VnBackgroundView | null {
  if (!entity) return null;
  const parsed = VnBackgroundComponentSchema.safeParse(
    entity.components[VN_COMPONENT.background],
  );
  return {
    entityId: entity.id,
    label: entity.name,
    color: parsed.success ? parsed.data.color : DEFAULT_BACKGROUND,
    imageAssetId: parsed.success ? (parsed.data.imageAssetId ?? null) : null,
    musicAssetId: parsed.success ? (parsed.data.musicAssetId ?? null) : null,
  };
}

export function readSprite(entity: Entity, speaking: boolean): VnSpriteView | null {
  if (entity.kind !== "character") return null;
  const parsed = VnSpriteComponentSchema.safeParse(entity.components[VN_COMPONENT.sprite]);
  if (!parsed.success) return null;
  return {
    entityId: entity.id,
    name: entity.name,
    color: parsed.data.color,
    expression: parsed.data.expression,
    speaking,
    imageAssetId: parsed.data.imageAssetId ?? null,
  };
}

export function readLineData(node: FlowNode | undefined): VnLineData {
  if (!node) return { text: "" };
  const parsed = VnLineDataSchema.safeParse(node.data);
  return parsed.success ? parsed.data : { text: "" };
}
