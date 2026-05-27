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
export type AgentSemanticRawShape = "object" | "array" | "text" | "empty" | "primitive" | "unknown";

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
  schemaIssueCodes?: string[];
  rawShape?: AgentSemanticRawShape;
  recoveredByNormalizer?: boolean;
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

function semanticRawShape(input: unknown): AgentSemanticRawShape {
  if (input == null) return "empty";
  if (typeof input === "string") return input.trim() ? "text" : "empty";
  if (Array.isArray(input)) return "array";
  if (typeof input === "object") return "object";
  return "primitive";
}

function semanticIssueCodes(error: ZodError) {
  return error.issues.slice(0, 8).map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "root";
    return `${issue.code}:${path}`;
  });
}

function compactIssueCodes(codes: Array<string | undefined>) {
  return Array.from(new Set(codes.filter(Boolean) as string[])).slice(0, 12);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function canonicalEnumKey(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^\p{Letter}\p{Number}_]+/gu, "");
}

const userGoalAliases: Partial<Record<string, AgentSemanticUserGoalType>> = {
  answer: "normal_answer",
  chat: "normal_answer",
  normal: "normal_answer",
  normal_chat: "normal_answer",
  qa: "normal_answer",
  question_answering: "normal_answer",
  explanation: "normal_answer",
  "\u666e\u901a\u56de\u7b54": "normal_answer",
  "\u6b63\u5e38\u56de\u7b54": "normal_answer",
  "\u666e\u901a\u804a\u5929": "normal_answer",
  "\u95ee\u7b54": "normal_answer",
  realtime: "realtime_answer",
  real_time_answer: "realtime_answer",
  web_answer: "realtime_answer",
  web_assisted_answer: "realtime_answer",
  "\u5b9e\u65f6\u56de\u7b54": "realtime_answer",
  "\u8054\u7f51\u56de\u7b54": "realtime_answer",
  prompt: "prompt_text",
  prompt_generation: "prompt_text",
  prompt_writing: "prompt_text",
  writing_prompt: "prompt_text",
  image_prompt: "prompt_text",
  "\u63d0\u793a\u8bcd": "prompt_text",
  "\u5199\u63d0\u793a\u8bcd": "prompt_text",
  image: "image_result",
  image_generation: "image_result",
  generate_image: "image_result",
  text_to_image: "image_result",
  create_image: "image_result",
  "\u56fe\u7247\u7ed3\u679c": "image_result",
  "\u56fe\u7247\u751f\u6210": "image_result",
  "\u751f\u6210\u56fe\u7247": "image_result",
  "\u6587\u751f\u56fe": "image_result",
  analyze_image: "image_analysis",
  image_question: "image_analysis",
  image_analyze: "image_analysis",
  "\u56fe\u50cf\u5206\u6790": "image_analysis",
  "\u56fe\u7247\u5206\u6790": "image_analysis",
  "\u770b\u56fe\u5206\u6790": "image_analysis",
  edit_image: "image_edit_result",
  image_edit: "image_edit_result",
  current_image_delta: "image_edit_result",
  "\u56fe\u7247\u7f16\u8f91": "image_edit_result",
  "\u6539\u56fe": "image_edit_result",
  reference_image_generation: "reference_image_result",
  reference_image: "reference_image_result",
  "\u53c2\u8003\u56fe\u751f\u6210": "reference_image_result",
  crop_image: "crop_result",
  crop: "crop_result",
  "\u88c1\u526a": "crop_result",
  outpaint_image: "outpaint_result",
  outpaint: "outpaint_result",
  "\u6269\u56fe": "outpaint_result",
  "\u5916\u6269": "outpaint_result",
  clarify: "clarification",
  ask_clarification: "clarification",
  "\u6f84\u6e05": "clarification",
};

