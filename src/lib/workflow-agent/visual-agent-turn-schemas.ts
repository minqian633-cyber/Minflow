import { z } from "zod";

export const VISUAL_AGENT_TURN_MAX_GENERATION_COUNT = 4;

const visualAgentTurnReplyTypeSchema = z.enum([
  "answer_only",
  "analyze_image",
  "generate_images",
  "edit_current_image",
  "reference_generation",
  "clarification",
]);

const visualAgentTurnGenerationModeSchema = z.enum([
  "new_images",
  "variants",
  "optimized_from_analysis",
  "same_type_as_previous",
  "reference_based",
]);

const visualAgentTurnVariantStrategySchema = z.enum([
  "distinct_concepts",
  "same_direction_variants",
  "scene_split",
]);

const forbiddenPlanKeys = new Set([
  "actions",
  "patches",
  "toolCalls",
  "tool_calls",
  "steps",
  "executionSteps",
  "execution_steps",
  "run_image_generation",
  "imageUrl",
  "image_url",
  "imageUrls",
  "image_urls",
  "dataUrl",
  "data_url",
  "apiKey",
  "api_key",
]);

const forbiddenTextTerms = [
  "VisualTaskGateway",
  "VisualTaskPlanner",
  "VisualBrief",
  "VisualIntent",
  "VisualTaskIR",
  "run_image_generation",
  "toolCall",
  "patch",
  "schema",
  "Zod",
  "executionMode",
  "orchestrator",
  "Gateway",
  "Planner",
  "validator",
  "apiKey",
  "sk-",
  "data:image",
  "http://",
  "https://",
];

function normalizeConfidence(value: unknown) {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(Math.max(numeric, 0), 1);
}

function normalizeCount(value: unknown) {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 1;
  return Math.min(Math.max(Math.floor(numeric), 1), VISUAL_AGENT_TURN_MAX_GENERATION_COUNT);
}

function normalizeString(value: unknown, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function normalizeBoolean(value: unknown) {
  return value === true;
}

function hasForbiddenPlanKeys(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(hasForbiddenPlanKeys);
  return Object.entries(value as Record<string, unknown>).some(
    ([key, nested]) => forbiddenPlanKeys.has(key) || hasForbiddenPlanKeys(nested)
  );
}

function hasForbiddenText(value: unknown): boolean {
  if (typeof value === "string") {
    return forbiddenTextTerms.some((term) => value.includes(term));
  }
  if (Array.isArray(value)) return value.some(hasForbiddenText);
  if (!value || typeof value !== "object") return false;
  return Object.values(value as Record<string, unknown>).some(hasForbiddenText);
}

function normalizeReferenceNodeIds(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, 8);
}

function normalizePrompt(value: unknown) {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    title: normalizeString(raw.title, "Image plan"),
    finalImagePrompt: normalizeString(raw.finalImagePrompt ?? raw.final_image_prompt),
    referenceNodeIds: normalizeReferenceNodeIds(raw.referenceNodeIds ?? raw.reference_node_ids),
  };
}

function normalizeGeneration(value: unknown, replyType: string) {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const count = normalizeCount(raw.count);
  const prompts = Array.isArray(raw.prompts) ? raw.prompts.map(normalizePrompt).slice(0, count) : [];
  const mode = normalizeString(raw.mode);
  return {
    count,
    mode: visualAgentTurnGenerationModeSchema.safeParse(mode).success ? mode : replyType === "generate_images" ? "new_images" : "new_images",
    variantStrategy: raw.variantStrategy ?? raw.variant_strategy,
    prompts,
  };
}

