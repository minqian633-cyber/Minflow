import { z, ZodError } from "zod";
import type {
  AgentMessage,
  AgentRunStep,
  WorkflowAgentPlan,
  WorkflowAgentPlannerDraft,
  WorkflowAgentRunRequest,
  WorkflowAgentRunResponse,
} from "./agent-types";
import {
  parseVisualBriefReferenceImages,
  visualBriefReferenceImageSchema,
  workflowVisualBriefMetadataSchema,
} from "./visual-brief-schemas";
import { visualTaskContextPackSchema } from "./visual-task-context-pack";
import { agentBrainTurnMemorySchema } from "./agent-brain-turn-memory";
import {
  agentActiveTaskContextSchema,
  agentContextCandidateSchema,
  agentContextDecisionSchema,
  agentTaskCheckpointSchema,
  agentTurnEnvelopeSchema,
} from "./agent-task-context";

const workflowCanvasNodeKindSchema = z.enum(["text", "image", "annotation"]);
const workflowExecutableNodeKindSchema = z.enum(["text", "image"]);
const workflowRunStatusSchema = z.enum(["idle", "ready", "warning", "running", "success", "error", "cancelled"]);
const agentMessageRoleSchema = z.enum(["user", "assistant", "system"]);
const agentRunStatusSchema = z.enum(["queued", "running", "completed", "failed", "partially_failed", "requires_confirmation", "undone"]);
const agentTurnPhaseSchema = z.enum([
  "queued",
  "thinking",
  "proposed",
  "executing",
  "waiting_for_generation",
  "completed",
  "partially_failed",
  "failed",
  "cancelled",
]);
const agentTurnLifecycleSchema = z.object({
  version: z.literal(1),
  phase: agentTurnPhaseSchema,
  startedAt: z.string().min(1),
  updatedAt: z.string().min(1),
  completedAt: z.string().min(1).optional(),
});
const agentRunStepStatusSchema = z.enum(["pending", "running", "completed", "failed", "skipped"]);
const agentRunStepKindSchema = z.enum(["analysis", "planning", "patch", "tool_call", "message", "error"]);
const visualBriefTaskIntentSchema = z.enum([
  "visual_brief_generate",
  "visual_brief_correction",
  "visual_brief_continuation",
]);
const visualBriefTaskStatusSchema = z.enum(["scheduled", "running", "completed", "failed"]);
const agentImageGenerationSettingsSchema = z.object({
  model: z.string().trim().min(1).max(120).optional(),
  providerId: z.string().trim().min(1).max(120).optional(),
  aspectRatio: z.enum(["auto", "1:1", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "16:9", "9:16", "21:9", "9:21"]).optional(),
  quality: z.enum(["low", "medium", "high"]).optional(),
  resolution: z.enum(["1k", "2k", "4k"]).optional(),
  multiplier: z.enum(["1x", "2x", "4x", "8x"]).optional(),
});
const agentRunStepToolNameSchema = z.enum([
  "run_image_generation",
  "run_visual_reverse",
  "create_node",
  "update_node_data",
  "move_node",
  "create_edge",
  "delete_edge",
  "add_node_reference",
  "set_node_status",
  "show_notice",
  "run_template",
  "tool_call",
]);
const workflowAgentIntentSchema = z.enum([
  "create_text_node",
  "create_image_node",
  "create_image_variants",
  "update_prompt",
  "connect_nodes",
  "run_image_generation",
  "run_visual_reverse",
  "reverse_prompt_then_generate_variants",
  "build_hero_flow",
  "build_ecommerce_main_image_flow",
  "visual_brief_generate",
  "visual_brief_correction",
  "web_assisted_chat",
  "explain_workflow",
  "destructive_request",
  "reject_request",
  "unknown",
]);
const workflowAgentPlanSourceSchema = z.enum(["template", "llm", "brain", "fallback"]);
const workflowAgentTemplateIdSchema = z.enum([
  "personal_website_hero_flow",
  "image_variant_exploration_flow",
  "ecommerce_main_image_flow",
]);
const workflowAgentTemplateParamsSchema = z
  .object({
    siteGoal: z.string().trim().min(1).max(120).optional(),
    tone: z.string().trim().min(1).max(60).optional(),
    visualStyle: z.string().trim().min(1).max(80).optional(),
    variantCount: z.preprocess(
      (value) => {
        if (typeof value === "string" && value.trim()) return Number(value);
        return value;
      },
      z.number().int().min(1).max(5).optional()
    ),
    variationStyle: z.string().trim().min(1).max(80).optional(),
    shouldRunVisualReverse: z.preprocess((value) => {
      if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (["true", "1", "yes", "on"].includes(normalized)) return true;
        if (["false", "0", "no", "off"].includes(normalized)) return false;
      }
      return value;
    }, z.boolean().optional()),
    shouldRunImageGeneration: z.preprocess((value) => {
      if (typeof value === "string") {
        const normalized = value.trim().toLowerCase();
        if (["true", "1", "yes", "on"].includes(normalized)) return true;
        if (["false", "0", "no", "off"].includes(normalized)) return false;
      }
      return value;
    }, z.boolean().optional()),
    productType: z.string().trim().min(1).max(80).optional(),
    sellingPoints: z.string().trim().min(1).max(160).optional(),
  })
  .strict();