const executionIntentAliases: Partial<Record<string, AgentSemanticExecutionIntent>> = {
  answer: "none",
  chat: "none",
  normal: "none",
  normal_chat: "none",
  no_tool: "none",
  no_canvas: "none",
  no_execution: "none",
  "\u65e0": "none",
  "\u65e0\u6267\u884c": "none",
  web: "web_assisted_chat",
  web_search: "web_assisted_chat",
  realtime: "web_assisted_chat",
  realtime_answer: "web_assisted_chat",
  "\u8054\u7f51\u641c\u7d22": "web_assisted_chat",
  "\u8054\u7f51\u56de\u7b54": "web_assisted_chat",
  image: "text_to_image",
  image_generation: "text_to_image",
  generate_image: "text_to_image",
  create_image: "text_to_image",
  text2image: "text_to_image",
  "\u56fe\u7247\u751f\u6210": "text_to_image",
  "\u751f\u6210\u56fe\u7247": "text_to_image",
  "\u6587\u751f\u56fe": "text_to_image",
  analyze_image: "image_question",
  image_analysis: "image_question",
  image_qa: "image_question",
  "\u56fe\u7247\u95ee\u7b54": "image_question",
  "\u56fe\u7247\u5206\u6790": "image_question",
  "\u770b\u56fe": "image_question",
  edit_image: "current_image_delta",
  image_edit: "current_image_delta",
  modify_image: "current_image_delta",
  current_image_edit: "current_image_delta",
  "\u5f53\u524d\u56fe\u7247\u4fee\u6539": "current_image_delta",
  "\u5f53\u524d\u56fe\u4fee\u6539": "current_image_delta",
  "\u6539\u56fe": "current_image_delta",
  reference_image: "reference_image_generation",
  reference_generation: "reference_image_generation",
  "\u53c2\u8003\u56fe": "reference_image_generation",
  "\u53c2\u8003\u56fe\u751f\u6210": "reference_image_generation",
  crop: "crop_image",
  "\u88c1\u526a": "crop_image",
  outpaint: "outpaint_image",
  "\u6269\u56fe": "outpaint_image",
  "\u5916\u6269": "outpaint_image",
};

function normalizeUserGoalType(value: unknown): AgentSemanticUserGoalType | undefined {
  if (typeof value !== "string") return undefined;
  const canonical = canonicalEnumKey(value);
  if (agentSemanticUserGoalTypeSchema.options.includes(canonical as AgentSemanticUserGoalType)) {
    return canonical as AgentSemanticUserGoalType;
  }
  return userGoalAliases[canonical] ?? userGoalAliases[value.trim()];
}

function normalizeExecutionIntent(value: unknown): AgentSemanticExecutionIntent | undefined {
  if (typeof value !== "string") return undefined;
  const canonical = canonicalEnumKey(value);
  if (agentSemanticExecutionIntentSchema.options.includes(canonical as AgentSemanticExecutionIntent)) {
    return canonical as AgentSemanticExecutionIntent;
  }
  return executionIntentAliases[canonical] ?? executionIntentAliases[value.trim()];
}

function inferUserGoalFromExecutionIntent(intent: AgentSemanticExecutionIntent): AgentSemanticUserGoalType {
  if (intent === "web_assisted_chat") return "realtime_answer";
  if (intent === "text_to_image") return "image_result";
  if (intent === "image_question") return "image_analysis";
  if (intent === "current_image_delta") return "image_edit_result";
  if (intent === "reference_image_generation") return "reference_image_result";
  if (intent === "crop_image") return "crop_result";
  if (intent === "outpaint_image") return "outpaint_result";
  return "normal_answer";
}

function inferExecutionIntentFromUserGoal(goal: AgentSemanticUserGoalType): AgentSemanticExecutionIntent {
  if (goal === "realtime_answer") return "web_assisted_chat";
  if (goal === "image_result") return "text_to_image";
  if (goal === "image_analysis") return "image_question";
  if (goal === "image_edit_result") return "current_image_delta";
  if (goal === "reference_image_result") return "reference_image_generation";
  if (goal === "crop_result") return "crop_image";
  if (goal === "outpaint_result") return "outpaint_image";
  return "none";
}

function coerceBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  if (["true", "yes", "y", "1", "on", "\u662f", "\u9700\u8981"].includes(normalized)) return true;
  if (["false", "no", "n", "0", "off", "\u5426", "\u4e0d", "\u4e0d\u9700\u8981"].includes(normalized)) return false;
  return undefined;
}

function coerceConfidence(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const isPercent = trimmed.endsWith("%");
  const parsed = Number(trimmed.replace(/%$/, ""));
  if (!Number.isFinite(parsed)) return undefined;
  return isPercent ? parsed / 100 : parsed;
}

function isCanvasExecutionIntent(intent: AgentSemanticExecutionIntent) {
  return ["text_to_image", "current_image_delta", "reference_image_generation", "crop_image", "outpaint_image"].includes(intent);
}

function coerceText(value: unknown, fallback: string) {
  if (typeof value === "string" && value.trim()) return value;
  return fallback;
}

function unwrapSemanticPlanInput(input: unknown, issueCodes: string[]) {
  if (Array.isArray(input)) {
    if (input.length === 1 && isRecord(input[0])) {
      issueCodes.push("unwrapped_single_item_array");
      return input[0];
    }
    return input;
  }
  if (!isRecord(input)) return input;

  for (const key of ["plan", "semanticPlan", "semanticTurnPlan", "result", "data"]) {
    if (isRecord(input[key])) {
      issueCodes.push(`unwrapped_${key}`);
      return input[key];
    }
  }
  return input;
}

function normalizeSemanticTurnInput(input: unknown): { value: unknown; issueCodes: string[] } {
  const issueCodes: string[] = [];
  const source = unwrapSemanticPlanInput(input, issueCodes);
  if (!isRecord(source)) return { value: source, issueCodes };

  const rawUserGoal = source.userGoalType ?? source.goalType ?? source.userGoal ?? source.goal ?? source.resultType;
  const rawExecutionIntent = source.executionIntent ?? source.execution ?? source.intent ?? source.route ?? source.action;
  let userGoalType = normalizeUserGoalType(rawUserGoal);
  let executionIntent = normalizeExecutionIntent(rawExecutionIntent);

  if (!userGoalType && executionIntent) {
    userGoalType = inferUserGoalFromExecutionIntent(executionIntent);
    issueCodes.push("inferred_user_goal_type");
  }
  if (userGoalType && !executionIntent) {
    executionIntent = inferExecutionIntentFromUserGoal(userGoalType);
    issueCodes.push("inferred_execution_intent");
  }
  if (userGoalType && userGoalType !== rawUserGoal) issueCodes.push("normalized_user_goal_type");
  if (executionIntent && executionIntent !== rawExecutionIntent) issueCodes.push("normalized_execution_intent");

  const contextSource = isRecord(source.contextPolicy) ? source.contextPolicy : {};
  if (!isRecord(source.contextPolicy)) issueCodes.push("filled_context_policy");

  function policyBoolean(key: keyof AgentSemanticContextPolicy, fallback: boolean) {
    const coerced = coerceBoolean(contextSource[key]);
    if (coerced !== undefined) {
      if (coerced !== contextSource[key]) issueCodes.push(`coerced_context_policy_${key}`);
      return coerced;
    }
    if (!(key in contextSource)) issueCodes.push(`filled_context_policy_${key}`);
    return fallback;
  }

  const policy: AgentSemanticContextPolicy = {
    useMessageImages: policyBoolean("useMessageImages", false),
    useSelectedImage: policyBoolean("useSelectedImage", false),
    useCurrentImage: policyBoolean("useCurrentImage", false),
    usePreviousImageAnalysis: policyBoolean("usePreviousImageAnalysis", false),
    usePreviousGeneratedImage: policyBoolean("usePreviousGeneratedImage", false),
    ignoreAmbientImages: policyBoolean("ignoreAmbientImages", true),
    reason: coerceText(contextSource.reason, "No visual context is required unless the user explicitly asks to use it."),
  };
  if (!contextSource.reason) issueCodes.push("filled_context_policy_reason");

  const rawRequiresCanvasExecution = source.requiresCanvasExecution;
  let requiresCanvasExecution = coerceBoolean(rawRequiresCanvasExecution);
  if (requiresCanvasExecution !== undefined && requiresCanvasExecution !== rawRequiresCanvasExecution) {
    issueCodes.push("coerced_requires_canvas_execution");
  }
  if (requiresCanvasExecution === undefined && executionIntent) {
    requiresCanvasExecution = isCanvasExecutionIntent(executionIntent);
    issueCodes.push("inferred_requires_canvas_execution");
  }

  const rawNeedsClarification = source.needsClarification;
  let needsClarification = coerceBoolean(rawNeedsClarification);
  if (needsClarification !== undefined && needsClarification !== rawNeedsClarification) {
    issueCodes.push("coerced_needs_clarification");
  }
  if (needsClarification === undefined && userGoalType) {
    needsClarification = userGoalType === "clarification";
    issueCodes.push("inferred_needs_clarification");
  }

  const confidence = coerceConfidence(source.confidence);
  if (confidence !== undefined && confidence !== source.confidence) issueCodes.push("coerced_confidence");

  const normalized: Record<string, unknown> = {
    userGoalType,
    executionIntent,
    requiresCanvasExecution,
    contextPolicy: policy,
    assistantReply: coerceText(source.assistantReply ?? source.reply, "I will handle this as a normal assistant turn."),
    intentSummary: coerceText(source.intentSummary ?? source.summary, "Semantic turn normalized from model output."),
    confidence,
    needsClarification,
  };

  const clarificationQuestion = source.clarificationQuestion ?? source.question;
  if (typeof clarificationQuestion === "string" && clarificationQuestion.trim()) {
    normalized.clarificationQuestion = clarificationQuestion;
  } else if (needsClarification) {
    normalized.clarificationQuestion = "Could you clarify what result you want?";
    issueCodes.push("filled_clarification_question");
  } else if (clarificationQuestion == null && "clarificationQuestion" in source) {
    issueCodes.push("dropped_empty_clarification_question");
  }

  return { value: normalized, issueCodes };
}

