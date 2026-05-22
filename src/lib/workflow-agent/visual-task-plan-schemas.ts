import { z } from "zod";
import type { VisualTaskContextPack } from "./visual-task-context-pack";

export type VisualTaskPlanType =
  | "new_visual_generation"
  | "reference_style_generation"
  | "current_image_delta"
  | "correction"
  | "normal_chat"
  | "clarification_needed";

export type VisualTaskPlanReferenceRole =
  | "base_image"
  | "product_identity"
  | "style_reference"
  | "layout_reference"
  | "material_reference"
  | "background_reference"
  | "ignore";

export type VisualTaskPlan = {
  taskType: VisualTaskPlanType;
  baseImage?: {
    imageId: string;
    nodeId?: string;
    label?: string;
    reason: string;
  };
  references: Array<{
    imageId: string;
    nodeId?: string;
    label?: string;
    role: VisualTaskPlanReferenceRole;
    reason: string;
  }>;
  userIntentSummary: string;
  changeInstructions: string[];
  preserveInstructions: string[];
  textPolicy: {
    preserveExistingText: boolean;
    allowPosterText: boolean;
    doNotCopyReferenceText: boolean;
    avoidGarbledText: boolean;
    userRequestedNoText: boolean;
  };
  finalImagePrompt: string;
  userVisibleSummary: string;
  confidence: number;
  clarificationQuestion?: string;
};

const forbiddenExecutionKeys = new Set(["steps", "patches", "toolCalls", "tool_calls"]);

const visualTaskPlanImageSchema = z
  .object({
    imageId: z.string().trim().min(1).max(240),
    nodeId: z.string().trim().min(1).max(240).optional(),
    label: z.string().trim().min(1).max(80).optional(),
    reason: z.string().trim().min(1).max(800).default("Referenced by the visual task plan."),
  })
  .strict();

const visualTaskPlanReferenceSchema = z
  .object({
    imageId: z.string().trim().min(1).max(240),
    nodeId: z.string().trim().min(1).max(240).optional(),
    label: z.string().trim().min(1).max(80).optional(),
    role: z.enum([
      "base_image",
      "product_identity",
      "style_reference",
      "layout_reference",
      "material_reference",
      "background_reference",
      "ignore",
    ]),
    reason: z.string().trim().min(1).max(800).default("Referenced by the visual task plan."),
  })
  .strict();

function normalizeStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, 16);
}

function normalizeConfidence(value: unknown) {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(Math.max(numeric, 0), 1);
}

function normalizeTextSignal(value: string | undefined) {
  return (value ?? "").replace(/\s+/g, "").toLowerCase();
}

function getRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function normalizeOptionalString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeVisualTaskPlanImage(value: unknown) {
  const record = getRecord(value);
  if (!record) return undefined;
  const imageId =
    normalizeOptionalString(record.imageId) ??
    normalizeOptionalString(record.id) ??
    normalizeOptionalString(record.nodeId) ??
    normalizeOptionalString(record.label);
  if (!imageId) return undefined;

  return {
    imageId,
    ...(normalizeOptionalString(record.nodeId) ? { nodeId: normalizeOptionalString(record.nodeId) } : {}),
    ...(normalizeOptionalString(record.label) ? { label: normalizeOptionalString(record.label) } : {}),
    reason: normalizeOptionalString(record.reason) ?? "Referenced by the visual task plan.",
  };
}

function normalizeVisualTaskPlanReferenceRole(value: unknown): VisualTaskPlanReferenceRole {
  const normalized = normalizeOptionalString(value)?.toLowerCase().replace(/[\s-]+/g, "_");
  if (
    normalized === "base_image" ||
    normalized === "product_identity" ||
    normalized === "style_reference" ||
    normalized === "layout_reference" ||
    normalized === "material_reference" ||
    normalized === "background_reference" ||
    normalized === "ignore"
  ) {
    return normalized;
  }
  if (normalized === "base" || normalized === "current_image" || normalized === "edit_target") return "base_image";
  if (normalized === "product" || normalized === "product_reference") return "product_identity";
  if (normalized === "style") return "style_reference";
  if (normalized === "layout") return "layout_reference";
  if (normalized === "material") return "material_reference";
  if (normalized === "background" || normalized === "scene_reference") return "background_reference";
  return "style_reference";
}

