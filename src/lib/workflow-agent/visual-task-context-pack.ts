import { z } from "zod";
import type { VisualBriefTaskRef } from "./agent-types";

const VISUAL_TASK_CONTEXT_MAX_IMAGE_URL_LENGTH = 8 * 1024 * 1024;

export type VisualBriefImageSummary = {
  finalImagePromptSummary?: string;
  referenceRolesSummary?: string;
  mustPreserveSummary?: string;
  mustChangeSummary?: string;
  negativeConstraintsSummary?: string;
  textPolicySummary?: string;
  sourceReferenceNodeIds?: string[];
  generatedNodeIds?: string[];
  primaryGeneratedNodeId?: string;
};

export type VisualTaskContextImageSource =
  | "message_chip"
  | "selected_node"
  | "recent_generated"
  | "visual_brief_task";

export type VisualTaskContextImage = {
  imageId: string;
  nodeId?: string;
  label?: string;
  imageUrl?: string;
  title?: string;
  source: VisualTaskContextImageSource;
  isUserAttached?: boolean;
  isGenerated?: boolean;
  priority?: number;
  reason?: string;
  visualBriefTaskId?: string;
  visualBriefSummary?: VisualBriefImageSummary;
};

export type ImageQuestionStableSourceDiagnostics = {
  attempted: boolean;
  succeeded: boolean;
  selectedImageCount: number;
  readableImageCount: number;
  contextHasImageUrl: boolean;
  failureReason?: string;
};

export type VisualTaskContextPack = {
  userMessage: string;
  messageImages: Array<VisualTaskContextImage & { source: "message_chip"; isUserAttached: boolean }>;
  selectedImages: Array<VisualTaskContextImage & { source: "selected_node"; nodeId: string }>;
  currentImageCandidates: Array<VisualTaskContextImage & { priority: number; reason: string }>;
  recentVisualBriefTasks: Array<{
    taskId: string;
    primaryGeneratedNodeId?: string;
    generatedNodeIds: string[];
    sourceReferenceNodeIds: string[];
    originalUserMessage?: string;
    finalImagePromptSummary?: string;
    referenceRolesSummary?: string;
    createdAt?: string;
    updatedAt?: string;
  }>;
  capabilities: {
    canUseMaskEdit: false;
    canUseInPlaceEdit: false;
    overwritesExistingImage: false;
    executionMode: "controlled_regenerate_new_node";
  };
  imageQuestionStableSource?: ImageQuestionStableSourceDiagnostics;
};

export function createVisualTaskImageId(nodeId: string | undefined, fallback: string) {
  return nodeId ? `node:${nodeId}` : fallback;
}

export function truncateVisualTaskContextText(value: string | undefined, limit = 700) {
  const normalized = (value ?? "").replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.length > limit ? `${normalized.slice(0, limit)}...` : normalized;
}

function isBlobImageUrl(value: unknown) {
  return typeof value === "string" && value.trim().toLowerCase().startsWith("blob:");
}

export function summarizeVisualBriefTaskRef(taskRef: VisualBriefTaskRef) {
  return {
    taskId: taskRef.taskId,
    primaryGeneratedNodeId: taskRef.primaryGeneratedNodeId,
    generatedNodeIds: taskRef.generatedNodeIds,
    sourceReferenceNodeIds: taskRef.sourceReferenceNodeIds,
    originalUserMessage: truncateVisualTaskContextText(taskRef.originalUserMessage, 500),
    finalImagePromptSummary: truncateVisualTaskContextText(taskRef.finalImagePrompt, 700),
    createdAt: taskRef.createdAt,
    updatedAt: taskRef.updatedAt,
  };
}

