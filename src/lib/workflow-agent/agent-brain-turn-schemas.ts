import { z, ZodError } from "zod";

export const AGENT_BRAIN_MAX_GENERATION_COUNT = 8;
export const AGENT_BRAIN_MAX_REFERENCE_COUNT = 8;

export const agentBrainDecisionSchema = z.enum(["reply", "clarify", "propose", "execute"]);
export const agentBrainLineageModeSchema = z.enum([
  "fresh",
  "refine_latest",
  "reuse_original_references",
  "explicit_references",
]);

export type AgentBrainDecision = z.infer<typeof agentBrainDecisionSchema>;
export type AgentBrainLineageMode = z.infer<typeof agentBrainLineageModeSchema>;
export type AgentBrainRawShape = "object" | "array" | "text" | "empty" | "primitive" | "unknown";

const SENSITIVE_TEXT_PATTERN = /(data:image|blob:|sk-[a-z0-9_-]{10,}|api[_-]?key)/i;
const INTERNAL_VISIBLE_TERMS = [
  "run_image_generation",
  "toolcall",
  "tool call",
  "gateway",
  "visualbrief",
  "visualtaskir",
  "zod",
  "orchestrator",
  "schema",
];

function normalizeText(value: string, maxLength: number) {
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function safeTextSchema(maxLength: number) {
  return z
    .string()
    .transform((value) => normalizeText(value, maxLength))
    .pipe(z.string().min(1).max(maxLength));
}

function isSafeVisibleText(value: string | undefined) {
  if (!value) return true;
  if (SENSITIVE_TEXT_PATTERN.test(value)) return false;
  const normalized = value.toLowerCase();
  return !INTERNAL_VISIBLE_TERMS.some((term) => normalized.includes(term));
}

function sameOrderedIds(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

const orderedReferenceNodeIdsSchema = z
  .array(z.string().trim().min(1).max(240))
  .max(AGENT_BRAIN_MAX_REFERENCE_COUNT);

export const agentBrainContextUsageSchema = z
  .object({
    useMessageImages: z.boolean(),
    useSelectedImage: z.boolean(),
    usePreviousGeneratedImage: z.boolean(),
    usePendingPlan: z.boolean(),
    orderedReferenceNodeIds: orderedReferenceNodeIdsSchema,
    targetNodeId: z.string().trim().min(1).max(240).optional(),
    lineageMode: agentBrainLineageModeSchema,
    reason: safeTextSchema(600),
  })
  .strict();

export const agentBrainPendingPlanSchema = z
  .object({
    type: z.literal("generate_images"),
    candidatePrompt: z.string().trim().min(1).max(6000),
    variationDirections: z.array(z.string().trim().min(1).max(600)).max(AGENT_BRAIN_MAX_GENERATION_COUNT).optional(),
    orderedReferenceNodeIds: orderedReferenceNodeIdsSchema,
    lineageMode: agentBrainLineageModeSchema,
  })
  .strict();

export const agentBrainGenerateImagesActionSchema = z
  .object({
    type: z.literal("generate_images"),
    finalPrompts: z.array(z.string().trim().min(1).max(6000)).min(1).max(AGENT_BRAIN_MAX_GENERATION_COUNT),
    requestedCount: z.number().int().min(1).max(AGENT_BRAIN_MAX_GENERATION_COUNT).optional(),
    orderedReferenceNodeIds: orderedReferenceNodeIdsSchema,
    lineageMode: agentBrainLineageModeSchema,
  })
  .strict();

export const agentBrainTurnPlanSchema = z
  .object({
    decision: agentBrainDecisionSchema,
    assistantReply: safeTextSchema(1200),
    intentSummary: safeTextSchema(600),
    contextUsage: agentBrainContextUsageSchema,
    pendingPlan: agentBrainPendingPlanSchema.optional(),
    action: agentBrainGenerateImagesActionSchema.optional(),
    clarificationQuestion: safeTextSchema(500).optional(),
    confidence: z.number().min(0).max(1),
    requiresCanvasExecution: z.boolean(),
  })
  .strict()
  .superRefine((plan, ctx) => {
    for (const [path, value] of [
      ["assistantReply", plan.assistantReply],
      ["intentSummary", plan.intentSummary],
      ["contextUsage.reason", plan.contextUsage.reason],
      ["clarificationQuestion", plan.clarificationQuestion],
    ] as const) {
      if (!isSafeVisibleText(value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: path.split("."),
          message: "Brain output contains unsafe internal or private text.",
        });
      }
    }

    if (plan.decision === "reply" && (plan.pendingPlan || plan.action || plan.clarificationQuestion)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["decision"],
        message: "Reply decisions cannot include a plan, action, or clarification question.",
      });
    }

    if (plan.decision === "clarify" && !plan.clarificationQuestion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["clarificationQuestion"],
        message: "Clarify decisions require a clarification question.",
      });
    }

    if (plan.decision === "clarify" && (plan.pendingPlan || plan.action)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["decision"],
        message: "Clarify decisions cannot include a plan or action.",
      });
    }

    if (plan.decision === "propose" && !plan.pendingPlan) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pendingPlan"],
        message: "Propose decisions require a pending plan.",
      });
    }

    if (plan.decision === "propose" && plan.action) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["action"],
        message: "Propose decisions cannot execute an action.",
      });
    }

    if (plan.decision === "execute" && !plan.action) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["action"],
        message: "Execute decisions require an action.",
      });
    }

    if (plan.decision === "execute" && plan.pendingPlan) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pendingPlan"],
        message: "Execute decisions must return the final action, not a pending plan.",
      });
    }

    const shouldExecute = plan.decision === "execute";
    if (plan.requiresCanvasExecution !== shouldExecute) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["requiresCanvasExecution"],
        message: "Only execute decisions may require canvas execution.",
      });
    }

    if (
      plan.pendingPlan &&
      !sameOrderedIds(plan.contextUsage.orderedReferenceNodeIds, plan.pendingPlan.orderedReferenceNodeIds)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pendingPlan", "orderedReferenceNodeIds"],
        message: "Pending plan references must preserve the Brain context order.",
      });
    }

    if (plan.pendingPlan && plan.contextUsage.lineageMode !== plan.pendingPlan.lineageMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pendingPlan", "lineageMode"],
        message: "Pending plan lineage must match context usage.",
      });
    }

    if (plan.action && !sameOrderedIds(plan.contextUsage.orderedReferenceNodeIds, plan.action.orderedReferenceNodeIds)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["action", "orderedReferenceNodeIds"],
        message: "Action references must preserve the Brain context order.",
      });
    }

    if (plan.action && plan.contextUsage.lineageMode !== plan.action.lineageMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["action", "lineageMode"],
        message: "Action lineage must match context usage.",
      });
    }

    if (plan.action && plan.action.finalPrompts.length > 1 && !plan.action.requestedCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["action", "requestedCount"],
        message: "Multiple final prompts require an explicit requested output count.",
      });
    }

    if (plan.action?.requestedCount) {
      const promptCount = plan.action.finalPrompts.length;
      if (promptCount !== 1 && promptCount !== plan.action.requestedCount) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["action", "finalPrompts"],
          message: "Final prompts must contain one shared prompt or one prompt per requested output.",
        });
      }
    }

    if (plan.contextUsage.lineageMode === "fresh" && plan.contextUsage.orderedReferenceNodeIds.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contextUsage", "lineageMode"],
        message: "Fresh generation cannot contain reference node ids.",
      });
    }

    if (plan.contextUsage.lineageMode === "refine_latest" && !plan.contextUsage.targetNodeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contextUsage", "targetNodeId"],
        message: "Refining the latest result requires a target node id.",
      });
    }
  });