const plannerToolNameSchema = z.preprocess((value) => {
  let rawValue = value;
  if (Array.isArray(rawValue)) {
    rawValue = rawValue[0];
  }
  if (rawValue && typeof rawValue === "object") {
    const candidate = rawValue as { name?: unknown; tool?: unknown; value?: unknown };
    rawValue = candidate.name ?? candidate.tool ?? candidate.value ?? rawValue;
  }
  return rawValue == null ? undefined : String(rawValue);
}, z.string().trim().min(1).max(120).optional());
const plannerTargetSchema = z.preprocess((value) => {
  if (value == null) return undefined;
  return String(value);
}, z.string().trim().min(1).max(120).optional());
const optionalPlanStringSchema = z.preprocess(
  (value) => (value == null ? undefined : value),
  z.string().trim().min(1).max(120).optional()
);

const nodeReferenceSummarySchema = z.object({
  sourceNodeId: z.string().min(1),
  sourceNodeKind: workflowCanvasNodeKindSchema,
  label: z.string().min(1),
  title: z.string().min(1),
  hasImage: z.boolean(),
  imageName: z.string().min(1).optional(),
});

const canvasNodeSummarySchema = z.object({
  id: z.string().min(1),
  kind: workflowCanvasNodeKindSchema,
  title: z.string().min(1),
  eyebrow: z.string().default(""),
  status: workflowRunStatusSchema,
  position: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  size: z
    .object({
      width: z.number().finite().optional(),
      height: z.number().finite().optional(),
    })
    .optional(),
  prompt: z.string().default(""),
  model: z.string().default(""),
  mode: z.string().optional(),
  imageSummary: z
    .object({
      imageName: z.string().min(1).optional(),
      hasImage: z.boolean(),
      hasUsableImage: z.boolean().optional(),
      width: z.number().finite().optional(),
      height: z.number().finite().optional(),
      sourceKind: z.string().min(1).optional(),
      sourceLabel: z.string().min(1).optional(),
      usableImage: z
        .object({
          source: z.enum(["history", "artifact", "output", "node", "param_url", "param_artifact"]),
          imageUrl: z.string().min(1).optional(),
          artifactId: z.string().min(1).optional(),
        })
        .optional(),
    })
    .optional(),
  referenceCount: z.number().int().min(0).default(0),
  references: z.array(nodeReferenceSummarySchema).default([]),
  visualBrief: workflowVisualBriefMetadataSchema.optional(),
  imageGenerationSettings: agentImageGenerationSettingsSchema.optional(),
});

const canvasEdgeSummarySchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
});

const canvasContextSchema = z.object({
  selectedNodeIds: z.array(z.string().min(1)).default([]),
  selectedEdgeIds: z.array(z.string().min(1)).default([]),
  focusedNodeId: z.string().min(1).nullable().default(null),
  viewport: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
    zoom: z.number().finite(),
  }),
  nodes: z.array(canvasNodeSummarySchema).default([]),
  edges: z.array(canvasEdgeSummarySchema).default([]),
});

