import { z } from "zod";
import type {
  VisualBriefPlan,
  VisualBriefReferenceImage,
  VisualBriefReferenceRole,
  WorkflowVisualBriefMetadata,
} from "./visual-brief-types";

export const VISUAL_BRIEF_MAX_PROMPT_LENGTH = 8000;
const VISUAL_BRIEF_MAX_IMAGE_URL_LENGTH = 8 * 1024 * 1024;
const MAX_VISUAL_BRIEF_REFERENCES = 8;
const MAX_ARRAY_ITEMS = 16;

const VISUAL_BRIEF_REFERENCE_ROLES = [
  "product_reference",
  "layout_reference",
  "scene_reference",
  "style_reference",
  "position_marker_reference",
  "edit_target",
] as const satisfies readonly VisualBriefReferenceRole[];

const visualBriefReferenceRoleSchema = z.enum(VISUAL_BRIEF_REFERENCE_ROLES);

const visualBriefStringArraySchema = z.preprocess(
  (value) => (Array.isArray(value) ? value : []),
  z.array(z.string().trim().min(1).max(240)).max(MAX_ARRAY_ITEMS)
);

function truncateText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return value.slice(0, maxLength).trimEnd();
}

export function clampVisualBriefPrompt(value: string) {
  return truncateText(value.trim(), VISUAL_BRIEF_MAX_PROMPT_LENGTH);
}

export function isBlobVisualBriefImageUrl(value: unknown) {
  return typeof value === "string" && value.trim().toLowerCase().startsWith("blob:");
}

export const visualBriefReferenceImageSchema = z.object({
  nodeId: z.string().trim().min(1).max(200),
  order: z.number().int().min(1).max(MAX_VISUAL_BRIEF_REFERENCES),
  label: z.string().trim().min(1).max(40),
  imageUrl: z.string().trim().min(1).max(VISUAL_BRIEF_MAX_IMAGE_URL_LENGTH).refine((value) => !isBlobVisualBriefImageUrl(value), {
    message: "Visual brief reference imageUrl must not be a blob: URL.",
  }),
});

const visualBriefReferenceRolePlanSchema = z.object({
  imageId: z.string().trim().min(1).max(80),
  nodeId: z.string().trim().min(1).max(200),
  order: z.number().int().min(1).max(MAX_VISUAL_BRIEF_REFERENCES),
  role: visualBriefReferenceRoleSchema,
  roleDescription: z.string().trim().min(1).max(500),
  mustPreserve: visualBriefStringArraySchema.default([]),
  mustNotCopy: visualBriefStringArraySchema.default([]),
});

const visualBriefCorrectionMetadataSchema = z.object({
  correctionOf: z.string().trim().min(1).max(200),
  userFeedback: z.string().trim().min(1).max(2000),
  baseFinalImagePrompt: z.string().trim().min(1).max(VISUAL_BRIEF_MAX_PROMPT_LENGTH * 2).transform(clampVisualBriefPrompt),
  strengthenedPrompt: z.string().trim().min(1).max(VISUAL_BRIEF_MAX_PROMPT_LENGTH * 2).transform(clampVisualBriefPrompt),
  sourceReferenceNodeIds: z.array(z.string().trim().min(1).max(200)).max(MAX_VISUAL_BRIEF_REFERENCES),
  createdAt: z.string().trim().min(1).max(80),
  internalExecutionNotes: visualBriefStringArraySchema.default([]).optional(),
});

export const visualBriefPlanSchema = z
  .object({
    intent: z.enum([
      "generate_image",
      "layout_transfer",
      "scene_transfer",
      "style_transfer",
      "add_elements",
      "remove_elements",
    ]),
    referenceRoles: z.preprocess(
      (value) => (Array.isArray(value) ? value : []),
      z.array(visualBriefReferenceRolePlanSchema).max(MAX_VISUAL_BRIEF_REFERENCES)
    ),
    mustPreserve: visualBriefStringArraySchema.default([]),
    mustChange: visualBriefStringArraySchema.default([]),
    compositionRequirements: visualBriefStringArraySchema.default([]),
    sceneRequirements: visualBriefStringArraySchema.default([]),
    styleRequirements: visualBriefStringArraySchema.default([]),
    negativeConstraints: visualBriefStringArraySchema.default([]),
    finalImagePrompt: z.string().trim().min(1).max(VISUAL_BRIEF_MAX_PROMPT_LENGTH * 2).transform(clampVisualBriefPrompt),
  })
  .transform((plan) => ({
    ...plan,
    referenceRoles: [...plan.referenceRoles].sort((left, right) => left.order - right.order),
  }));

export const workflowVisualBriefMetadataSchema = z.object({
  route: z.literal("text_to_image").optional(),
  taskId: z.string().trim().min(1).max(200).optional(),
  parentTaskId: z.string().trim().min(1).max(200).optional(),
  originalUserMessage: z.string().trim().min(1).max(2000),
  finalImagePrompt: z.string().trim().min(1).max(VISUAL_BRIEF_MAX_PROMPT_LENGTH * 2).transform(clampVisualBriefPrompt),
  referenceRoles: z.array(visualBriefReferenceRolePlanSchema).max(MAX_VISUAL_BRIEF_REFERENCES),
  mustPreserve: visualBriefStringArraySchema.default([]),
  mustChange: visualBriefStringArraySchema.default([]),
  negativeConstraints: visualBriefStringArraySchema.default([]),
  sourceReferenceNodeIds: z.array(z.string().trim().min(1).max(200)).max(MAX_VISUAL_BRIEF_REFERENCES),
  createdAt: z.string().trim().min(1).max(80),
  correction: visualBriefCorrectionMetadataSchema.optional(),
});

export function parseVisualBriefReferenceImages(value: unknown): VisualBriefReferenceImage[] {
  return z
    .array(visualBriefReferenceImageSchema)
    .max(MAX_VISUAL_BRIEF_REFERENCES)
    .parse(value)
    .sort((left, right) => left.order - right.order);
}

export function parseVisualBriefPlan(value: unknown): VisualBriefPlan {
  return visualBriefPlanSchema.parse(value);
}

export function parseWorkflowVisualBriefMetadata(value: unknown): WorkflowVisualBriefMetadata {
  return workflowVisualBriefMetadataSchema.parse(value);
}