function normalizeVisualTaskPlanReference(value: unknown) {
  const image = normalizeVisualTaskPlanImage(value);
  const record = getRecord(value);
  if (!image || !record) return undefined;
  return {
    ...image,
    role: normalizeVisualTaskPlanReferenceRole(record.role),
  };
}

function userExplicitlyRequestsTextChange(message: string | undefined) {
  const normalized = normalizeTextSignal(message);
  if (!normalized) return false;

  return [
    "\u52a0\u4e00\u4e2a\u6807\u9898",
    "\u65b0\u589e\u6807\u9898",
    "\u6dfb\u52a0\u6807\u9898",
    "\u6539\u6807\u9898",
    "\u6539\u6587\u6848",
    "\u4fee\u6539\u6587\u6848",
    "\u91cd\u65b0\u8bbe\u8ba1\u6587\u6848",
    "\u52a0\u6587\u6848",
    "\u6dfb\u52a0\u6587\u6848",
    "\u52a0\u5356\u70b9",
    "\u751f\u6210\u6807\u9898",
    "\u751f\u6210\u6587\u6848",
    "addheadline",
    "addtitle",
    "changecopy",
    "rewritecopy",
    "addcopy",
  ].some((keyword) => normalized.includes(keyword));
}

function hasForbiddenExecutionKeys(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(hasForbiddenExecutionKeys);
  return Object.entries(value as Record<string, unknown>).some(
    ([key, nested]) => forbiddenExecutionKeys.has(key) || hasForbiddenExecutionKeys(nested)
  );
}

function normalizeVisualTaskPlanInput(value: unknown): unknown {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const taskType = typeof raw.taskType === "string" ? raw.taskType : "clarification_needed";
  const references = Array.isArray(raw.references)
    ? raw.references
        .map(normalizeVisualTaskPlanReference)
        .filter(
          (ref): ref is Exclude<ReturnType<typeof normalizeVisualTaskPlanReference>, undefined> => Boolean(ref)
        )
    : [];
  const baseReference = references.find((ref) => ref.role === "base_image");
  const baseImage =
    normalizeVisualTaskPlanImage(raw.baseImage) ??
    normalizeVisualTaskPlanImage(raw.base_image) ??
    normalizeVisualTaskPlanImage(raw.base) ??
    normalizeVisualTaskPlanImage(raw.currentImage) ??
    normalizeVisualTaskPlanImage(raw.targetImage) ??
    (baseReference
      ? {
          imageId: baseReference.imageId,
          ...(baseReference.nodeId ? { nodeId: baseReference.nodeId } : {}),
          ...(baseReference.label ? { label: baseReference.label } : {}),
          reason: baseReference.reason,
        }
      : undefined);
  const textPolicy = raw.textPolicy && typeof raw.textPolicy === "object"
    ? (raw.textPolicy as Record<string, unknown>)
    : {};

  return {
    taskType,
    ...(baseImage ? { baseImage } : {}),
    references,
    userIntentSummary: raw.userIntentSummary,
    changeInstructions: normalizeStringArray(raw.changeInstructions),
    preserveInstructions: normalizeStringArray(raw.preserveInstructions),
    textPolicy: {
      preserveExistingText: textPolicy.preserveExistingText === true,
      allowPosterText: textPolicy.allowPosterText !== false,
      doNotCopyReferenceText: textPolicy.doNotCopyReferenceText === true,
      avoidGarbledText: textPolicy.avoidGarbledText !== false,
      userRequestedNoText: textPolicy.userRequestedNoText === true,
    },
    finalImagePrompt: raw.finalImagePrompt,
    userVisibleSummary: raw.userVisibleSummary,
    confidence: normalizeConfidence(raw.confidence),
    clarificationQuestion: raw.clarificationQuestion,
  };
}