const visualBriefTaskRefSchema = z.object({
  taskId: z.string().trim().min(1).max(200),
  runId: z.string().trim().min(1).max(200).optional(),
  userMessageId: z.string().trim().min(1).max(200),
  assistantMessageId: z.string().trim().min(1).max(200).optional(),
  intent: visualBriefTaskIntentSchema,
  status: visualBriefTaskStatusSchema,
  originalUserMessage: z.string().trim().min(1).max(12000),
  finalImagePrompt: z.string().trim().min(1).max(12000).optional(),
  sourceReferenceNodeIds: z.array(z.string().trim().min(1).max(200)).max(16).default([]),
  generatedNodeIds: z.array(z.string().trim().min(1).max(200)).max(16).default([]),
  primaryGeneratedNodeId: z.string().trim().min(1).max(200).optional(),
  baseTaskId: z.string().trim().min(1).max(200).optional(),
  correctionOfNodeId: z.string().trim().min(1).max(200).optional(),
  imageGenerationSettings: agentImageGenerationSettingsSchema.optional(),
  createdAt: z.string().trim().min(1).max(80),
  updatedAt: z.string().trim().min(1).max(80).optional(),
});

const imageQuestionContextSchema = z
  .object({
    type: z.literal("image_question"),
    status: z.enum(["success", "failed"]),
    sourceNodeId: z.string().trim().min(1).max(240).optional(),
    sourceImageId: z.string().trim().min(1).max(240).optional(),
    imageSource: z.enum(["message_image", "selected_image", "current_image", "unknown"]).optional(),
    hasReadableImage: z.boolean(),
    answerSummary: z.string().trim().min(1).max(1000).optional(),
    createdAt: z.string().trim().min(1).max(80),
  })
  .strict();

const visualAgentGenerationPlanSchema = z
  .object({
    type: z.literal("visual_agent_generation"),
    status: z.enum(["executed", "failed"]),
    source: z.literal("turn_planner"),
    planId: z.string().trim().min(1).max(200),
    originalUserMessage: z.string().trim().min(1).max(12000),
    mode: z.enum(["new_images", "variants", "optimized_from_analysis", "same_type_as_previous", "reference_based"]),
    count: z.number().int().min(1).max(4),
    promptTitles: z.array(z.string().trim().min(1).max(120)).max(4).default([]),
    generatedNodeIds: z.array(z.string().trim().min(1).max(240)).max(4).default([]),
    sourceReferenceNodeIds: z.array(z.string().trim().min(1).max(240)).max(8).default([]),
    createdAt: z.string().trim().min(1).max(80),
  })
  .strict();

const workflowAgentVisualBriefTaskInputSchema = z.object({
  taskId: z.string().trim().min(1).max(200),
  parentTaskId: z.string().trim().min(1).max(200).optional(),
  intent: visualBriefTaskIntentSchema,
});

const agentMessageSchema = z.object({
  id: z.string().min(1),
  role: agentMessageRoleSchema,
  content: z.string(),
  createdAt: z.string().min(1),
  runId: z.string().min(1).optional(),
  visualBriefTaskRefs: z.array(visualBriefTaskRefSchema).max(4).optional(),
  imageQuestionContext: imageQuestionContextSchema.optional(),
  visualAgentGenerationPlan: visualAgentGenerationPlanSchema.optional(),
  brainTurn: agentBrainTurnMemorySchema.optional(),
  contextDecision: agentContextDecisionSchema.optional(),
  taskCheckpoint: agentTaskCheckpointSchema.optional(),
});

const agentPatchSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create_node"),
    nodeId: z.string().min(1),
    nodeKind: workflowExecutableNodeKindSchema,
    position: z
      .object({
        x: z.number().finite(),
        y: z.number().finite(),
      })
      .optional(),
    node: z.object({
      title: z.string().max(120).optional(),
      eyebrow: z.string().max(120).optional(),
      prompt: z.string().max(8000).optional(),
      model: z.string().max(120).optional(),
      mode: z.string().max(120).optional(),
      status: workflowRunStatusSchema.optional(),
      visualBrief: workflowVisualBriefMetadataSchema.optional(),
      imageGenerationSettings: agentImageGenerationSettingsSchema.optional(),
    }),
  }),
  z.object({
    op: z.literal("update_node_data"),
    nodeId: z.string().min(1),
    dataPatch: z.object({
      title: z.string().max(120).optional(),
      eyebrow: z.string().max(120).optional(),
      prompt: z.string().max(8000).optional(),
      model: z.string().max(120).optional(),
      mode: z.string().max(120).optional(),
      status: workflowRunStatusSchema.optional(),
    }),
  }),
  z.object({
    op: z.literal("move_node"),
    nodeId: z.string().min(1),
    position: z.object({
      x: z.number().finite(),
      y: z.number().finite(),
    }),
  }),
  z.object({
    op: z.literal("create_edge"),
    edgeId: z.string().min(1).optional(),
    sourceNodeId: z.string().min(1),
    targetNodeId: z.string().min(1),
  }),
  z.object({
    op: z.literal("delete_edge"),
    edgeId: z.string().min(1),
  }),
  z.object({
    op: z.literal("add_node_reference"),
    nodeId: z.string().min(1),
    sourceNodeId: z.string().min(1),
  }),
  z.object({
    op: z.literal("set_node_status"),
    nodeId: z.string().min(1),
    status: workflowRunStatusSchema,
  }),
  z.object({
    op: z.literal("show_notice"),
    message: z.string().min(1).max(240),
  }),
]);

const agentToolCallSchema = z.discriminatedUnion("name", [
  z.object({
    id: z.string().min(1),
    name: z.literal("run_image_generation"),
    arguments: z.object({
      nodeId: z.string().min(1),
      runId: z.string().trim().min(1).max(240).optional(),
      batchId: z.string().trim().min(1).max(240).optional(),
      batchItemId: z.string().trim().min(1).max(240).optional(),
      batchIndex: z.number().int().min(1).max(8).optional(),
      batchCount: z.number().int().min(1).max(8).optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    name: z.literal("run_visual_reverse"),
    arguments: z.object({
      nodeId: z.string().min(1),
    }),
  }),
]);

const workflowAgentPlanStepSchema = z.object({
  kind: agentRunStepKindSchema,
  title: z.string().min(1).max(120),
  detail: z.string().max(500).optional(),
  status: agentRunStepStatusSchema.optional(),
});

const workflowAgentPlanActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("create_node"),
    nodeId: z.string().trim().min(1).max(60),
    nodeKind: workflowExecutableNodeKindSchema,
    title: z.string().trim().min(1).max(120).optional(),
    eyebrow: z.string().trim().min(1).max(120).optional(),
    prompt: z.string().max(8000).optional(),
    model: z.string().trim().min(1).max(120).optional(),
    mode: z.string().trim().min(1).max(120).optional(),
    status: workflowRunStatusSchema.optional(),
    sourceNodeId: optionalPlanStringSchema,
    connectFromSource: z.boolean().optional(),
    addReferenceFromSource: z.boolean().optional(),
    offsetX: z.number().int().min(-2000).max(2000).optional(),
    offsetY: z.number().int().min(-2000).max(2000).optional(),
  }),
  z.object({
    type: z.literal("update_node_prompt"),
    target: plannerTargetSchema,
    nodeId: z.string().trim().min(1).max(120).optional(),
    prompt: z.string().trim().min(1).max(8000),
    status: workflowRunStatusSchema.optional(),
  }),
  z.object({
    type: z.literal("create_edge"),
    sourceNodeId: optionalPlanStringSchema,
    targetNodeId: optionalPlanStringSchema,
  }),
  z.object({
    type: z.literal("add_node_reference"),
    nodeId: optionalPlanStringSchema,
    sourceNodeId: optionalPlanStringSchema,
  }),
  z.object({
    type: z.literal("run_tool"),
    toolName: plannerToolNameSchema,
    nodeId: optionalPlanStringSchema,
  }),
  z.object({
    type: z.literal("show_notice"),
    message: z.string().trim().min(1).max(240),
  }),
  z.object({
    type: z.literal("refuse"),
    message: z.string().trim().min(1).max(240),
  }),
]);