export type AgentBrainContextUsage = z.infer<typeof agentBrainContextUsageSchema>;
export type AgentBrainPendingPlan = z.infer<typeof agentBrainPendingPlanSchema>;
export type AgentBrainGenerateImagesAction = z.infer<typeof agentBrainGenerateImagesActionSchema>;
export type AgentBrainTurnPlan = z.infer<typeof agentBrainTurnPlanSchema>;

export type AgentBrainTurnParseResult = {
  plan: AgentBrainTurnPlan;
  failureReason?: string;
  schemaIssueCodes: string[];
  rawShape: AgentBrainRawShape;
  recoveredByNormalizer: boolean;
};

export function createAgentBrainTurnFallbackPlan(reason = "brain_turn_failed"): AgentBrainTurnPlan {
  void reason;
  return {
    decision: "reply",
    assistantReply: "我先按普通对话理解这句话，不执行画布操作。",
    intentSummary: "Brain planning failed open to normal conversation.",
    contextUsage: {
      useMessageImages: false,
      useSelectedImage: false,
      usePreviousGeneratedImage: false,
      usePendingPlan: false,
      orderedReferenceNodeIds: [],
      lineageMode: "fresh",
      reason: "Brain planning failed open without inheriting visual context.",
    },
    confidence: 0,
    requiresCanvasExecution: false,
  };
}

function summarizeSchemaError(error: ZodError) {
  return error.issues
    .slice(0, 6)
    .map((issue) => `${issue.path.length ? issue.path.join(".") : "root"}:${issue.message}`)
    .join("; ");
}

function schemaIssueCodes(error: ZodError) {
  return error.issues.slice(0, 12).map((issue) => {
    const path = issue.path.length ? issue.path.join(".") : "root";
    return `${issue.code}:${path}`;
  });
}

function rawShapeOf(value: unknown): AgentBrainRawShape {
  if (value == null) return "empty";
  if (typeof value === "string") return value.trim() ? "text" : "empty";
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") return "object";
  return "primitive";
}

export function parseAgentBrainTurnPlan(
  value: unknown,
  metadata?: { rawShape?: AgentBrainRawShape; schemaIssueCodes?: string[]; recoveredByNormalizer?: boolean }
): AgentBrainTurnParseResult {
  const parsed = agentBrainTurnPlanSchema.safeParse(value);
  const rawShape = metadata?.rawShape ?? rawShapeOf(value);
  const initialIssueCodes = metadata?.schemaIssueCodes ?? [];

  if (parsed.success) {
    return {
      plan: parsed.data,
      schemaIssueCodes: initialIssueCodes,
      rawShape,
      recoveredByNormalizer: metadata?.recoveredByNormalizer ?? initialIssueCodes.length > 0,
    };
  }

  const failureReason = summarizeSchemaError(parsed.error) || "invalid_brain_turn_plan";
  return {
    plan: createAgentBrainTurnFallbackPlan(failureReason),
    failureReason,
    schemaIssueCodes: Array.from(new Set([...initialIssueCodes, ...schemaIssueCodes(parsed.error)])).slice(0, 12),
    rawShape,
    recoveredByNormalizer: false,
  };
}