export function parseAgentSemanticTurnPlan(
  input: unknown,
  options: { rawShape?: AgentSemanticRawShape; schemaIssueCodes?: string[] } = {}
): AgentSemanticTurnParseResult {
  const rawShape = options.rawShape ?? semanticRawShape(input);
  const parsed = agentSemanticTurnPlanSchema.safeParse(input);
  if (parsed.success) {
    return {
      plan: parsed.data,
      rawShape,
      recoveredByNormalizer: false,
      schemaIssueCodes: compactIssueCodes(options.schemaIssueCodes ?? []),
    };
  }

  const normalized = normalizeSemanticTurnInput(input);
  const normalizedParsed = agentSemanticTurnPlanSchema.safeParse(normalized.value);
  const directIssueCodes = semanticIssueCodes(parsed.error);

  if (normalizedParsed.success) {
    return {
      plan: normalizedParsed.data,
      rawShape,
      recoveredByNormalizer: true,
      schemaIssueCodes: compactIssueCodes([...(options.schemaIssueCodes ?? []), ...directIssueCodes, ...normalized.issueCodes]),
    };
  }

  const failureReason = summarizeSemanticSchemaError(normalizedParsed.error);
  return {
    plan: createAgentSemanticTurnFallbackPlan(failureReason),
    failureReason,
    rawShape,
    recoveredByNormalizer: false,
    schemaIssueCodes: compactIssueCodes([
      ...(options.schemaIssueCodes ?? []),
      ...directIssueCodes,
      ...normalized.issueCodes,
      ...semanticIssueCodes(normalizedParsed.error),
    ]),
  };
}