const workflowAgentPlannerDraftSchema = z
  .object({
    intent: workflowAgentIntentSchema,
    templateId: workflowAgentTemplateIdSchema.optional(),
    templateParams: workflowAgentTemplateParamsSchema.optional(),
    summary: z.string().trim().min(1).max(400),
    previewSummary: z.string().trim().min(1).max(400).optional(),
    recommendedNextActions: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
    steps: z.array(workflowAgentPlanStepSchema).min(1).max(8),
    actions: z.array(workflowAgentPlanActionSchema).max(16).default([]),
    requiresConfirmation: z.boolean().default(false),
  })
  .superRefine((plan, ctx) => {
    const createNodeCount = plan.actions.filter((action) => action.type === "create_node").length;
    if (createNodeCount > 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Planner cannot create more than 5 nodes in one run.",
      });
    }

    const toolCallCount = plan.actions.filter((action) => action.type === "run_tool").length;
    if (toolCallCount > 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Planner cannot schedule more than 3 tool calls in one run.",
      });
    }

    const destructiveIntent = plan.intent === "destructive_request";
    if (destructiveIntent && !plan.actions.some((action) => action.type === "refuse")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Destructive requests must be refused or gated before execution.",
      });
    }

    const hasExecutableAction = plan.actions.some((action) => action.type !== "show_notice" && action.type !== "refuse");
    if (
      !hasExecutableAction &&
      !plan.templateId &&
      plan.intent !== "reject_request" &&
      plan.intent !== "destructive_request" &&
      plan.intent !== "unknown"
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Executable intents must include at least one executable action.",
      });
    }
  });

const workflowAgentPlanSchema = z
  .object({
    source: workflowAgentPlanSourceSchema,
    intent: workflowAgentIntentSchema,
    templateId: workflowAgentTemplateIdSchema.optional(),
    templateName: z.string().trim().min(1).max(120).optional(),
    templateParams: workflowAgentTemplateParamsSchema.optional(),
    summary: z.string().trim().min(1).max(400),
    previewSummary: z.string().trim().min(1).max(400).optional(),
    recommendedNextActions: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
    estimatedNodeCount: z.number().int().min(0).max(12).optional(),
    estimatedToolCallCount: z.number().int().min(0).max(12).optional(),
    steps: z.array(workflowAgentPlanStepSchema).min(1).max(12),
    actions: z.array(workflowAgentPlanActionSchema).max(16),
    patches: z.array(agentPatchSchema).max(56),
    toolCalls: z.array(agentToolCallSchema).max(8),
    executionSteps: z.lazy(() => z.array(agentRunStepSchema).max(16)).optional(),
    requiresConfirmation: z.boolean(),
  })
  .superRefine((plan, ctx) => {
    const executionPatches = (plan.executionSteps ?? []).flatMap((step) => step.patches ?? []);
    const executionToolCalls = (plan.executionSteps ?? []).flatMap((step) => step.toolCalls ?? []);
    const allPatches = [...plan.patches, ...executionPatches];
    const allToolCalls = [...plan.toolCalls, ...executionToolCalls];
    const brainImageToolCalls = allToolCalls.filter((toolCall) => toolCall.name === "run_image_generation");
    const maxTopLevelPatchCount = plan.source === "brain" ? 56 : 32;
    if (plan.patches.length > maxTopLevelPatchCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Plan cannot contain more than ${maxTopLevelPatchCount} top-level patches.`,
      });
    }
    const createNodeCount = allPatches.filter((patch) => patch.op === "create_node").length;
    const maxNodeCount = plan.source === "template" || plan.source === "brain" ? 8 : 5;
    if (createNodeCount > maxNodeCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Plan cannot create more than ${maxNodeCount} nodes in one run.`,
      });
    }
    if (plan.source === "brain" && brainImageToolCalls.length > 0) {
      const expectedCount = brainImageToolCalls.length;
      const firstRunId = brainImageToolCalls[0]?.arguments.runId;
      const firstBatchId = brainImageToolCalls[0]?.arguments.batchId;
      const hasValidBatchProtocol = brainImageToolCalls.every(
        (toolCall, index) =>
          Boolean(toolCall.arguments.runId) &&
          toolCall.arguments.runId === firstRunId &&
          Boolean(toolCall.arguments.batchId) &&
          toolCall.arguments.batchId === firstBatchId &&
          Boolean(toolCall.arguments.batchItemId) &&
          toolCall.arguments.batchItemId === toolCall.id &&
          toolCall.arguments.batchIndex === index + 1 &&
          toolCall.arguments.batchCount === expectedCount
      );
      if (!hasValidBatchProtocol) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["toolCalls"],
          message: "Brain image tool calls must contain one complete ordered batch protocol.",
        });
      }
    }

    const deleteEdgeCount = allPatches.filter((patch) => patch.op === "delete_edge").length;
    if (deleteEdgeCount > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Planner cannot delete multiple edges in one run.",
      });
    }
    if (deleteEdgeCount > 0 && !plan.requiresConfirmation) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Destructive patches must require confirmation.",
      });
    }

    if ((plan.intent === "reject_request" || plan.intent === "destructive_request" || plan.intent === "unknown") && (allPatches.length > 0 || allToolCalls.length > 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Rejected or unknown plans must not carry executable patches or tool calls.",
      });
    }

    if (allToolCalls.length > 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Plan cannot schedule more than 8 tool calls in one run.",
      });
    }
  });

