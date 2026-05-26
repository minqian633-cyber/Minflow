import { z, ZodError } from "zod";

export const agentSemanticUserGoalTypeSchema = z.enum([
  "normal_answer",
  "realtime_answer",
  "prompt_text",
  "image_result",
  "image_analysis",
  "image_edit_result",
  "reference_image_result",
  "crop_result",
  "outpaint_result",
  "clarification",
]);

export const agentSemanticExecutionIntentSchema = z.enum([
  "none",
  "web_assisted_chat",
  "text_to_image",
  "image_question",
  "current_image_delta",
  "reference_image_generation",
  "crop_image",
  "outpaint_image",
]);

export type AgentSemanticUserGoalType = z.infer<typeof agentSemanticUserGoalTypeSchema>;
export type AgentSemanticExecutionIntent = z.infer<typeof agentSemanticExecutionIntentSchema>;

const FORBIDDEN_SEMANTIC_OUTPUT_TERMS = [
  "toolCalls",
  "toolCall",
  "patches",
  "patch",
  "run_image_generation",
  "imageUrl",
  "dataUrl",
  "apiKey",
  "raw URL",
  "raw url",
  "Zod",
  "Gateway",
  "VisualBrief",
  "VisualTaskIR",
  "VisualTask",
  "schema",
  "finalImagePrompt",
  "orchestrator",
  "validator",
];

const URL_OR_SECRET_PATTERN = /(https?:\/\/|data:image|data:|blob:|sk-[a-z0-9_-]{10,}|api[_-]?key)/i;

function normalizePlanText(value: string, maxLength: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function isSafeSemanticText(value: string | undefined) {
  if (!value) return true;
  if (URL_OR_SECRET_PATTERN.test(value)) return false;
  return !FORBIDDEN_SEMANTIC_OUTPUT_TERMS.some((term) => value.includes(term));
}

const semanticTextSchema = (maxLength: number) =>
  z
    .string()
    .transform((value) => normalizePlanText(value, maxLength))
    .pipe(z.string().min(1).max(maxLength));

export const agentSemanticContextPolicySchema = z
  .object({
    useMessageImages: z.boolean(),
    useSelectedImage: z.boolean(),
    useCurrentImage: z.boolean(),
    usePreviousImageAnalysis: z.boolean(),
    usePreviousGeneratedImage: z.boolean(),
    ignoreAmbientImages: z.boolean(),
    reason: semanticTextSchema(500),
  })
  .strict();

export const agentSemanticTurnPlanSchema = z
  .object({
    userGoalType: agentSemanticUserGoalTypeSchema,
    executionIntent: agentSemanticExecutionIntentSchema,
    requiresCanvasExecution: z.boolean(),
    contextPolicy: agentSemanticContextPolicySchema,
    assistantReply: semanticTextSchema(600),
    intentSummary: semanticTextSchema(500),
    confidence: z.number().min(0).max(1),
    needsClarification: z.boolean(),
    clarificationQuestion: semanticTextSchema(300).optional(),
  })
  .strict()
  .superRefine((plan, ctx) => {
    const textFields = [
      ["assistantReply", plan.assistantReply],
      ["intentSummary", plan.intentSummary],
      ["contextPolicy.reason", plan.contextPolicy.reason],
      ["clarificationQuestion", plan.clarificationQuestion],
    ] as const;

    for (const [path, value] of textFields) {
      if (!isSafeSemanticText(value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: path.split("."),
          message: "Semantic turn output contains unsafe internal or private text.",
        });
      }
    }

    if (plan.needsClarification && !plan.clarificationQuestion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["clarificationQuestion"],
        message: "Clarification plans must include a clarificationQuestion.",
      });
    }

    if (!plan.requiresCanvasExecution && ["text_to_image", "current_image_delta", "reference_image_generation", "crop_image", "outpaint_image"].includes(plan.executionIntent)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["requiresCanvasExecution"],
        message: "Canvas execution intents must set requiresCanvasExecution=true.",
      });
    }
  });

export type AgentSemanticContextPolicy = z.infer<typeof agentSemanticContextPolicySchema>;
export type AgentSemanticTurnPlan = z.infer<typeof agentSemanticTurnPlanSchema>;

export type AgentSemanticTurnParseResult = {
  plan: AgentSemanticTurnPlan;
  failureReason?: string;
};

export function createAgentSemanticTurnFallbackPlan(reason = "semantic_turn_brain_failed"): AgentSemanticTurnPlan {
  return {
    userGoalType: "normal_answer",
    executionIntent: "none",
    requiresCanvasExecution: false,
    contextPolicy: {
      useMessageImages: false,
      useSelectedImage: false,
      useCurrentImage: false,
      usePreviousImageAnalysis: false,
      usePreviousGeneratedImage: false,
      ignoreAmbientImages: true,
      reason: normalizePlanText(reason, 500) || "Semantic planning failed open without using visual context.",
    },
    assistantReply: "我先按普通对话理解这句话，不执行画布操作。",
    intentSummary: "Semantic turn brain failed open to normal chat.",
    confidence: 0,
    needsClarification: false,
  };
}

function summarizeSemanticSchemaError(error: unknown) {
  if (!(error instanceof ZodError)) {
    return error instanceof Error ? error.message : "unknown_semantic_turn_parse_failure";
  }

  return error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : "root"}:${issue.message}`)
    .join("; ");
}

export function parseAgentSemanticTurnPlan(input: unknown): AgentSemanticTurnParseResult {
  const parsed = agentSemanticTurnPlanSchema.safeParse(input);
  if (parsed.success) {
    return { plan: parsed.data };
  }

  const failureReason = summarizeSemanticSchemaError(parsed.error);
  return {
    plan: createAgentSemanticTurnFallbackPlan(failureReason),
    failureReason,
  };
}