function normalizeVisualAgentTurnPlanInput(value: unknown): unknown {
  if (hasForbiddenPlanKeys(value) || hasForbiddenText(value)) {
    return {
      replyType: "clarification",
      assistantReply: "",
      intentSummary: "",
      contextUsage: {
        useMessageImages: false,
        useSelectedImage: false,
        usePreviousImageAnalysis: false,
        usePreviousGeneratedImages: false,
        useRecentVisualBrief: false,
        reason: "Rejected unsafe planner output.",
      },
      confidence: -1,
      needsClarification: true,
      clarificationQuestion: "请补充你的目标。",
      requiresCanvasExecution: false,
    };
  }

  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const replyType = normalizeString(raw.replyType ?? raw.reply_type);
  const safeReplyType = visualAgentTurnReplyTypeSchema.safeParse(replyType).success ? replyType : "clarification";
  const contextUsage = raw.contextUsage && typeof raw.contextUsage === "object" ? (raw.contextUsage as Record<string, unknown>) : {};
  const generation = raw.generation ?? raw.imageGeneration ?? raw.image_generation;

  return {
    replyType: safeReplyType,
    assistantReply: normalizeString(raw.assistantReply ?? raw.assistant_reply),
    intentSummary: normalizeString(raw.intentSummary ?? raw.intent_summary, "Visual agent turn."),
    contextUsage: {
      useMessageImages: normalizeBoolean(contextUsage.useMessageImages ?? contextUsage.use_message_images),
      useSelectedImage: normalizeBoolean(contextUsage.useSelectedImage ?? contextUsage.use_selected_image),
      usePreviousImageAnalysis: normalizeBoolean(
        contextUsage.usePreviousImageAnalysis ?? contextUsage.use_previous_image_analysis
      ),
      usePreviousGeneratedImages: normalizeBoolean(
        contextUsage.usePreviousGeneratedImages ?? contextUsage.use_previous_generated_images
      ),
      useRecentVisualBrief: normalizeBoolean(contextUsage.useRecentVisualBrief ?? contextUsage.use_recent_visual_brief),
      reason: normalizeString(contextUsage.reason, "No context inheritance needed."),
    },
    ...(safeReplyType === "generate_images" && generation ? { generation: normalizeGeneration(generation, safeReplyType) } : {}),
    confidence: normalizeConfidence(raw.confidence),
    needsClarification: normalizeBoolean(raw.needsClarification ?? raw.needs_clarification),
    clarificationQuestion: normalizeString(raw.clarificationQuestion ?? raw.clarification_question) || undefined,
    requiresCanvasExecution: normalizeBoolean(raw.requiresCanvasExecution ?? raw.requires_canvas_execution),
  };
}

export const visualAgentTurnPlanSchema = z.preprocess(
  normalizeVisualAgentTurnPlanInput,
  z
    .object({
      replyType: visualAgentTurnReplyTypeSchema,
      assistantReply: z.string().trim().max(1200),
      intentSummary: z.string().trim().min(1).max(1200),
      contextUsage: z
        .object({
          useMessageImages: z.boolean(),
          useSelectedImage: z.boolean(),
          usePreviousImageAnalysis: z.boolean(),
          usePreviousGeneratedImages: z.boolean(),
          useRecentVisualBrief: z.boolean(),
          reason: z.string().trim().min(1).max(1000),
        })
        .strict(),
      generation: z
        .object({
          count: z.number().int().min(1).max(VISUAL_AGENT_TURN_MAX_GENERATION_COUNT),
          mode: visualAgentTurnGenerationModeSchema,
          variantStrategy: visualAgentTurnVariantStrategySchema.optional(),
          prompts: z
            .array(
              z
                .object({
                  title: z.string().trim().min(1).max(120),
                  finalImagePrompt: z.string().trim().min(1).max(6000),
                  referenceNodeIds: z.array(z.string().trim().min(1).max(240)).max(8).default([]),
                })
                .strict()
            )
            .max(VISUAL_AGENT_TURN_MAX_GENERATION_COUNT)
            .default([]),
        })
        .strict()
        .optional(),
      confidence: z.number().min(0).max(1),
      needsClarification: z.boolean(),
      clarificationQuestion: z.string().trim().min(1).max(500).optional(),
      requiresCanvasExecution: z.boolean(),
    })
    .strict()
    .superRefine((plan, ctx) => {
      if (plan.replyType === "generate_images" && !plan.generation) {
        ctx.addIssue({
          code: "custom",
          path: ["generation"],
          message: "generation is required when replyType is generate_images.",
        });
      }
      if (plan.needsClarification && !plan.clarificationQuestion) {
        ctx.addIssue({
          code: "custom",
          path: ["clarificationQuestion"],
          message: "clarificationQuestion is required when needsClarification is true.",
        });
      }
    })
);

export type VisualAgentTurnPlan = z.infer<typeof visualAgentTurnPlanSchema>;
export type VisualAgentTurnReplyType = VisualAgentTurnPlan["replyType"];
export type VisualAgentTurnGenerationMode = NonNullable<VisualAgentTurnPlan["generation"]>["mode"];

export function parseVisualAgentTurnPlan(value: unknown): VisualAgentTurnPlan {
  return visualAgentTurnPlanSchema.parse(value);
}