export const visualTaskPlanSchema = z
  .object({
    taskType: z.enum([
      "new_visual_generation",
      "reference_style_generation",
      "current_image_delta",
      "correction",
      "normal_chat",
      "clarification_needed",
    ]),
    baseImage: visualTaskPlanImageSchema.optional(),
    references: z.array(visualTaskPlanReferenceSchema).max(12).default([]),
    userIntentSummary: z.string().trim().min(1).max(1200).default("Visual task request."),
    changeInstructions: z.array(z.string().trim().min(1).max(1000)).max(16).default([]),
    preserveInstructions: z.array(z.string().trim().min(1).max(1000)).max(16).default([]),
    textPolicy: z
      .object({
        preserveExistingText: z.boolean().default(false),
        allowPosterText: z.boolean().default(true),
        doNotCopyReferenceText: z.boolean().default(false),
        avoidGarbledText: z.boolean().default(true),
        userRequestedNoText: z.boolean().default(false),
      })
      .strict()
      .default({
        preserveExistingText: false,
        allowPosterText: true,
        doNotCopyReferenceText: false,
        avoidGarbledText: true,
        userRequestedNoText: false,
      }),
    finalImagePrompt: z.string().trim().max(6000).default(""),
    userVisibleSummary: z.string().trim().min(1).max(800).default("I understood the visual task."),
    confidence: z.number().min(0).max(1),
    clarificationQuestion: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((plan, ctx) => {
    if (
      plan.taskType !== "normal_chat" &&
      plan.taskType !== "clarification_needed" &&
      !plan.finalImagePrompt.trim()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["finalImagePrompt"],
        message: "Visual image tasks require a finalImagePrompt.",
      });
    }
    if (plan.taskType === "current_image_delta" && !plan.baseImage) {
      ctx.addIssue({
        code: "custom",
        path: ["baseImage"],
        message: "current_image_delta requires a baseImage.",
      });
    }
    if (plan.taskType === "clarification_needed" && !plan.clarificationQuestion?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["clarificationQuestion"],
        message: "clarification_needed requires a clarificationQuestion.",
      });
    }
  });

export function createFallbackVisualTaskPlan(reason: string): VisualTaskPlan {
  return {
    taskType: "clarification_needed",
    references: [],
    userIntentSummary: reason,
    changeInstructions: [],
    preserveInstructions: [],
    textPolicy: {
      preserveExistingText: false,
      allowPosterText: true,
      doNotCopyReferenceText: false,
      avoidGarbledText: true,
      userRequestedNoText: false,
    },
    finalImagePrompt: "",
    userVisibleSummary: "I need more context before planning this visual task.",
    confidence: 0,
    clarificationQuestion: "Please confirm the target image and reference images for this edit.",
  };
}

export function parseVisualTaskPlan(input: {
  value: unknown;
  contextPack?: VisualTaskContextPack;
  fallbackReason?: string;
}): VisualTaskPlan {
  if (hasForbiddenExecutionKeys(input.value)) {
    return createFallbackVisualTaskPlan("VisualTaskPlanner returned execution fields instead of a visual task plan.");
  }

  const normalized = normalizeVisualTaskPlanInput(input.value);
  const parsed = visualTaskPlanSchema.safeParse(normalized);
  if (!parsed.success) {
    return createFallbackVisualTaskPlan(input.fallbackReason ?? "VisualTaskPlanner returned an invalid plan.");
  }

  if (parsed.data.taskType !== "current_image_delta" || parsed.data.textPolicy.userRequestedNoText) {
    return parsed.data;
  }

  const allowsTextChange = userExplicitlyRequestsTextChange(input.contextPack?.userMessage);
  return {
    ...parsed.data,
    textPolicy: {
      ...parsed.data.textPolicy,
      preserveExistingText: true,
      allowPosterText: allowsTextChange,
    },
  };
}