const agentWebSearchDiagnosticsSchema = z.object({
  webSearchEnabled: z.boolean(),
  webSearchAttempted: z.boolean(),
  webSearchUsed: z.boolean(),
  webSearchRoute: z.enum(["disabled", "normal_chat", "web_assisted_chat"]),
  webAssistedChatAttempted: z.boolean().optional(),
  webSearchToolUsed: z.boolean().optional(),
  webSearchProvider: z.string().trim().min(1).max(120).optional(),
  webSearchFailureCategory: z
    .enum([
      "disabled",
      "not_needed",
      "visual_route",
      "image_web_combo_unsupported",
      "provider_not_configured",
      "provider_unsupported",
      "provider_auth_failed",
      "provider_rate_limited",
      "provider_timeout",
      "provider_bad_response",
      "provider_circuit_open",
      "fallback_normal_chat",
      "unknown",
      "provider_unconfigured",
      "unsupported",
      "upstream_error",
      "timeout",
      "response_parse_failed",
    ])
    .optional(),
  sourceCount: z.number().int().min(0).max(50).optional(),
  explicitFreshIntent: z.boolean().optional(),
  webSearchEligibilityReason: z.string().trim().min(1).max(120).optional(),
  webSearchFallback: z.enum(["normal_chat"]).optional(),
});

const workflowAgentRunDiagnosticsSchema = z
  .object({
    webSearch: agentWebSearchDiagnosticsSchema.optional(),
  })
  .strict();

const agentRunStepSchema = z.object({
  id: z.string().min(1),
  stepId: z.string().min(1),
  kind: agentRunStepKindSchema,
  title: z.string().min(1),
  detail: z.string().optional(),
  status: agentRunStepStatusSchema,
  description: z.string().optional(),
  actionType: z.enum(["patch", "tool_call", "message", "plan"]).optional(),
  startedAt: z.string().min(1).optional(),
  completedAt: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  toolName: agentRunStepToolNameSchema.optional(),
  displayName: z.string().min(1).optional(),
  targetNodeId: z.string().min(1).optional(),
  targetNodeTitle: z.string().min(1).optional(),
  durationMs: z.number().nonnegative().optional(),
  errorCode: z.string().min(1).optional(),
  errorMessage: z.string().min(1).optional(),
  retryable: z.boolean().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
  output: z.record(z.string(), z.unknown()).optional(),
  dependsOn: z.array(z.string().min(1)).optional(),
  patches: z.array(agentPatchSchema).max(16).optional(),
  toolCalls: z.array(agentToolCallSchema).max(4).optional(),
});

const agentRunSchema = z.object({
  id: z.string().min(1),
  status: agentRunStatusSchema,
  turnLifecycle: agentTurnLifecycleSchema.optional(),
  userMessage: z.string().min(1),
  createdAt: z.string().min(1),
  completedAt: z.string().min(1).optional(),
  steps: z.array(agentRunStepSchema),
  intent: workflowAgentIntentSchema.optional(),
  summary: z.string().max(400).optional(),
  planSource: workflowAgentPlanSourceSchema.optional(),
  templateId: workflowAgentTemplateIdSchema.optional(),
  templateName: z.string().trim().min(1).max(120).optional(),
  templateParams: workflowAgentTemplateParamsSchema.optional(),
  recommendedNextActions: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  previewSummary: z.string().trim().min(1).max(400).optional(),
});