const visualBriefImageSummarySchema = z
  .object({
    finalImagePromptSummary: z.string().trim().min(1).max(1000).optional(),
    referenceRolesSummary: z.string().trim().min(1).max(1000).optional(),
    mustPreserveSummary: z.string().trim().min(1).max(1000).optional(),
    mustChangeSummary: z.string().trim().min(1).max(1000).optional(),
    negativeConstraintsSummary: z.string().trim().min(1).max(1000).optional(),
    textPolicySummary: z.string().trim().min(1).max(1000).optional(),
    sourceReferenceNodeIds: z.array(z.string().trim().min(1).max(240)).max(16).optional(),
    generatedNodeIds: z.array(z.string().trim().min(1).max(240)).max(16).optional(),
    primaryGeneratedNodeId: z.string().trim().min(1).max(240).optional(),
  })
  .strict();

const visualTaskContextImageSchema = z
  .object({
    imageId: z.string().trim().min(1).max(240),
    nodeId: z.string().trim().min(1).max(240).optional(),
    label: z.string().trim().min(1).max(80).optional(),
    imageUrl: z
      .string()
      .trim()
      .min(1)
      .max(VISUAL_TASK_CONTEXT_MAX_IMAGE_URL_LENGTH)
      .refine((value) => !isBlobImageUrl(value), {
        message: "Visual task context imageUrl must not be a blob: URL.",
      })
      .optional(),
    title: z.string().trim().min(1).max(240).optional(),
    source: z.enum(["message_chip", "selected_node", "recent_generated", "visual_brief_task"]),
    isUserAttached: z.boolean().optional(),
    isGenerated: z.boolean().optional(),
    priority: z.number().finite().optional(),
    reason: z.string().trim().min(1).max(500).optional(),
    visualBriefTaskId: z.string().trim().min(1).max(240).optional(),
    visualBriefSummary: visualBriefImageSummarySchema.optional(),
  })
  .strict();

const imageQuestionStableSourceDiagnosticsSchema = z
  .object({
    attempted: z.boolean(),
    succeeded: z.boolean(),
    selectedImageCount: z.number().int().min(0).max(24),
    readableImageCount: z.number().int().min(0).max(24),
    contextHasImageUrl: z.boolean(),
    failureReason: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const visualTaskContextPackSchema = z
  .object({
    userMessage: z.string().trim().min(1).max(4000),
    messageImages: z
      .array(
        visualTaskContextImageSchema.extend({
          source: z.literal("message_chip"),
          isUserAttached: z.boolean(),
        })
      )
      .max(12)
      .default([]),
    selectedImages: z
      .array(
        visualTaskContextImageSchema.extend({
          source: z.literal("selected_node"),
          nodeId: z.string().trim().min(1).max(240),
        })
      )
      .max(8)
      .default([]),
    currentImageCandidates: z
      .array(
        visualTaskContextImageSchema.extend({
          priority: z.number().finite(),
          reason: z.string().trim().min(1).max(500),
        })
      )
      .max(12)
      .default([]),
    recentVisualBriefTasks: z
      .array(
        z
          .object({
            taskId: z.string().trim().min(1).max(240),
            primaryGeneratedNodeId: z.string().trim().min(1).max(240).optional(),
            generatedNodeIds: z.array(z.string().trim().min(1).max(240)).max(16).default([]),
            sourceReferenceNodeIds: z.array(z.string().trim().min(1).max(240)).max(16).default([]),
            originalUserMessage: z.string().trim().min(1).max(1000).optional(),
            finalImagePromptSummary: z.string().trim().min(1).max(1000).optional(),
            referenceRolesSummary: z.string().trim().min(1).max(1000).optional(),
            createdAt: z.string().trim().min(1).max(80).optional(),
            updatedAt: z.string().trim().min(1).max(80).optional(),
          })
          .strict()
      )
      .max(12)
      .default([]),
    capabilities: z
      .object({
        canUseMaskEdit: z.literal(false),
        canUseInPlaceEdit: z.literal(false),
        overwritesExistingImage: z.literal(false),
        executionMode: z.literal("controlled_regenerate_new_node"),
      })
      .strict(),
    imageQuestionStableSource: imageQuestionStableSourceDiagnosticsSchema.optional(),
  })
  .strict();