const workflowAgentRunResponseSchema = z.object({
  run: agentRunSchema,
  assistantMessage: agentMessageSchema,
  plan: workflowAgentPlanSchema,
  patches: z.array(agentPatchSchema),
  toolCalls: z.array(agentToolCallSchema),
  requiresConfirmation: z.boolean(),
  diagnostics: workflowAgentRunDiagnosticsSchema.optional(),
});

export function parseWorkflowAgentRunRequest(body: unknown): WorkflowAgentRunRequest {
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  return z
    .object({
      message: z.string().trim().min(1),
      canvasContext: canvasContextSchema,
      conversation: z.array(agentMessageSchema).optional(),
      options: z
        .object({
            dryRun: z.boolean().optional(),
            plannerModel: z.string().trim().min(1).max(120).optional(),
            plannerModelConfigId: z.string().trim().min(1).max(160).optional(),
            plannerProviderId: z.string().trim().min(1).max(100).optional(),
            visualBriefReferenceImages: z
              .array(visualBriefReferenceImageSchema)
              .max(8)
              .optional()
              .transform((value) => (value ? parseVisualBriefReferenceImages(value) : undefined)),
            visualBriefPlannerMessage: z.string().trim().min(1).max(12000).optional(),
            visualBriefCorrection: z
              .object({
                targetNodeId: z.string().trim().min(1).max(200),
                userFeedback: z.string().trim().min(1).max(2000),
              })
              .optional(),
            visualBriefTask: workflowAgentVisualBriefTaskInputSchema.optional(),
            imageGenerationSettings: agentImageGenerationSettingsSchema.optional(),
            visualTaskContextPack: visualTaskContextPackSchema.optional(),
            activeTaskContext: agentActiveTaskContextSchema.optional(),
            turnEnvelope: agentTurnEnvelopeSchema.optional(),
            contextCandidates: z.array(agentContextCandidateSchema).max(32).optional(),
            webSearchEnabled: z.boolean().optional(),
          })
          .optional(),
    })
    .parse({
      message: raw.message,
      canvasContext: raw.canvasContext ?? raw.context,
      conversation: raw.conversation,
      options: raw.options,
    });
}

export function parseWorkflowAgentPlannerDraft(input: unknown): WorkflowAgentPlannerDraft {
  return workflowAgentPlannerDraftSchema.parse(input);
}

export function parseWorkflowAgentPlan(input: unknown): WorkflowAgentPlan {
  return workflowAgentPlanSchema.parse(input);
}

export function serializeWorkflowAgentRunResponse(response: WorkflowAgentRunResponse) {
  return workflowAgentRunResponseSchema.parse({
    run: response.run,
    assistantMessage: response.assistantMessage,
    plan: response.plan,
    patches: response.patches,
    toolCalls: response.toolCalls,
    requiresConfirmation: response.requiresConfirmation,
    diagnostics: response.diagnostics,
  });
}

export function createAgentRunStep(step: AgentRunStep): AgentRunStep {
  return agentRunStepSchema.parse(step);
}

export function parseWorkflowAgentConversation(messages: unknown): AgentMessage[] {
  return z.array(agentMessageSchema).parse(messages);
}

export function summarizeWorkflowAgentSchemaError(error: unknown) {
  if (!(error instanceof ZodError)) {
    return error instanceof Error ? error.message : "Unknown schema validation error";
  }

  return error.issues
    .slice(0, 4)
    .map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : "root"}: ${issue.message}`)
    .join("; ");
}

export function getWorkflowAgentRequestValidationMessage(error: unknown): string | undefined {
  if (!(error instanceof ZodError)) return undefined;

  const paths = error.issues.map((issue) => issue.path.join("."));
  if (paths.some((path) => path.startsWith("options.contextCandidates"))) {
    return "Agent 当前任务上下文无效，请重新发送这条消息。";
  }

  if (
    paths.some(
      (path) =>
        path.startsWith("options.visualBriefReferenceImages") ||
        path.startsWith("options.visualTaskContextPack")
    )
  ) {
    return "Agent 无法读取引用图片信息，请重新引用图片后再试。";
  }

  if (paths.some((path) => path === "canvasContext" || path.startsWith("canvasContext."))) {
    return "Agent 无法读取当前画布状态，请刷新画布后再试。";
  }

  return "Agent 请求内容不完整，请检查输入后再试。";
}
