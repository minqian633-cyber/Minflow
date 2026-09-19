import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import { createAgentRunStep, parseWorkflowAgentPlan, summarizeWorkflowAgentSchemaError } from "./agent-schemas";
import {
  createAgentTurnLifecycleForStatus,
  transitionAgentTurnLifecycle,
} from "./agent-turn-lifecycle";
import { planWorkflowAgentWithLlm } from "./agent-planner";
import {
  buildWorkflowAgentTemplatePlan,
  getWorkflowAgentTemplate,
  matchWorkflowAgentTemplate,
} from "./agent-templates";
import { planVisualBrief } from "./visual-brief-planner";
import { buildVisualBriefCorrectionPrompt } from "./visual-brief-correction";
import { isBlobVisualBriefImageUrl } from "./visual-brief-schemas";
import { buildVisualTaskIRFromVisualIntent } from "./visual-task-ir-builder";
import { compileFinalImagePromptFromVisualTaskIR } from "./visual-task-ir";
import { routeVisualIntent } from "./visual-intent-router";
import { planVisualTaskWithGPT } from "./visual-task-planner";
import { validateFinalImagePromptForImageGeneration } from "./final-image-prompt-validator";
import {
  decideVisualTaskRoute,
  type VisualAgentSemanticTurnDryRunDiagnostic,
  type VisualAgentTurnPlannerDryRunDiagnostic,
  type VisualTaskGatewayDecision,
  type VisualTaskRuntimeDiagnostic,
  type VisualTaskSemanticTakeoverRoute,
} from "./visual-task-gateway";
import { planSemanticTurn, type AgentSemanticTurnPlannerResult } from "./agent-semantic-turn-planner";
import type { AgentSemanticExecutionIntent, AgentSemanticTurnPlan } from "./agent-semantic-turn-schemas";
import { runAgentBrainTurnPrimary } from "./agent-brain-shadow";
import type { AgentBrainTurnPlannerResult } from "./agent-brain-turn-planner";
import { createAgentContextDecisionFromBrainTurn } from "./agent-task-ledger";
import { validateAgentContextDecision, type AgentContextCandidate, type AgentTurnEnvelope, type AgentActiveTaskContext } from "./agent-task-context";
import { compileAgentBrainAction } from "./agent-brain-action-compiler";
import { ensureIndependentImagePrompt } from "./image-prompt-constraints";
import {
  createAgentBrainExecutionMemory,
  createAgentBrainProposalMemory,
  resolveLatestAgentBrainPendingPlan,
  sanitizeAgentBrainTurnMemory,
  type AgentBrainPendingPlanRecord,
} from "./agent-brain-turn-memory";
import { planTextToImage } from "./visual-text-to-image-planner";
import { validateTextToImagePlan, type TextToImagePlan } from "./visual-text-to-image-schemas";
import {
  classifyImageQuestionImageUrlKind,
  collectImageQuestionImages,
  getImageQuestionTransportFailureDiagnostics,
  planImageQuestion,
  type ImageQuestionImageUrlKind,
  type ImageQuestionPlan,
} from "./image-question-planner";
import { planNormalChatAnswer } from "./normal-chat-planner";
import { planWebAssistedChatAnswer } from "./web-assisted-chat-planner";
import { decideWebAssistedChatEligibility, hasExplicitFreshIntent } from "./web-search-decision";
import { planVisualAgentTurn } from "./visual-agent-turn-planner";
import type { VisualAgentTurnPlan } from "./visual-agent-turn-schemas";
import {
  isExplicitNewTextToImageDecision,
  type VisualTaskSwitchingDecision,
} from "./visual-task-switching-policy";
import type {
  AgentCanvasContext,
  AgentCanvasNodeSummary,
  AgentImageGenerationSettings,
  ImageQuestionContext,
  ImageQuestionContextSource,
  AgentMessage,
  AgentPatch,
  AgentRun,
  AgentRunStatus,
  AgentRunStep,
  AgentToolCall,
  AgentWebSearchDiagnostics,
  WorkflowAgentIntent,
  WorkflowAgentPlan,
  WorkflowAgentPlannerDraft,
  WorkflowAgentRunRequest,
  WorkflowAgentRunResponse,
  VisualAgentGenerationPlanRef,
  WorkflowAgentVisualBriefTaskInput,
} from "./agent-types";
import type { VisualBriefPlan, VisualBriefReferenceImage, WorkflowVisualBriefMetadata } from "./visual-brief-types";
import type { VisualTaskContextImage, VisualTaskContextPack } from "./visual-task-context-pack";
import type { VisualTaskPlan, VisualTaskPlanReferenceRole } from "./visual-task-plan-schemas";
import type { VisualIntentContextPack, VisualIntentDecision } from "./visual-intent-types";

type RunWorkflowAgentOrchestratorInput = Pick<
  WorkflowAgentRunRequest,
  "message" | "canvasContext" | "conversation" | "options"
> & {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  requestOrigin?: string;
};

const TEMPLATE_PLAN_SOURCE = "template" as const;
const LLM_PLAN_SOURCE = "llm" as const;
const FALLBACK_PLAN_SOURCE = "fallback" as const;
const DEV_LOG_ENABLED =
  typeof process !== "undefined" && process.env?.NODE_ENV === "development";

function nowIso() {
  return new Date().toISOString();
}

function createId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

function clampText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function normalizeMessage(message: string) {
  return message.toLowerCase().replace(/\s+/g, "");
}

function logPlannerEvent(event: string, detail: Record<string, unknown>) {
  if (!DEV_LOG_ENABLED) return;
  console.info("[workflow-agent]", { event, ...detail });
}

function makePlanStep(
  kind: WorkflowAgentPlan["steps"][number]["kind"],
  title: string,
  detail?: string,
  status: WorkflowAgentPlan["steps"][number]["status"] = "completed"
) {
  return { kind, title, detail, status };
}

function makeExecutionStep(input: {
  stepId: string;
  kind: AgentRunStep["kind"];
  title: string;
  detail?: string;
  status?: AgentRunStep["status"];
  actionType?: AgentRunStep["actionType"];
  dependsOn?: string[];
  patches?: AgentPatch[];
  toolCalls?: AgentToolCall[];
  input?: Record<string, unknown>;
}) {
  return createAgentRunStep({
    id: input.stepId,
    stepId: input.stepId,
    kind: input.kind,
    title: input.title,
    detail: input.detail,
    description: input.detail,
    status: input.status ?? "pending",
    actionType: input.actionType,
    dependsOn: input.dependsOn,
    patches: input.patches,
    toolCalls: input.toolCalls,
    input: input.input,
  });
}

function createRun(userMessage: string, plan: WorkflowAgentPlan, runId?: string): AgentRun {
  const createdAt = nowIso();
  const steps: AgentRunStep[] =
    plan.executionSteps?.length
      ? plan.executionSteps.map((step) =>
          createAgentRunStep({
            ...step,
            stepId: step.stepId || step.id,
            id: step.id || step.stepId,
            description: step.description ?? step.detail,
            status: step.status ?? "pending",
          })
        )
      : plan.steps.map((step) =>
          createAgentRunStep({
            id: createId("agent_step"),
            stepId: createId("agent_step_ref"),
            kind: step.kind,
            title: step.title,
            detail: step.detail,
            description: step.detail,
            status: step.status ?? "completed",
            actionType: step.kind === "patch" ? "patch" : step.kind === "tool_call" ? "tool_call" : "plan",
          })
        );

  const hasRefusal = plan.actions.some((action) => action.type === "refuse");
  const hasPendingExecution = Boolean(
    plan.executionSteps?.length || plan.patches.length || plan.toolCalls.length
  );
  let status: AgentRunStatus = hasPendingExecution ? "queued" : "completed";
  if (plan.requiresConfirmation) {
    status = "requires_confirmation";
  } else if (
    hasRefusal ||
    plan.intent === "reject_request" ||
    plan.intent === "destructive_request" ||
    plan.source === FALLBACK_PLAN_SOURCE
  ) {
    status = "failed";
  }

  return {
    id: runId ?? createId("agent_run"),
    status,
    turnLifecycle: createAgentTurnLifecycleForStatus(status, createdAt),
    userMessage,
    createdAt,
    completedAt: status === "completed" || status === "failed" ? createdAt : undefined,
    steps,
    intent: plan.intent,
    summary: plan.summary,
    planSource: plan.source,
    templateId: plan.templateId,
    templateName: plan.templateName,
    templateParams: plan.templateParams,
    recommendedNextActions: plan.recommendedNextActions,
    previewSummary: plan.previewSummary,
  };
}

function createAssistantMessage(runId: string, content: string): AgentMessage {
  return {
    id: createId("agent_msg"),
    role: "assistant",
    content,
    createdAt: nowIso(),
    runId,
  };
}

function getNodeByPreference(
  context: AgentCanvasContext,
  predicate?: (node: AgentCanvasNodeSummary) => boolean
) {
  const preferredIds = [context.focusedNodeId, ...context.selectedNodeIds].filter(
    (id): id is string => Boolean(id)
  );
  const preferredNodes = preferredIds
    .map((id) => context.nodes.find((node) => node.id === id))
    .filter((node): node is AgentCanvasNodeSummary => Boolean(node));

  if (!predicate) return preferredNodes[0] ?? null;
  return preferredNodes.find(predicate) ?? context.nodes.find(predicate) ?? null;
}

function buildNodePosition(
  context: AgentCanvasContext,
  fallbackOffsetX = 80,
  fallbackOffsetY = 80,
  anchorNodeId?: string
) {
  const anchorNode = anchorNodeId
    ? context.nodes.find((node) => node.id === anchorNodeId) ?? null
    : getNodeByPreference(context);
  if (anchorNode) {
    return {
      x: anchorNode.position.x + fallbackOffsetX,
      y: anchorNode.position.y + fallbackOffsetY,
    };
  }

  return {
    x: context.viewport.x + 120,
    y: context.viewport.y + 120,
  };
}

function improvePrompt(prompt: string, kind: AgentCanvasNodeSummary["kind"]) {
  const base = prompt.trim();
  if (!base) {
    return kind === "image"
      ? "高级科技感海报，主体明确，画面克制，光影干净，材质真实，构图完整，适合高质量视觉生成。"
      : "请把这段内容改得更专业、更具体，也更适合后续视觉生成与执行。";
  }

  if (kind === "image") {
    return `${base}\n\n补充要求：提升高级科技感、构图完整度、空间层次、材质真实感和海报完成度，避免普通模板感。`;
  }

  return `${base}\n\n补充要求：把语气调整得更适合生成高级科技感海报，表达更专业，画面指向更清晰，同时保留可执行性。`;
}

function explainWorkflow(context: AgentCanvasContext) {
  const textNodes = context.nodes.filter((node) => node.kind === "text");
  const imageNodes = context.nodes.filter((node) => node.kind === "image");
  const selectedNodes = context.nodes.filter((node) => context.selectedNodeIds.includes(node.id));
  const runningNodes = context.nodes.filter((node) => node.status === "running");
  const erroredNodes = context.nodes.filter((node) => node.status === "error");
  const referencedNodes = context.nodes.filter((node) => node.referenceCount > 0);

  const selectedSummary =
    selectedNodes.length > 0
      ? `当前选中：${selectedNodes.map((node) => `${node.title}(${node.kind})`).join("、")}`
      : "当前没有选中节点。";

  return [
    `当前画布共有 ${context.nodes.length} 个节点、${context.edges.length} 条连线。`,
    `其中 text 节点 ${textNodes.length} 个，image 节点 ${imageNodes.length} 个。`,
    selectedSummary,
    referencedNodes.length > 0 ? `有 ${referencedNodes.length} 个节点带 reference，说明它们会读取上游内容。` : "当前还没有 reference 关系。",
    runningNodes.length > 0 ? `正在运行的节点：${runningNodes.map((node) => node.title).join("、")}` : "",
    erroredNodes.length > 0 ? `需要关注的错误节点：${erroredNodes.map((node) => node.title).join("、")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildResponse(message: string, plan: WorkflowAgentPlan, runId?: string): WorkflowAgentRunResponse {
  const validatedPlan = parseWorkflowAgentPlan(plan);
  logPlannerEvent("plan_ready", {
    planSource: validatedPlan.source,
    intent: validatedPlan.intent,
    actionCount: validatedPlan.actions.length,
    patchCount: validatedPlan.patches.length,
    toolCallCount: validatedPlan.toolCalls.length,
    executionStepCount: validatedPlan.executionSteps?.length ?? 0,
    requiresConfirmation: validatedPlan.requiresConfirmation,
  });

  const run = createRun(message, validatedPlan, runId);
  const baseAssistantText =
    validatedPlan.actions.find((action) => action.type === "refuse")?.message ??
    (validatedPlan.requiresConfirmation ? validatedPlan.previewSummary ?? validatedPlan.summary : validatedPlan.summary);
  const assistantText = validatedPlan.recommendedNextActions?.length
    ? `${baseAssistantText}\n\n接下来你可以：\n${validatedPlan.recommendedNextActions.map((item) => `- ${item}`).join("\n")}`
    : baseAssistantText;
  const assistantMessage = createAssistantMessage(run.id, assistantText);

  return {
    run,
    assistantMessage,
    plan: validatedPlan,
    patches: validatedPlan.patches,
    toolCalls: validatedPlan.toolCalls,
    requiresConfirmation: validatedPlan.requiresConfirmation,
  };
}

function withAssistantMessageContent(response: WorkflowAgentRunResponse, content: string): WorkflowAgentRunResponse {
  return {
    ...response,
    assistantMessage: {
      ...response.assistantMessage,
      content,
    },
  };
}

function canApplyAgentBrainPrimaryResponse(
  input: RunWorkflowAgentOrchestratorInput,
  result: AgentBrainTurnPlannerResult
) {
  if (result.failureReason) return false;
  if (result.plan.decision === "reply" && input.options?.webSearchEnabled === true) return false;
  return true;
}

function shouldBlockOnInvalidAgentBrainOutput(result: AgentBrainTurnPlannerResult) {
  if (!result.failureReason) return false;
  // Brain output is an accelerator, not the only conversational path. Let the
  // existing semantic/gateway planners handle malformed or unavailable Brain
  // responses; only block when the Brain referenced an id outside the supplied
  // context, because that could attach a generated node to the wrong source.
  return result.schemaIssueCodes.includes("unknown_reference_id");
}

function buildAgentBrainMessagePlan(result: AgentBrainTurnPlannerResult): WorkflowAgentPlan {
  const decision = result.plan.decision;
  const decisionDetail =
    decision === "propose"
      ? "大脑已完成图片分析并保存待执行方案，本轮不修改画布。"
      : decision === "clarify"
        ? "大脑判断缺少必要目标或上下文，本轮只提出澄清问题。"
        : "大脑判断本轮只需自然回答，不执行画布操作。";

  return {
    source: "brain",
    intent: "explain_workflow",
    summary: clampText(result.plan.intentSummary, 400),
    steps: [
      makePlanStep("analysis", "理解用户意图", decisionDetail),
      makePlanStep("message", "返回自然回答", "只返回 assistant 文本。"),
    ],
    actions: [],
    patches: [],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildAgentBrainImageQuestionContext(
  result: AgentBrainTurnPlannerResult,
  visualTaskContextPack: VisualTaskContextPack | undefined
): ImageQuestionContext | undefined {
  if (result.plan.decision !== "reply") return undefined;
  const orderedReferenceNodeIds = result.plan.contextUsage.orderedReferenceNodeIds;
  const targetNodeId = result.plan.contextUsage.targetNodeId;
  if (orderedReferenceNodeIds.length === 0 && !targetNodeId) return undefined;

  const images = [
    ...(visualTaskContextPack?.messageImages ?? []),
    ...(visualTaskContextPack?.selectedImages ?? []),
    ...(visualTaskContextPack?.currentImageCandidates ?? []),
  ];
  const primaryReferenceId = targetNodeId ?? orderedReferenceNodeIds[0];
  const primaryImage = images.find(
    (image) => image.nodeId === primaryReferenceId || image.imageId === primaryReferenceId
  );
  if (!primaryImage) return undefined;

  const imageSource: ImageQuestionContextSource =
    primaryImage.source === "message_chip"
      ? "message_image"
      : primaryImage.source === "selected_node"
        ? "selected_image"
        : "current_image";

  return {
    type: "image_question",
    status: "success",
    sourceNodeId: primaryImage.nodeId,
    sourceImageId: primaryImage.imageId,
    imageSource,
    hasReadableImage: Boolean(primaryImage.imageUrl),
    answerSummary: clampText(result.plan.assistantReply, 1000),
    createdAt: nowIso(),
  };
}

function buildAgentBrainPrimaryResponse(
  message: string,
  result: AgentBrainTurnPlannerResult,
  visualTaskContextPack?: VisualTaskContextPack,
  context?: {
    activeTaskContext?: AgentActiveTaskContext;
    turnEnvelope?: AgentTurnEnvelope;
    contextCandidates?: AgentContextCandidate[];
  }
): WorkflowAgentRunResponse {
  const assistantContent =
    result.plan.decision === "clarify" &&
    result.plan.clarificationQuestion &&
    !result.plan.assistantReply.includes(result.plan.clarificationQuestion)
      ? `${result.plan.assistantReply}\n\n${result.plan.clarificationQuestion}`
      : result.plan.assistantReply;
  const response = withAssistantMessageContent(
    buildResponse(message, buildAgentBrainMessagePlan(result)),
    assistantContent
  );
  const brainTurn = sanitizeAgentBrainTurnMemory(
    createAgentBrainProposalMemory({
      plan: result.plan,
      planId: `brain_plan_${response.run.id}`,
      createdAt: response.assistantMessage.createdAt,
    })
  );
  const imageQuestionContext = buildAgentBrainImageQuestionContext(
    {
      ...result,
      plan: { ...result.plan, assistantReply: assistantContent },
    },
    visualTaskContextPack
  );
  const contextDecision =
    context?.turnEnvelope && brainTurn
      ? createAgentContextDecisionFromBrainTurn({
          turnId: context.turnEnvelope.turnId,
          brainTurn,
          activeTaskId: context.activeTaskContext?.taskId,
          createdAt: response.assistantMessage.createdAt,
        })
      : undefined;
  const contextDecisionValidation = contextDecision && context?.contextCandidates
    ? validateAgentContextDecision(contextDecision, context.contextCandidates)
    : undefined;
  const turnLifecycle =
    result.plan.decision === "propose"
      ? transitionAgentTurnLifecycle(
          response.run.turnLifecycle,
          "proposed",
          response.assistantMessage.createdAt
        )
      : response.run.turnLifecycle;
  const responseWithLifecycle = {
    ...response,
    run: {
      ...response.run,
      turnLifecycle,
    },
  };

  return brainTurn || imageQuestionContext || contextDecision
    ? {
        ...responseWithLifecycle,
        assistantMessage: {
          ...responseWithLifecycle.assistantMessage,
          ...(brainTurn ? { brainTurn } : {}),
          ...(contextDecision && contextDecisionValidation?.ok ? { contextDecision } : {}),
          ...(imageQuestionContext ? { imageQuestionContext } : {}),
        },
      }
    : responseWithLifecycle;
}

function buildAgentBrainCompilerGuardPlan(
  result: AgentBrainTurnPlannerResult
): WorkflowAgentPlan {
  return {
    source: "brain",
    intent: "explain_workflow",
    summary: clampText(result.plan.intentSummary, 400),
    steps: [
      makePlanStep("analysis", "校验图片生成上下文", "Brain 已完成语义判断，但执行前置条件不完整。"),
      makePlanStep("message", "请求补充必要上下文", "执行前校验未通过，画布保持不变。"),
    ],
    actions: [],
    patches: [],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildAgentBrainCompilerGuardResponse(
  message: string,
  result: AgentBrainTurnPlannerResult,
  failureCode: string
) {
  const response = buildResponse(message, buildAgentBrainCompilerGuardPlan(result));
  const assistantContent =
    failureCode === "missing_reference" || failureCode === "unreadable_reference"
      ? "我没能确认这次生成所需的参考图仍然可用。请重新引用需要使用的图片，我会按新的引用顺序继续。"
      : "这次生成方案没有通过执行前校验，所以我没有修改画布。你可以重新描述目标或重新引用图片后再试。";
  return withAssistantMessageContent(response, assistantContent);
}

function buildAgentBrainExecuteResponse(input: {
  message: string;
  result: AgentBrainTurnPlannerResult;
  canvasContext: AgentCanvasContext;
  imageGenerationSettings?: AgentImageGenerationSettings;
  pendingPlan?: AgentBrainPendingPlanRecord;
  activeTaskContext?: AgentActiveTaskContext;
  turnEnvelope?: AgentTurnEnvelope;
  contextCandidates?: AgentContextCandidate[];
}): WorkflowAgentRunResponse {
  if (input.result.plan.contextUsage.usePendingPlan && !input.pendingPlan) {
    logPlannerEvent("agent_brain_action_compile_rejected", {
      code: "missing_pending_plan",
    });
    return buildAgentBrainCompilerGuardResponse(
      input.message,
      input.result,
      "missing_pending_plan"
    );
  }
  const runId = createId("agent_run");
  const compilation = compileAgentBrainAction({
    userMessage: input.message,
    brainPlan: input.result.plan,
    canvasContext: input.canvasContext,
    imageGenerationSettings: input.imageGenerationSettings,
    runId,
  });
  if (!compilation.ok) {
    logPlannerEvent("agent_brain_action_compile_rejected", {
      code: compilation.code,
      detail: clampText(compilation.detail, 240),
    });
    return buildAgentBrainCompilerGuardResponse(input.message, input.result, compilation.code);
  }

  const response = withAssistantMessageContent(
    buildResponse(input.message, compilation.plan, compilation.runId),
    input.result.plan.assistantReply
  );
  const brainTurn = sanitizeAgentBrainTurnMemory(
    createAgentBrainExecutionMemory({
      plan: input.result.plan,
      consumedPendingPlanId: input.result.plan.contextUsage.usePendingPlan
        ? input.pendingPlan?.planId
        : undefined,
      createdAt: response.assistantMessage.createdAt,
    })
  );
  const contextDecision = input.turnEnvelope && brainTurn
    ? createAgentContextDecisionFromBrainTurn({
        turnId: input.turnEnvelope.turnId,
        brainTurn,
        activeTaskId: input.activeTaskContext?.taskId,
        createdAt: response.assistantMessage.createdAt,
      })
    : undefined;
  const contextDecisionValidation = contextDecision && input.contextCandidates
    ? validateAgentContextDecision(contextDecision, input.contextCandidates)
    : undefined;

  logPlannerEvent("agent_brain_action_compiled", {
    generatedNodeCount: compilation.generatedNodeIds.length,
    referenceCount: compilation.orderedReferenceNodeIds.length,
    consumedPendingPlan: Boolean(input.pendingPlan && input.result.plan.contextUsage.usePendingPlan),
  });

  return brainTurn || contextDecision
    ? {
        ...response,
        assistantMessage: {
          ...response.assistantMessage,
          ...(brainTurn ? { brainTurn } : {}),
          ...(contextDecision && contextDecisionValidation?.ok ? { contextDecision } : {}),
        },
      }
    : response;
}

function withWebSearchDiagnostics(
  response: WorkflowAgentRunResponse,
  diagnostics: AgentWebSearchDiagnostics
): WorkflowAgentRunResponse {
  return {
    ...response,
    diagnostics: {
      ...response.diagnostics,
      webSearch: diagnostics,
    },
  };
}

function buildFallbackPlan(summary: string, detail: string): WorkflowAgentPlan {
  const safeSummary = clampText(summary, 400);
  const safeDetail = clampText(detail, 220);
  return {
    source: FALLBACK_PLAN_SOURCE,
    intent: "reject_request",
    summary: safeSummary,
    steps: [
      makePlanStep("analysis", "读取请求", safeSummary),
      makePlanStep("error", "拒绝执行", safeDetail, "failed"),
    ],
    actions: [{ type: "refuse", message: safeDetail }],
    patches: [],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildWebSearchMessagePlan(summary: string, detail: string): WorkflowAgentPlan {
  return {
    source: LLM_PLAN_SOURCE,
    intent: "web_assisted_chat",
    summary: clampText(summary, 400),
    steps: [
      makePlanStep("analysis", "检查联网搜索开关", detail),
      makePlanStep("message", "返回联网问答结果", "只返回 assistant 文本，不执行画布操作。"),
    ],
    actions: [],
    patches: [],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildImageWebComboUnsupportedResponse(message: string): WorkflowAgentRunResponse {
  const content =
    "当前暂不支持图片分析与联网搜索组合查询。你可以先让我分析图片，或单独打开联网搜索查询文字信息。";
  const diagnostics: AgentWebSearchDiagnostics = {
    webSearchEnabled: true,
    webSearchAttempted: false,
    webAssistedChatAttempted: false,
    webSearchUsed: false,
    webSearchToolUsed: false,
    webSearchRoute: "normal_chat",
    webSearchFailureCategory: "image_web_combo_unsupported",
    sourceCount: 0,
    explicitFreshIntent: true,
    webSearchEligibilityReason: "image_web_combo_unsupported",
  };
  return withWebSearchDiagnostics(
    withAssistantMessageContent(
      buildResponse(
        message,
        buildWebSearchMessagePlan(content, "这轮请求同时依赖图片上下文和外部联网资料，本阶段不组合执行。")
      ),
      content
    ),
    diagnostics
  );
}

function buildMissingSelectionPlan(detail: string): WorkflowAgentPlan {
  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "reject_request",
    summary: detail,
    steps: [
      makePlanStep("analysis", "读取当前选区", "检查 focusedNodeId 和 selectedNodeIds。"),
      makePlanStep("error", "缺少可操作节点", detail, "failed"),
    ],
    actions: [{ type: "refuse", message: detail }],
    patches: [],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildHeroFlowPlan(context: AgentCanvasContext): WorkflowAgentPlan {
  const basePosition = buildNodePosition(context, 0, 0);
  const positioningNodeId = createId("agent_text");
  const copyNodeId = createId("agent_text");
  const visualPromptNodeId = createId("agent_text");
  const heroImageNodeId = createId("agent_image");
  const variantImageNodeId = createId("agent_image");

  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "build_hero_flow",
    summary:
      "已基于当前工作流画布体系搭好个人网站 Hero 创作流程：定位分析、文案候选、视觉 Prompt、主视觉和变体。",
    steps: [
      makePlanStep("analysis", "识别需求", "把请求理解为工作流节点链，而不是网站 Section 编辑。"),
      makePlanStep("planning", "规划 Hero 创作流程", "创建 3 个 text 节点和 2 个 image 节点，并建立从左到右的创作链路。"),
      makePlanStep("patch", "生成画布补丁", "创建节点、连线和 references，让后续图片节点可以读取上游内容。"),
    ],
    actions: [],
    patches: [
      {
        op: "create_node",
        nodeId: positioningNodeId,
        nodeKind: "text",
        position: { x: basePosition.x, y: basePosition.y },
        node: {
          title: "个人定位分析",
          eyebrow: "文本",
          prompt: "分析个人网站 Hero 的定位：目标受众、个人标签、可信背书、核心能力，以及第一屏要留下的印象。",
          mode: "script",
          status: "ready",
        },
      },
      {
        op: "create_node",
        nodeId: copyNodeId,
        nodeKind: "text",
        position: { x: basePosition.x + 360, y: basePosition.y },
        node: {
          title: "Hero 文案候选",
          eyebrow: "文本",
          prompt: "基于个人定位，生成 5 组 Hero 标题、副标题和 CTA，语气专业、克制、有产品感。",
          mode: "script",
          status: "ready",
        },
      },
      {
        op: "create_node",
        nodeId: visualPromptNodeId,
        nodeKind: "text",
        position: { x: basePosition.x + 720, y: basePosition.y },
        node: {
          title: "Hero 视觉 Prompt",
          eyebrow: "文本",
          prompt: "把 Hero 定位和文案转成主视觉生成提示词，强调现代、克制、可信、产品化、适合个人品牌首页。",
          mode: "script",
          status: "ready",
        },
      },
      {
        op: "create_node",
        nodeId: heroImageNodeId,
        nodeKind: "image",
        position: { x: basePosition.x + 1080, y: basePosition.y - 80 },
        node: {
          title: "Hero 主视觉",
          eyebrow: "图片",
          prompt: "生成个人网站 Hero 主视觉：现代产品感、克制高级、留白清晰，适合放置标题文案。",
          status: "ready",
        },
      },
      {
        op: "create_node",
        nodeId: variantImageNodeId,
        nodeKind: "image",
        position: { x: basePosition.x + 1080, y: basePosition.y + 180 },
        node: {
          title: "Hero 视觉变体",
          eyebrow: "图片",
          prompt: "基于 Hero 主视觉方向生成一个替代版本：保留个人品牌气质，但改变构图、色彩和空间层次。",
          status: "ready",
        },
      },
      { op: "create_edge", sourceNodeId: positioningNodeId, targetNodeId: copyNodeId },
      { op: "create_edge", sourceNodeId: copyNodeId, targetNodeId: visualPromptNodeId },
      { op: "create_edge", sourceNodeId: visualPromptNodeId, targetNodeId: heroImageNodeId },
      { op: "create_edge", sourceNodeId: visualPromptNodeId, targetNodeId: variantImageNodeId },
      { op: "add_node_reference", nodeId: copyNodeId, sourceNodeId: positioningNodeId },
      { op: "add_node_reference", nodeId: visualPromptNodeId, sourceNodeId: positioningNodeId },
      { op: "add_node_reference", nodeId: visualPromptNodeId, sourceNodeId: copyNodeId },
      { op: "add_node_reference", nodeId: heroImageNodeId, sourceNodeId: visualPromptNodeId },
      { op: "add_node_reference", nodeId: variantImageNodeId, sourceNodeId: visualPromptNodeId },
      { op: "show_notice", message: "已搭建个人网站 Hero 创作流程节点链。" },
    ],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildExplainWorkflowPlan(context: AgentCanvasContext): WorkflowAgentPlan {
  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "explain_workflow",
    summary: explainWorkflow(context),
    steps: [
      makePlanStep("analysis", "读取画布上下文", "统计节点、连线、选区、状态和 reference 关系。"),
      makePlanStep("message", "生成说明", "用工作流节点视角解释当前画布。"),
    ],
    actions: [],
    patches: [],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildCreateImageFromTextPlan(
  context: AgentCanvasContext,
  textNode: AgentCanvasNodeSummary
): WorkflowAgentPlan {
  const imageNodeId = createId("agent_image");

  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "create_image_node",
    summary: "已基于当前选中文本创建图片节点，并补上 text -> image 连线与 reference。",
    steps: [
      makePlanStep("analysis", "识别选中文本", `当前使用文本节点：${textNode.title}`),
      makePlanStep("planning", "规划图片节点", "创建 image 节点，并把文本节点作为上游输入。"),
      makePlanStep("patch", "生成画布补丁", "创建图片节点、连线和 reference。"),
    ],
    actions: [],
    patches: [
      {
        op: "create_node",
        nodeId: imageNodeId,
        nodeKind: "image",
        position: buildNodePosition(context, 360, 20, textNode.id),
        node: {
          title: "图片生成",
          eyebrow: "图片",
          prompt: textNode.prompt || "根据左侧文案生成画面",
          status: "ready",
        },
      },
      { op: "create_edge", sourceNodeId: textNode.id, targetNodeId: imageNodeId },
      { op: "add_node_reference", nodeId: imageNodeId, sourceNodeId: textNode.id },
      { op: "show_notice", message: "已根据当前文案创建图片节点，并自动补上连线和 reference。" },
    ],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function isDevPatchThenRunImageGenerationRequest(message: string) {
  if (!DEV_LOG_ENABLED) return false;
  return normalizeMessage(message) === normalizeMessage("开发测试：patch 后立即运行图片生成");
}

function buildDevPatchThenRunImageGenerationPlan(
  context: AgentCanvasContext,
  productImageNode: AgentCanvasNodeSummary | null
): WorkflowAgentPlan {
  const textNodeId = createId("agent_text");
  const imageNodeId = createId("agent_image");
  const textPrompt = "生成一张高级科技感产品广告图，保留参考产品主体。";
  const productImageAvailable = Boolean(
    productImageNode?.kind === "image" && productImageNode.imageSummary?.hasUsableImage
  );
  const textNodePosition = buildNodePosition(context, 240, productImageAvailable ? 40 : 0, productImageNode?.id);
  const imageNodePosition = {
    x: textNodePosition.x + 360,
    y: textNodePosition.y + 20,
  };

  const createPatches: AgentPatch[] = [
    {
      op: "create_node",
      nodeId: textNodeId,
      nodeKind: "text",
      position: textNodePosition,
      node: {
        title: "开发测试 Prompt",
        eyebrow: "文本",
        prompt: textPrompt,
        mode: "script",
        status: "ready",
      },
    },
    {
      op: "create_node",
      nodeId: imageNodeId,
      nodeKind: "image",
      position: imageNodePosition,
      node: {
        title: "开发测试图片生成",
        eyebrow: "图片",
        prompt: "",
        mode: "generate",
        status: "ready",
      },
    },
    { op: "create_edge", sourceNodeId: textNodeId, targetNodeId: imageNodeId },
    { op: "add_node_reference", nodeId: imageNodeId, sourceNodeId: textNodeId },
  ];

  if (productImageAvailable && productImageNode) {
    createPatches.push(
      { op: "create_edge", sourceNodeId: productImageNode.id, targetNodeId: textNodeId },
      { op: "add_node_reference", nodeId: textNodeId, sourceNodeId: productImageNode.id }
    );
  }

  createPatches.push({
    op: "show_notice",
    message: productImageAvailable
      ? "开发测试：已创建 text -> image 链路，并把选中的产品图接入 text reference，接下来会立即运行图片生成。"
      : "开发测试：已创建 text -> image 链路，接下来会立即运行图片生成。",
  });

  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "run_image_generation",
    summary: productImageAvailable
      ? "开发测试：在同一个 Agent run 中创建 text / image 节点、补齐产品图间接 reference，并立即执行图片生成。"
      : "开发测试：在同一个 Agent run 中创建 text / image 节点和 text reference，并立即执行图片生成。",
    steps: [
      makePlanStep("analysis", "识别开发测试请求", "用于验证 patch 后立刻执行 run_image_generation 时是否使用最新 nodes。"),
      makePlanStep("patch", "创建测试节点与 reference", "创建 text / image 节点，并在同一个 run 内补齐引用关系。"),
      makePlanStep("tool_call", "立即运行图片生成", "验证 run_image_generation 会优先使用 options.nodes，而不是旧的 React state。"),
    ],
    actions: [],
    patches: [],
    toolCalls: [],
    executionSteps: [
      makeExecutionStep({
        stepId: "dev_create_patch_then_run_nodes",
        kind: "patch",
        title: "创建开发测试节点",
        detail: productImageAvailable
          ? "创建 text / image 节点，并把当前选中的产品图通过 text 节点间接接入目标 image 节点。"
          : "创建 text / image 节点，并建立 text -> image reference。",
        actionType: "patch",
        patches: createPatches,
        input: {
          textNodeId,
          imageNodeId,
          productImageNodeId: productImageAvailable ? productImageNode?.id : undefined,
        },
      }),
      makeExecutionStep({
        stepId: "dev_run_image_generation_immediately",
        kind: "tool_call",
        title: "立即运行图片生成",
        detail: "在同一个 Agent run 中验证 run_image_generation 使用 patch 后最新 nodes。",
        actionType: "tool_call",
        dependsOn: ["dev_create_patch_then_run_nodes"],
        toolCalls: [
          {
            id: createId("agent_tool"),
            name: "run_image_generation",
            arguments: { nodeId: imageNodeId },
          },
        ],
        input: {
          targetNodeId: imageNodeId,
          textNodeId,
          productImageNodeId: productImageAvailable ? productImageNode?.id : undefined,
        },
      }),
    ],
    requiresConfirmation: false,
  };
}

function buildVisualReversePlan(
  context: AgentCanvasContext,
  imageNode: AgentCanvasNodeSummary
): WorkflowAgentPlan {
  const textNodeId = createId("agent_text");

  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "run_visual_reverse",
    summary: "会先创建一个引用当前图片的反推提示词节点，再调用现有视觉反推能力把结果写回文本节点。",
    steps: [
      makePlanStep("analysis", "识别图片节点", `当前使用图片节点：${imageNode.title}`),
      makePlanStep("planning", "规划视觉反推", "创建 text 节点，并把 image 节点作为 reference。"),
      makePlanStep("tool_call", "安排视觉反推", "应用补丁后触发现有视觉反推能力。"),
    ],
    actions: [],
    patches: [
      {
        op: "create_node",
        nodeId: textNodeId,
        nodeKind: "text",
        position: buildNodePosition(context, 360, -20, imageNode.id),
        node: {
          title: "视觉反推 Prompt",
          eyebrow: "文本",
          prompt: "",
          mode: "reverse-prompt",
          status: "ready",
        },
      },
      { op: "create_edge", sourceNodeId: imageNode.id, targetNodeId: textNodeId },
      { op: "add_node_reference", nodeId: textNodeId, sourceNodeId: imageNode.id },
      { op: "show_notice", message: "已创建视觉反推文本节点，准备执行反推。" },
    ],
    toolCalls: [
      {
        id: createId("agent_tool"),
        name: "run_visual_reverse",
        arguments: { nodeId: textNodeId },
      },
    ],
    requiresConfirmation: false,
  };
}

function buildReversePromptThenGenerateVariantsPlan(
  context: AgentCanvasContext,
  imageNode: AgentCanvasNodeSummary
): WorkflowAgentPlan {
  const reverseTextNodeId = createId("agent_text");
  const variantNodeIds = [1, 2, 3].map(() => createId("agent_image"));

  const reversePromptPatches: AgentPatch[] = [
    {
      op: "create_node",
      nodeId: reverseTextNodeId,
      nodeKind: "text",
      position: buildNodePosition(context, 360, -20, imageNode.id),
      node: {
        title: "反推提示词",
        eyebrow: "文本",
        prompt: "请基于引用图片反推出适合后续生成的详细提示词。",
        mode: "reverse-prompt",
        status: "ready",
      },
    },
    { op: "create_edge", sourceNodeId: imageNode.id, targetNodeId: reverseTextNodeId },
    { op: "add_node_reference", nodeId: reverseTextNodeId, sourceNodeId: imageNode.id },
    { op: "show_notice", message: "已创建反推提示词节点，准备执行视觉反推。" },
  ];

  const variantPatches: AgentPatch[] = variantNodeIds.flatMap((variantNodeId, index) => {
    const position = buildNodePosition(context, 720, index * 220 - 120, reverseTextNodeId);
    return [
      {
        op: "create_node" as const,
        nodeId: variantNodeId,
        nodeKind: "image" as const,
        position,
        node: {
          title: `图片变体 ${index + 1}`,
          eyebrow: "图片",
          prompt: `基于引用内容生成图片变体 ${index + 1}，保持主体一致，同时调整构图、光线或氛围。`,
          status: "idle",
        },
      },
      { op: "create_edge" as const, sourceNodeId: reverseTextNodeId, targetNodeId: variantNodeId },
      { op: "create_edge" as const, sourceNodeId: imageNode.id, targetNodeId: variantNodeId },
      { op: "add_node_reference" as const, nodeId: variantNodeId, sourceNodeId: reverseTextNodeId },
      { op: "add_node_reference" as const, nodeId: variantNodeId, sourceNodeId: imageNode.id },
    ];
  });

  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "reverse_prompt_then_generate_variants",
    summary: "会先基于当前选中的图片反推出提示词，再创建 3 个图片变体节点，并按顺序触发图片生成。",
    steps: [
      makePlanStep("analysis", "识别当前图片", `当前使用图片节点：${imageNode.title}`),
      makePlanStep("planning", "规划多步执行", "先反推提示词，再创建 3 个图片变体并依次运行。"),
      makePlanStep("tool_call", "串联现有能力", "整个过程仍然只会使用现有 patch 与 toolCall 白名单能力。"),
    ],
    actions: [],
    patches: [],
    toolCalls: [],
    executionSteps: [
      makeExecutionStep({
        stepId: "create_reverse_prompt_node",
        kind: "patch",
        title: "创建反推提示词节点",
        detail: "创建一个 text 节点来承接视觉反推结果，并引用当前图片节点。",
        actionType: "patch",
        patches: reversePromptPatches,
        input: {
          sourceImageNodeId: imageNode.id,
          reverseTextNodeId,
        },
      }),
      makeExecutionStep({
        stepId: "run_visual_reverse",
        kind: "tool_call",
        title: "执行视觉反推",
        detail: "调用现有视觉反推能力，把结果写回新建的 text 节点 prompt。",
        actionType: "tool_call",
        dependsOn: ["create_reverse_prompt_node"],
        toolCalls: [
          {
            id: createId("agent_tool"),
            name: "run_visual_reverse",
            arguments: { nodeId: reverseTextNodeId },
          },
        ],
        input: {
          targetNodeId: reverseTextNodeId,
        },
      }),
      makeExecutionStep({
        stepId: "create_variant_nodes",
        kind: "patch",
        title: "创建 3 个图片变体节点",
        detail: "每个图片变体节点都会引用反推提示词节点和原始图片节点。",
        actionType: "patch",
        dependsOn: ["run_visual_reverse"],
        patches: [
          ...variantPatches,
          { op: "show_notice", message: "已创建 3 个图片变体节点，准备依次生成图片。" },
        ],
        input: {
          sourceImageNodeId: imageNode.id,
          reverseTextNodeId,
          variantNodeIds,
        },
      }),
      ...variantNodeIds.map((variantNodeId, index) =>
        makeExecutionStep({
          stepId: `run_variant_generation_${index + 1}`,
          kind: "tool_call",
          title: `生成图片变体 ${index + 1}`,
          detail: "调用现有图片生成能力，把结果写回对应 image 节点。",
          actionType: "tool_call",
          dependsOn: ["create_variant_nodes"],
          toolCalls: [
            {
              id: createId("agent_tool"),
              name: "run_image_generation",
              arguments: { nodeId: variantNodeId },
            },
          ],
          input: {
            targetNodeId: variantNodeId,
            variantIndex: index + 1,
          },
        })
      ),
    ],
    requiresConfirmation: false,
  };
}

function buildRunImagePlan(imageNode: AgentCanvasNodeSummary): WorkflowAgentPlan {
  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "run_image_generation",
    summary: `准备运行图片节点：${imageNode.title}`,
    steps: [
      makePlanStep("analysis", "识别图片节点", `当前使用图片节点：${imageNode.title}`),
      makePlanStep("tool_call", "安排图片生成", "触发现有图片生成流程，不重写 /api/ai/image。"),
    ],
    actions: [],
    patches: [{ op: "show_notice", message: `准备运行图片节点：${imageNode.title}` }],
    toolCalls: [
      {
        id: createId("agent_tool"),
        name: "run_image_generation",
        arguments: { nodeId: imageNode.id },
      },
    ],
    requiresConfirmation: false,
  };
}

function buildImprovePromptPlan(node: AgentCanvasNodeSummary): WorkflowAgentPlan {
  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "update_prompt",
    summary: `已优化 ${node.title} 的 prompt，使其更适合后续生成。`,
    steps: [
      makePlanStep("analysis", "读取当前节点", `当前节点：${node.title}`),
      makePlanStep("planning", "优化 prompt", "保留原意，同时增强专业度、层次和画面要求。"),
      makePlanStep("patch", "生成画布补丁", "更新节点 params.prompt。"),
    ],
    actions: [],
    patches: [
      {
        op: "update_node_data",
        nodeId: node.id,
        dataPatch: {
          prompt: improvePrompt(node.prompt, node.kind),
          status: "ready",
        },
      },
      { op: "show_notice", message: `已优化 ${node.title} 的 prompt。` },
    ],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildCreateTextNodePlan(context: AgentCanvasContext): WorkflowAgentPlan {
  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "create_text_node",
    summary: "已在画布上创建一个文本节点。",
    steps: [
      makePlanStep("analysis", "识别需求", "用户要新建一个文本节点。"),
      makePlanStep("patch", "生成画布补丁", "创建 text 节点。"),
    ],
    actions: [],
    patches: [
      {
        op: "create_node",
        nodeId: createId("agent_text"),
        nodeKind: "text",
        position: buildNodePosition(context, 80, 80),
        node: {
          title: "文本节点",
          eyebrow: "文本",
          prompt: "",
          mode: "script",
          status: "idle",
        },
      },
      { op: "show_notice", message: "已创建一个文本节点。" },
    ],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function buildCreateImageNodePlan(context: AgentCanvasContext): WorkflowAgentPlan {
  return {
    source: TEMPLATE_PLAN_SOURCE,
    intent: "create_image_node",
    summary: "已在画布上创建一个图片节点。",
    steps: [
      makePlanStep("analysis", "识别需求", "用户要新建一个图片节点。"),
      makePlanStep("patch", "生成画布补丁", "创建 image 节点。"),
    ],
    actions: [],
    patches: [
      {
        op: "create_node",
        nodeId: createId("agent_image"),
        nodeKind: "image",
        position: buildNodePosition(context, 80, 80),
        node: {
          title: "图片节点",
          eyebrow: "图片",
          prompt: "",
          status: "idle",
        },
      },
      { op: "show_notice", message: "已创建一个图片节点。" },
    ],
    toolCalls: [],
    requiresConfirmation: false,
  };
}

function isVisualBriefGenerationRequest(message: string, referenceImages: VisualBriefReferenceImage[]) {
  if (referenceImages.length === 0) return false;
  const normalized = normalizeMessage(message);
  if (!normalized) return false;

  const generationKeywords = [
    "生成",
    "出图",
    "做一张",
    "做一个",
    "参考",
    "类似",
    "效果",
    "风格",
    "构图",
    "摆放",
    "场景",
    "背景",
    "白底",
    "海报",
    "留白",
    "产品",
    "商品",
    "添加",
    "加",
    "去掉",
    "移除",
    "放入",
    "放到",
    "改",
    "修改",
    "重新",
    "重做",
    "再生成",
    "再来",
    "不对",
    "没按",
    "没有按",
    "不像",
    "错了",
    "变了",
    "偏了",
    "generate",
    "create",
    "regenerate",
    "retry",
    "again",
    "reference",
    "style",
    "layout",
    "background",
    "product",
  ];

  return generationKeywords.some((keyword) => normalized.includes(keyword.toLowerCase()));
}

function collectRecentVisualBriefTaskRefs(conversation?: AgentMessage[]) {
  return (conversation ?? []).flatMap((message) => message.visualBriefTaskRefs ?? []);
}

function getSelectedImageSummaries(context: AgentCanvasContext) {
  const preferredIds = [...context.selectedNodeIds, context.focusedNodeId]
    .filter((nodeId): nodeId is string => Boolean(nodeId))
    .filter((nodeId, index, list) => list.indexOf(nodeId) === index);

  return preferredIds
    .map((nodeId) => context.nodes.find((node) => node.id === nodeId))
    .filter((node): node is AgentCanvasNodeSummary => Boolean(node) && node?.kind === "image");
}

function isModelReadableContextImageUrl(value: unknown) {
  if (typeof value !== "string") return false;
  const normalized = value.trim();
  if (!normalized || normalized.toLowerCase().startsWith("blob:")) return false;
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(normalized)) return true;
  if (/^https?:\/\//i.test(normalized)) return true;
  return false;
}

function getSelectedVisualBriefReferenceImages(context: AgentCanvasContext): VisualBriefReferenceImage[] {
  return getSelectedImageSummaries(context)
    .map((node, index) => {
      const imageUrl = node.imageSummary?.usableImage?.imageUrl;
      if (!isModelReadableContextImageUrl(imageUrl)) return null;
      const safeImageUrl = imageUrl;
      if (typeof safeImageUrl !== "string") return null;

      return {
        nodeId: node.id,
        order: index + 1,
        label: `图${index + 1}`,
        imageUrl: safeImageUrl,
      } satisfies VisualBriefReferenceImage;
    })
    .filter((image): image is VisualBriefReferenceImage => Boolean(image));
}

function buildVisualIntentContextPack(input: {
  message: string;
  context: AgentCanvasContext;
  conversation?: AgentMessage[];
  referenceImages: VisualBriefReferenceImage[];
  imageGenerationSettings?: AgentImageGenerationSettings;
}): VisualIntentContextPack {
  const recentVisualBriefTasks = collectRecentVisualBriefTaskRefs(input.conversation);
  const selectedImages = getSelectedImageSummaries(input.context);

  return {
    userMessage: input.message,
    messageImages: input.referenceImages.map((image) => ({
      label: image.label || `图${image.order}`,
      nodeId: image.nodeId,
      attachmentId: image.nodeId,
      source: "message_chip",
    })),
    selectedNodeIds: input.context.selectedNodeIds,
    selectedImages: selectedImages.map((node) => ({
      nodeId: node.id,
      title: node.title,
      visualBriefTaskId: node.visualBrief?.taskId,
    })),
    recentVisualBriefTasks,
    recentAgentMessages: (input.conversation ?? []).slice(-8).map((message) => ({
      messageId: message.id,
      role: message.role,
      summary: message.content.slice(0, 500),
      taskRefs: message.visualBriefTaskRefs,
    })),
    availableCapabilities: {
      visualBriefGenerate: true,
      visualBriefControlledRegenerate: true,
      inPlaceImageEdit: false,
      maskEdit: false,
      canvasNodeOperation: true,
      normalPlanner: true,
    },
    imageGenerationSettings: input.imageGenerationSettings,
  };
}

function shouldRouteVisualIntent(input: {
  context: AgentCanvasContext;
  conversation?: AgentMessage[];
  referenceImages: VisualBriefReferenceImage[];
}) {
  if (input.referenceImages.length > 0) return true;
  if (getSelectedImageSummaries(input.context).length > 0) return true;
  return collectRecentVisualBriefTaskRefs(input.conversation).length > 0;
}

function looksLikeVisualModificationRequest(message: string) {
  const normalized = normalizeMessage(message);
  if (!normalized) return false;
  const visualSignals = [
    "\u56fe",
    "\u7167\u7247",
    "\u56fe\u7247",
    "\u6258\u76d8",
    "\u676f",
    "\u80cc\u666f",
    "\u6750\u8d28",
    "\u6b3e\u5f0f",
    "\u98ce\u683c",
    "\u6784\u56fe",
  ];
  const actionSignals = [
    "\u6539",
    "\u6362",
    "\u66ff\u6362",
    "\u6362\u6210",
    "\u4fee\u6539",
    "\u91cd\u65b0",
    "\u91cd\u505a",
    "\u518d\u751f\u6210",
    "regenerate",
    "replace",
    "change",
    "modify",
  ];

  return (
    visualSignals.some((signal) => normalized.includes(signal.toLowerCase())) &&
    actionSignals.some((signal) => normalized.includes(signal.toLowerCase()))
  );
}

function isVisualIntentExecutionMode(decision: VisualIntentDecision) {
  return (
    decision.domain === "visual" &&
    (
      decision.executionMode === "visual_brief_generate" ||
      decision.executionMode === "visual_brief_regenerate" ||
      decision.executionMode === "visual_brief_controlled_regenerate"
    )
  );
}

function buildVisualIntentBriefMessage(input: {
  userMessage: string;
  decision: VisualIntentDecision;
}) {
  const targetRefs = input.decision.targetRefs
    .map((ref) => {
      const label = ref.label ?? ref.nodeId ?? ref.attachmentId ?? "unknown image";
      const reason = ref.reason ? `; reason: ${ref.reason}` : "";
      return `- ${label}: ${ref.role}${reason}`;
    })
    .join("\n");

  return [
    "Analyze the user's visual request and infer structured reference image roles and visual constraints.",
    `Original user request: ${input.userMessage}`,
    targetRefs ? `Image role hints:\n${targetRefs}` : "",
    input.decision.changeInstructions.length
      ? `Requested visual changes:\n- ${input.decision.changeInstructions.join("\n- ")}`
      : "",
    input.decision.preserveInstructions.length
      ? `Must preserve:\n- ${input.decision.preserveInstructions.join("\n- ")}`
      : "",
    input.decision.materialInstructions.length
      ? `Material and color requirements:\n- ${input.decision.materialInstructions.join("\n- ")}`
      : "",
    input.decision.negativeInstructions.length
      ? `Visual negative constraints:\n- ${input.decision.negativeInstructions.join("\n- ")}`
      : "",
    "Focus only on visual content, image roles, product preservation, composition, material, style, lighting, and negative visual constraints.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildVisualIntentRouterFallbackBriefMessage(message: string) {
  return [
    "Analyze this visual request from the available reference images.",
    `Original user request: ${message}`,
    "Use the provided reference images in their current order. Infer which image is the target and which image is the style/material/layout reference from the user request.",
    "If the user asks to change only one element, preserve all other subjects, composition, camera angle, lighting, and product photography quality.",
  ].join("\n\n");
}

function buildFallbackVisualIntentDecision(message: string): VisualIntentDecision {
  return {
    domain: "visual",
    intent: "visual_controlled_regenerate",
    executionMode: "visual_brief_controlled_regenerate",
    targetRefs: [],
    changeInstructions: [message],
    preserveInstructions: [],
    materialInstructions: [],
    negativeInstructions: [],
    confidence: 0.5,
    reason: "Fallback visual intent decision for a visual request with image context.",
  };
}

function collectVisualTaskContextImages(contextPack: VisualTaskContextPack) {
  const images: VisualTaskContextImage[] = [
    ...contextPack.currentImageCandidates,
    ...contextPack.messageImages,
    ...contextPack.selectedImages,
  ];
  const byKey = new Map<string, VisualTaskContextImage>();
  for (const image of images) {
    const key = image.imageId || (image.nodeId ? `node:${image.nodeId}` : "");
    if (!key) continue;
    if (!byKey.has(key)) byKey.set(key, image);
    if (image.nodeId && !byKey.has(`node:${image.nodeId}`)) {
      byKey.set(`node:${image.nodeId}`, image);
    }
  }
  return byKey;
}

function findVisualTaskContextImage(
  contextPack: VisualTaskContextPack,
  ref: { imageId?: string; nodeId?: string; label?: string } | undefined
) {
  if (!ref) return undefined;
  const byKey = collectVisualTaskContextImages(contextPack);
  if (ref.imageId) {
    const byImageId = byKey.get(ref.imageId);
    if (byImageId) return byImageId;
  }
  if (ref.nodeId) {
    const byNodeId = byKey.get(`node:${ref.nodeId}`);
    if (byNodeId) return byNodeId;
  }
  if (ref.label) {
    return Array.from(byKey.values()).find((image) => image.label === ref.label);
  }
  return undefined;
}

type CurrentImageDeltaBaseCandidate = VisualTaskContextImage & { priority: number; reason: string };

type CurrentImageDeltaFailureCategory =
  | "missing_base_image"
  | "empty_image_url"
  | "unsupported_image_url"
  | "oversized_data_url"
  | "planner_schema_failed"
  | "prompt_validator_rejected"
  | "image_payload_missing_base"
  | "unknown_current_delta_failure";

type GatedVisualTaskPlannerResult = {
  plan: WorkflowAgentPlan | null;
  failureCategory?: CurrentImageDeltaFailureCategory;
  issues?: string[];
};

const CURRENT_IMAGE_DELTA_MAX_IMAGE_URL_LENGTH = 8 * 1024 * 1024;

function isCurrentImageDeltaFailureCategory(value: string): value is CurrentImageDeltaFailureCategory {
  return (
    value === "missing_base_image" ||
    value === "empty_image_url" ||
    value === "unsupported_image_url" ||
    value === "oversized_data_url" ||
    value === "planner_schema_failed" ||
    value === "prompt_validator_rejected" ||
    value === "image_payload_missing_base" ||
    value === "unknown_current_delta_failure"
  );
}

function getCurrentImageUrlFailureCategory(
  image: CurrentImageDeltaBaseCandidate
): CurrentImageDeltaFailureCategory | null {
  const imageUrl = image.imageUrl?.trim();
  if (!imageUrl) return "empty_image_url";
  if (imageUrl.length > CURRENT_IMAGE_DELTA_MAX_IMAGE_URL_LENGTH) return "oversized_data_url";
  const normalized = imageUrl.toLowerCase();
  if (normalized.startsWith("blob:")) return "unsupported_image_url";
  if (
    !normalized.startsWith("http://") &&
    !normalized.startsWith("https://") &&
    !normalized.startsWith("data:image/") &&
    !imageUrl.startsWith("/")
  ) {
    return "unsupported_image_url";
  }
  return null;
}

function getCurrentImageDeltaCandidateKey(image: Pick<VisualTaskContextImage, "imageId" | "nodeId">) {
  return image.nodeId ? `node:${image.nodeId}` : image.imageId;
}

function toCurrentImageDeltaCandidate(
  image: VisualTaskContextImage,
  fallbackPriority: number,
  fallbackReason: string
): CurrentImageDeltaBaseCandidate {
  return {
    ...image,
    priority: typeof image.priority === "number" && Number.isFinite(image.priority) ? image.priority : fallbackPriority,
    reason: image.reason?.trim() || fallbackReason,
  };
}

function shouldPreferCurrentImageDeltaCandidate(
  candidate: CurrentImageDeltaBaseCandidate,
  existing: CurrentImageDeltaBaseCandidate
) {
  const candidateFailure = getCurrentImageUrlFailureCategory(candidate);
  const existingFailure = getCurrentImageUrlFailureCategory(existing);
  if (existingFailure && !candidateFailure) return true;
  if (!existingFailure && candidateFailure) return false;
  return candidate.priority > existing.priority;
}

function buildEffectiveCurrentImageDeltaCandidates(contextPack: VisualTaskContextPack) {
  const candidates = [
    ...contextPack.currentImageCandidates.map((image) =>
      toCurrentImageDeltaCandidate(image, image.priority, image.reason)
    ),
    ...contextPack.selectedImages.map((image, index) =>
      toCurrentImageDeltaCandidate(
        image,
        110 - index,
        "Selected image node should be treated as the current/base image for a current-image edit."
      )
    ),
    ...contextPack.messageImages.map((image, index) =>
      toCurrentImageDeltaCandidate(
        image,
        90 - index,
        "Image attached to the current message should be treated as the current/base image for a current-image edit."
      )
    ),
  ];
  const candidateByKey = new Map<string, CurrentImageDeltaBaseCandidate>();

  for (const candidate of candidates) {
    const key = getCurrentImageDeltaCandidateKey(candidate);
    const existing = candidateByKey.get(key);
    if (!existing || shouldPreferCurrentImageDeltaCandidate(candidate, existing)) {
      candidateByKey.set(key, candidate);
    }
  }

  return Array.from(candidateByKey.values())
    .sort((left, right) => right.priority - left.priority)
    .slice(0, 8);
}

function normalizeCurrentImageDeltaContextPack(
  contextPack: VisualTaskContextPack | undefined
): VisualTaskContextPack | undefined {
  if (!contextPack) return undefined;
  return {
    ...contextPack,
    currentImageCandidates: buildEffectiveCurrentImageDeltaCandidates(contextPack),
  };
}

function selectCurrentImageDeltaBaseCandidate(contextPack?: VisualTaskContextPack): {
  candidate?: CurrentImageDeltaBaseCandidate;
  failureCategory?: CurrentImageDeltaFailureCategory;
} {
  const candidates = contextPack?.currentImageCandidates ?? [];
  if (!contextPack || candidates.length === 0) {
    return { failureCategory: "missing_base_image" };
  }

  const usableCandidate = candidates.find((image) => !getCurrentImageUrlFailureCategory(image));
  if (usableCandidate) {
    return { candidate: usableCandidate };
  }

  const failures = candidates.map((image) => getCurrentImageUrlFailureCategory(image)).filter(Boolean);
  if (failures.includes("oversized_data_url")) return { failureCategory: "oversized_data_url" };
  if (failures.includes("unsupported_image_url")) return { failureCategory: "unsupported_image_url" };
  return { failureCategory: failures[0] ?? "empty_image_url" };
}

function prioritizeCurrentImageDeltaBaseCandidate(
  contextPack: VisualTaskContextPack,
  baseCandidate: CurrentImageDeltaBaseCandidate
): VisualTaskContextPack {
  const isSameCandidate = (image: CurrentImageDeltaBaseCandidate) =>
    (baseCandidate.nodeId && image.nodeId === baseCandidate.nodeId) || image.imageId === baseCandidate.imageId;
  return {
    ...contextPack,
    currentImageCandidates: [
      baseCandidate,
      ...contextPack.currentImageCandidates.filter((image) => !isSameCandidate(image)),
    ],
  };
}

function ensureCurrentImageDeltaBaseReferenceImage(input: {
  referenceImages: VisualBriefReferenceImage[];
  baseCandidate: CurrentImageDeltaBaseCandidate;
}) {
  if (!input.baseCandidate.nodeId || !input.baseCandidate.imageUrl) {
    return input.referenceImages;
  }

  const withoutBase = input.referenceImages.filter((image) => image.nodeId !== input.baseCandidate.nodeId);
  const ordered = [
    {
      nodeId: input.baseCandidate.nodeId,
      order: 1,
      label: "Image 1",
      imageUrl: input.baseCandidate.imageUrl,
    },
    ...withoutBase,
  ].slice(0, 8);

  return ordered.map((image, index) => ({
    ...image,
    order: index + 1,
    label: `Image ${index + 1}`,
  }));
}

function getCurrentImageDeltaFailureCopy(category: CurrentImageDeltaFailureCategory) {
  if (category === "missing_base_image") {
    return {
      summary: "需要选择当前图。",
      detail: "这个请求需要基于当前图片继续修改。请先选中目标图片节点，或重新引用要作为当前图的图片。",
    };
  }
  if (category === "empty_image_url") {
    return {
      summary: "当前图缺少可用图片。",
      detail: "我识别到当前图局部修改，但当前图片节点没有可用于生成的图片地址。请重新选择已生成完成的图片节点后再试。",
    };
  }
  if (category === "unsupported_image_url") {
    return {
      summary: "当前图地址暂不可用。",
      detail: "我识别到当前图局部修改，但当前图片地址还不能被后端稳定读取。请等待图片加载完成，或重新选择画布中的生成结果后再试。",
    };
  }
  if (category === "oversized_data_url") {
    return {
      summary: "当前图数据过大。",
      detail: "我识别到当前图局部修改，但当前图片数据过大，暂时不能稳定作为基础图。请重新选择已保存的生成结果后再试。",
    };
  }
  if (category === "image_payload_missing_base") {
    return {
      summary: "需要确认当前图。",
      detail: "我识别到当前图局部修改，但没能把当前图稳定绑定到生成任务里。请重新选中目标图片节点后再试。",
    };
  }
  return {
    summary: "需要确认当前图。",
    detail: "我已经识别到这是基于当前图的局部修改，但没能稳定生成可执行方案。请重新选中目标图，或明确说明要在哪张图上修改。",
  };
}

function visualTaskPlanRoleToBriefRole(role: VisualTaskPlanReferenceRole) {
  if (role === "base_image") return "edit_target" as const;
  if (role === "product_identity") return "product_reference" as const;
  if (role === "layout_reference") return "layout_reference" as const;
  if (role === "background_reference") return "scene_reference" as const;
  if (role === "style_reference" || role === "material_reference") return "style_reference" as const;
  return "style_reference" as const;
}

function buildReferenceImagesFromVisualTaskPlan(input: {
  plan: VisualTaskPlan;
  contextPack: VisualTaskContextPack;
}) {
  const orderedRefs = [
    ...(input.plan.baseImage ? [{ ...input.plan.baseImage, role: "base_image" as const }] : []),
    ...input.plan.references.filter((ref) => ref.role !== "ignore"),
  ];
  const seenNodeIds = new Set<string>();
  const referenceImages: VisualBriefReferenceImage[] = [];

  for (const ref of orderedRefs) {
    const image = findVisualTaskContextImage(input.contextPack, ref);
    if (!image?.nodeId || !image.imageUrl || seenNodeIds.has(image.nodeId)) continue;
    seenNodeIds.add(image.nodeId);
    referenceImages.push({
      nodeId: image.nodeId,
      order: referenceImages.length + 1,
      label: `Image ${referenceImages.length + 1}`,
      imageUrl: image.imageUrl,
    });
    if (referenceImages.length >= 8) break;
  }

  return referenceImages;
}

function buildVisualBriefPlanFromVisualTaskPlan(input: {
  plan: VisualTaskPlan;
  referenceImages: VisualBriefReferenceImage[];
}): VisualBriefPlan {
  const referenceRoles = input.referenceImages.map((image) => {
    const planRef =
      input.plan.references.find((ref) => ref.nodeId === image.nodeId || ref.imageId === `node:${image.nodeId}`) ??
      (input.plan.baseImage?.nodeId === image.nodeId || input.plan.baseImage?.imageId === `node:${image.nodeId}`
        ? { role: "base_image" as const, reason: input.plan.baseImage.reason }
        : null);
    const role = planRef ? visualTaskPlanRoleToBriefRole(planRef.role) : image.order === 1 ? "edit_target" : "style_reference";

    return {
      imageId: image.label,
      nodeId: image.nodeId,
      order: image.order,
      role,
      roleDescription: planRef?.reason ?? "Reference selected by GPT VisualTaskPlanner.",
      mustPreserve: input.plan.preserveInstructions.slice(0, 6),
      mustNotCopy: [],
    };
  });

  return {
    intent:
      input.plan.taskType === "current_image_delta" || input.plan.taskType === "correction"
        ? "add_elements"
        : input.plan.taskType === "reference_style_generation"
          ? "style_transfer"
          : "generate_image",
    referenceRoles,
    mustPreserve: input.plan.preserveInstructions,
    mustChange: input.plan.changeInstructions,
    compositionRequirements: [],
    sceneRequirements: [],
    styleRequirements: [],
    negativeConstraints: [],
    finalImagePrompt: input.plan.finalImagePrompt,
  };
}

function buildCurrentImageDeltaBasePlanImage(baseCandidate: CurrentImageDeltaBaseCandidate) {
  return {
    imageId: baseCandidate.imageId,
    ...(baseCandidate.nodeId ? { nodeId: baseCandidate.nodeId } : {}),
    ...(baseCandidate.label ? { label: baseCandidate.label } : {}),
    reason: baseCandidate.reason || "Selected/current image is the base image.",
  };
}

function isSameVisualTaskPlanImageRef(
  ref: { imageId?: string; nodeId?: string; label?: string },
  baseCandidate: CurrentImageDeltaBaseCandidate
) {
  return (
    (baseCandidate.nodeId && ref.nodeId === baseCandidate.nodeId) ||
    ref.imageId === baseCandidate.imageId ||
    (baseCandidate.label && ref.label === baseCandidate.label)
  );
}

function ensureCurrentImageDeltaFinalPrompt(input: {
  prompt: string;
  message: string;
  plan: VisualTaskPlan;
}) {
  const requestedChange = clampText(input.message.replace(/\s+/g, " ").trim(), 700);
  const prompt = input.prompt.trim();
  const basePrompt =
    prompt ||
    `Use the current/base image as the base image. Only add or change the requested local detail: ${requestedChange}.`;
  const textChangeSuffix = input.plan.textPolicy.userRequestedNoText
    ? "Follow the user's explicit text removal/no-text instruction."
    : "Preserve existing text content and typography layout. Do not add, delete, rewrite, or change existing text unless the user explicitly requested a text change.";

  return [
    basePrompt,
    "Use the current/base image as the base image.",
    `Only add or change the requested local detail: ${requestedChange}.`,
    "Keep everything else unchanged, including people, product, composition, background, lighting, existing text content, and typography layout.",
    textChangeSuffix,
  ].join("\n\n");
}

function forceCurrentImageDeltaPlanBase(input: {
  plan: VisualTaskPlan;
  baseCandidate: CurrentImageDeltaBaseCandidate;
  message: string;
}): VisualTaskPlan {
  const baseImage = buildCurrentImageDeltaBasePlanImage(input.baseCandidate);
  const baseReference = {
    ...baseImage,
    role: "base_image" as const,
    reason: baseImage.reason,
  };
  const references = [
    baseReference,
    ...input.plan.references.filter((ref) => !isSameVisualTaskPlanImageRef(ref, input.baseCandidate)),
  ].slice(0, 12);

  return {
    ...input.plan,
    baseImage,
    references,
    changeInstructions: input.plan.changeInstructions.length
      ? input.plan.changeInstructions
      : [`Only add or change the requested local detail: ${input.message}`],
    preserveInstructions: [
      ...input.plan.preserveInstructions,
      "Keep everything else unchanged, including existing text content and typography layout.",
      "Do not add, delete, rewrite, or change existing text unless the user explicitly requested a text change.",
    ],
    textPolicy: {
      ...input.plan.textPolicy,
      preserveExistingText: true,
      allowPosterText: input.plan.textPolicy.userRequestedNoText ? input.plan.textPolicy.allowPosterText : false,
      doNotCopyReferenceText: true,
      avoidGarbledText: true,
    },
    finalImagePrompt: ensureCurrentImageDeltaFinalPrompt({
      prompt: input.plan.finalImagePrompt,
      message: input.message,
      plan: input.plan,
    }),
  };
}

function isRecoverableCurrentImageDeltaPlannerFailure(plan: VisualTaskPlan) {
  return (
    plan.taskType === "clarification_needed" &&
    /VisualTaskPlanner (failed|returned an invalid response)/i.test(plan.userIntentSummary)
  );
}

function buildDeterministicCurrentImageDeltaPlan(input: {
  message: string;
  baseCandidate: CurrentImageDeltaBaseCandidate;
}): VisualTaskPlan {
  const baseImage = buildCurrentImageDeltaBasePlanImage(input.baseCandidate);
  const plan: VisualTaskPlan = {
    taskType: "current_image_delta",
    baseImage,
    references: [
      {
        ...baseImage,
        role: "base_image",
        reason: "Use the selected/current image as the base image.",
      },
    ],
    userIntentSummary: "Apply a local change to the selected/current image.",
    changeInstructions: [`Only add or change the requested local detail: ${input.message}`],
    preserveInstructions: [
      "Keep everything else unchanged, including existing text content and typography layout.",
      "Do not add, delete, rewrite, or change existing text unless the user explicitly requested a text change.",
    ],
    textPolicy: {
      preserveExistingText: true,
      allowPosterText: false,
      doNotCopyReferenceText: true,
      avoidGarbledText: true,
      userRequestedNoText: false,
    },
    finalImagePrompt: "",
    userVisibleSummary: "Apply the requested local change to the current image while keeping the rest unchanged.",
    confidence: 0.82,
  };

  return {
    ...plan,
    finalImagePrompt: ensureCurrentImageDeltaFinalPrompt({
      prompt: plan.finalImagePrompt,
      message: input.message,
      plan,
    }),
  };
}

async function buildGatedVisualTaskPlannerPlan(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  message: string;
  context: AgentCanvasContext;
  contextPack?: VisualTaskContextPack;
  imageGenerationSettings?: AgentImageGenerationSettings;
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
}): Promise<WorkflowAgentPlan | null> {
  return (await buildGatedVisualTaskPlannerPlanWithDiagnostics(input)).plan;
}

async function buildGatedVisualTaskPlannerPlanWithDiagnostics(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  message: string;
  context: AgentCanvasContext;
  contextPack?: VisualTaskContextPack;
  imageGenerationSettings?: AgentImageGenerationSettings;
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
}): Promise<GatedVisualTaskPlannerResult> {
  const baseSelection = selectCurrentImageDeltaBaseCandidate(input.contextPack);
  if (!input.contextPack || !baseSelection.candidate) {
    return {
      plan: null,
      failureCategory: baseSelection.failureCategory ?? "missing_base_image",
    };
  }

  const plannerContextPack = prioritizeCurrentImageDeltaBaseCandidate(input.contextPack, baseSelection.candidate);

  let plan = await planVisualTaskWithGPT({ contextPack: plannerContextPack, reasoningRunner: input.reasoningRunner });
  if (isRecoverableCurrentImageDeltaPlannerFailure(plan)) {
    plan = buildDeterministicCurrentImageDeltaPlan({
      message: input.message,
      baseCandidate: baseSelection.candidate,
    });
  }
  if (plan.taskType === "current_image_delta") {
    plan = forceCurrentImageDeltaPlanBase({
      plan,
      baseCandidate: baseSelection.candidate,
      message: input.message,
    });
  }
  if (plan.taskType !== "current_image_delta" || plan.confidence < 0.65 || !plan.baseImage) {
    return { plan: null, failureCategory: "planner_schema_failed" };
  }

  const referenceImages = ensureCurrentImageDeltaBaseReferenceImage({
    referenceImages: buildReferenceImagesFromVisualTaskPlan({
      plan,
      contextPack: plannerContextPack,
    }),
    baseCandidate: baseSelection.candidate,
  });
  if (!baseSelection.candidate.nodeId || !referenceImages.some((image) => image.nodeId === baseSelection.candidate?.nodeId)) {
    return { plan: null, failureCategory: "image_payload_missing_base" };
  }

  const validation = validateFinalImagePromptForImageGeneration({
    prompt: plan.finalImagePrompt,
    plan,
    contextPack: plannerContextPack,
  });
  if (!validation.ok) {
    logPlannerEvent("plan_rejected", {
      planSource: FALLBACK_PLAN_SOURCE,
      intent: "visual_task_planner_validator_rejected",
      actionCount: 0,
      rejectedReason: validation.issues.join("; "),
    });
    return {
      plan: null,
      failureCategory: "prompt_validator_rejected",
      issues: validation.issues,
    };
  }

  const brief = buildVisualBriefPlanFromVisualTaskPlan({
    plan,
    referenceImages,
  });

  return {
    plan: buildVisualBriefGeneratePlan({
      message: input.message,
      context: input.context,
      brief,
      referenceImages,
      imageGenerationSettings: input.imageGenerationSettings,
      visualBriefTask: input.visualBriefTask,
      finalImagePromptOverride: plan.finalImagePrompt,
      requestedCount: parseRequestedImageCount(input.message),
    }),
  };
}

async function buildVisualIntentRoutedPlan(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  message: string;
  context: AgentCanvasContext;
  conversation?: AgentMessage[];
  referenceImages: VisualBriefReferenceImage[];
  imageGenerationSettings?: AgentImageGenerationSettings;
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
  visualTaskContextPack?: VisualTaskContextPack;
}): Promise<WorkflowAgentPlan | null> {
  const gatedVisualTaskPlan = await buildGatedVisualTaskPlannerPlan({
    reasoningRunner: input.reasoningRunner,
    message: input.message,
    context: input.context,
    contextPack: input.visualTaskContextPack,
    imageGenerationSettings: input.imageGenerationSettings,
    visualBriefTask: input.visualBriefTask,
  }).catch((error) => {
    logPlannerEvent("plan_rejected", {
      planSource: FALLBACK_PLAN_SOURCE,
      intent: "visual_task_planner_rejected",
      actionCount: 0,
      rejectedReason: summarizeWorkflowAgentSchemaError(error),
    });
    return null;
  });
  if (gatedVisualTaskPlan) {
    return gatedVisualTaskPlan;
  }

  if (!shouldRouteVisualIntent({
    context: input.context,
    conversation: input.conversation,
    referenceImages: input.referenceImages,
  })) {
    return null;
  }

  const routedReferenceImages =
    input.referenceImages.length > 0
      ? input.referenceImages
      : getSelectedVisualBriefReferenceImages(input.context);
  const contextPack = buildVisualIntentContextPack({
    message: input.message,
    context: input.context,
    conversation: input.conversation,
    referenceImages: routedReferenceImages,
    imageGenerationSettings: input.imageGenerationSettings,
  });
  const decision = await routeVisualIntent({
    reasoningRunner: input.reasoningRunner,
    userMessage: input.message,
    referenceImages: routedReferenceImages,
    contextPack,
  });

  if (decision.executionMode === "normal_chat" || decision.executionMode === "normal_planner") {
    return null;
  }

  const clarificationQuestion = decision.requiresClarification?.question?.trim();
  if (decision.executionMode === "ask_clarify") {
    if (!clarificationQuestion && routedReferenceImages.length > 0 && looksLikeVisualModificationRequest(input.message)) {
      const brief = await planVisualBrief({
        reasoningRunner: input.reasoningRunner,
        userMessage: buildVisualIntentRouterFallbackBriefMessage(input.message),
        referenceImages: routedReferenceImages,
      });
      const visualTaskIR = buildVisualTaskIRFromVisualIntent({
        userMessage: input.message,
        decision: buildFallbackVisualIntentDecision(input.message),
        referenceImages: routedReferenceImages,
        brief,
      });
      return buildVisualBriefGeneratePlan({
        message: input.message,
        context: input.context,
        brief,
        referenceImages: routedReferenceImages,
        imageGenerationSettings: input.imageGenerationSettings,
        visualBriefTask: input.visualBriefTask,
        finalImagePromptOverride: compileFinalImagePromptFromVisualTaskIR(visualTaskIR),
        requestedCount: parseRequestedImageCount(input.message),
      });
    }

    return buildFallbackPlan(
      "需要确认图片修改目标。",
      clarificationQuestion ?? "我需要确认你说的图1、图2或目标图片分别是哪张。"
    );
  }

  if (!isVisualIntentExecutionMode(decision)) {
    if (decision.domain === "visual") {
      return buildFallbackPlan(
        "这次没有修改画布。",
        decision.reason || "这个视觉请求暂时无法安全转换成当前支持的 VisualBrief 出图链路。"
      );
    }
    return null;
  }

  if (routedReferenceImages.length === 0) {
    return buildFallbackPlan(
      "需要图片引用。",
      "这个请求属于图片修改任务，请先引用目标图和参考图，或选中一张有可读图片结果的 image 节点。"
    );
  }

  const plannerMessage = buildVisualIntentBriefMessage({
    userMessage: input.message,
    decision,
  });
  const brief = await planVisualBrief({
    reasoningRunner: input.reasoningRunner,
    userMessage: plannerMessage,
    referenceImages: routedReferenceImages,
  });
  const visualTaskIR = buildVisualTaskIRFromVisualIntent({
    userMessage: input.message,
    decision,
    referenceImages: routedReferenceImages,
    brief,
  });

  return buildVisualBriefGeneratePlan({
    message: input.message,
    context: input.context,
    brief,
    referenceImages: routedReferenceImages,
    imageGenerationSettings: input.imageGenerationSettings,
    visualBriefTask: input.visualBriefTask,
    finalImagePromptOverride: compileFinalImagePromptFromVisualTaskIR(visualTaskIR),
    requestedCount: parseRequestedImageCount(input.message),
  });
}

function canRunGatewayTextToImage(input: {
  decision: VisualTaskGatewayDecision;
  referenceImages: VisualBriefReferenceImage[];
  visualBriefCorrection?: unknown;
  hasVisualTaskContextImages: boolean;
  selectedImageCount: number;
}) {
  const allowsAmbientContextOverride = input.decision.taskSwitchingDecision
    ? isExplicitNewTextToImageDecision(input.decision.taskSwitchingDecision)
    : false;

  return (
    input.decision.route === "text_to_image" &&
    input.decision.confidence >= 0.75 &&
    input.decision.shouldRunImageGeneration &&
    input.decision.allowsNoReferenceImages &&
    !input.decision.requiresImages &&
    !input.decision.shouldUseReferenceImages &&
    !input.decision.shouldUseSelectedOrCurrentImage &&
    input.referenceImages.length === 0 &&
    (!input.visualBriefCorrection || allowsAmbientContextOverride) &&
    (!input.hasVisualTaskContextImages || allowsAmbientContextOverride) &&
    (input.selectedImageCount === 0 || allowsAmbientContextOverride)
  );
}

function getTaskSwitchingRuntimeDiagnosticFields(
  decision?: VisualTaskSwitchingDecision
): Pick<
  VisualTaskRuntimeDiagnostic,
  | "taskSwitchingExplicitIntent"
  | "isNewTask"
  | "hasInheritanceIntent"
  | "ignoredHistoricalVisualContext"
  | "usedSelectedImage"
  | "usedHistoricalVisualContext"
  | "taskSwitchingReason"
> {
  if (!decision) return {};

  return {
    taskSwitchingExplicitIntent: decision.explicitIntent,
    isNewTask: decision.isNewTask,
    hasInheritanceIntent: decision.hasInheritanceIntent,
    ignoredHistoricalVisualContext: decision.shouldIgnoreHistoricalVisualContext,
    usedSelectedImage: decision.shouldUseSelectedImage,
    usedHistoricalVisualContext: decision.shouldUseHistoricalVisualContext,
    taskSwitchingReason: decision.reason,
  };
}

function expectedGatewayRoutesForTurnPlan(plan: VisualAgentTurnPlan): Set<VisualTaskGatewayDecision["route"]> {
  if (plan.replyType === "answer_only") return new Set(["normal_chat"]);
  if (plan.replyType === "analyze_image") return new Set(["image_question", "clarification_needed"]);
  if (plan.replyType === "edit_current_image") return new Set(["current_image_delta", "clarification_needed"]);
  if (plan.replyType === "reference_generation") return new Set(["reference_image_generation", "clarification_needed"]);
  if (plan.replyType === "clarification") return new Set(["clarification_needed", "normal_chat"]);
  if (plan.replyType === "generate_images") {
    if (plan.generation?.mode === "reference_based") return new Set(["reference_image_generation", "clarification_needed"]);
    if (plan.generation?.mode === "same_type_as_previous" || plan.generation?.mode === "optimized_from_analysis") {
      return new Set(["reference_image_generation", "text_to_image", "clarification_needed"]);
    }
    return new Set(["text_to_image", "reference_image_generation"]);
  }
  return new Set(["unsupported"]);
}

function buildTurnPlannerDryRunDiagnostic(input: {
  plan?: VisualAgentTurnPlan | null;
  failureReason?: string;
  existingGatewayRoute: VisualTaskGatewayDecision["route"];
}): VisualAgentTurnPlannerDryRunDiagnostic {
  const plan = input.plan;
  if (!plan) {
    return {
      existingGatewayRoute: input.existingGatewayRoute,
      turnPlannerDisagreesWithGateway: false,
      turnPlannerFailureReason: input.failureReason ? clampText(input.failureReason, 160) : "unknown_turn_planner_failure",
    };
  }

  const expectedRoutes = expectedGatewayRoutesForTurnPlan(plan);
  return {
    turnPlannerReplyType: plan.replyType,
    turnPlannerMode: plan.generation?.mode,
    turnPlannerCount: plan.generation?.count,
    turnPlannerConfidence: plan.confidence,
    turnPlannerUsesPreviousImageAnalysis: plan.contextUsage.usePreviousImageAnalysis,
    turnPlannerNeedsClarification: plan.needsClarification,
    existingGatewayRoute: input.existingGatewayRoute,
    turnPlannerDisagreesWithGateway: !expectedRoutes.has(input.existingGatewayRoute),
  };
}

function expectedGatewayRoutesForSemanticIntent(intent: AgentSemanticExecutionIntent): Set<VisualTaskGatewayDecision["route"]> {
  if (intent === "none") return new Set(["normal_chat", "clarification_needed"]);
  if (intent === "web_assisted_chat") return new Set(["normal_chat", "web_assisted_chat"]);
  if (intent === "text_to_image") return new Set(["text_to_image", "reference_image_generation"]);
  if (intent === "image_question") return new Set(["image_question", "clarification_needed"]);
  if (intent === "current_image_delta") return new Set(["current_image_delta", "clarification_needed"]);
  if (intent === "reference_image_generation") return new Set(["reference_image_generation", "text_to_image", "clarification_needed"]);
  if (intent === "crop_image" || intent === "outpaint_image") return new Set(["unsupported", "clarification_needed"]);
  return new Set(["unsupported"]);
}

function buildSemanticTurnDryRunDiagnostic(input: {
  result: AgentSemanticTurnPlannerResult;
  existingGatewayRoute?: VisualTaskGatewayDecision["route"];
  takeover?: SemanticTakeoverEvaluation;
  semanticImageQuestionExecutedRoute?: VisualTaskGatewayDecision["route"];
}): VisualAgentSemanticTurnDryRunDiagnostic {
  const plan = input.result.plan;
  const expectedRoutes = expectedGatewayRoutesForSemanticIntent(plan.executionIntent);
  return {
    semanticUserGoalType: plan.userGoalType,
    semanticExecutionIntent: plan.executionIntent,
    semanticRequiresCanvasExecution: plan.requiresCanvasExecution,
    semanticIgnoreAmbientImages: plan.contextPolicy.ignoreAmbientImages,
    semanticUseSelectedImage: plan.contextPolicy.useSelectedImage,
    semanticUseCurrentImage: plan.contextPolicy.useCurrentImage,
    semanticUseMessageImages: plan.contextPolicy.useMessageImages,
    semanticConfidence: plan.confidence,
    semanticNeedsClarification: plan.needsClarification,
    semanticFailureReason: input.result.failureReason ? clampText(input.result.failureReason, 160) : undefined,
    semanticSchemaIssueCodes: input.result.schemaIssueCodes,
    semanticRawShape: input.result.rawShape,
    semanticRecoveredByNormalizer: input.result.recoveredByNormalizer,
    existingGatewayRoute: input.existingGatewayRoute,
    semanticDisagreesWithGateway: input.existingGatewayRoute ? !expectedRoutes.has(input.existingGatewayRoute) : undefined,
    semanticTakeoverAttempted: input.takeover?.attempted,
    semanticTakeoverApplied: input.takeover?.applied,
    semanticTakeoverRoute: input.takeover?.route,
    semanticTakeoverSkippedReason: input.takeover?.skippedReason,
    semanticCurrentDeltaBaseImageAvailable: input.takeover?.currentDeltaBaseImageAvailable,
    semanticCurrentDeltaFailureReason: input.takeover?.currentDeltaFailureReason,
    semanticCurrentDeltaContextAllowedReason: input.takeover?.currentDeltaContextAllowedReason,
    semanticImageQuestionTakeoverAttempted: input.takeover?.imageQuestionTakeoverAttempted,
    semanticImageQuestionTakeoverApplied: input.takeover?.imageQuestionTakeoverApplied,
    semanticImageQuestionTakeoverSkippedReason: input.takeover?.imageQuestionTakeoverSkippedReason,
    semanticImageQuestionTakeoverAllowedReason: input.takeover?.imageQuestionTakeoverAllowedReason,
    semanticImageQuestionConfidence: input.takeover?.imageQuestionConfidence,
    semanticImageQuestionHasUsableImageContext: input.takeover?.imageQuestionHasUsableImageContext,
    semanticImageQuestionMultiImageRequested: input.takeover?.imageQuestionMultiImageRequested,
    semanticImageQuestionExistingGatewayRoute: input.existingGatewayRoute,
    semanticImageQuestionExecutedRoute: input.semanticImageQuestionExecutedRoute,
  };
}

const SEMANTIC_TAKEOVER_CONFIDENCE_THRESHOLD = 0.75;

type SemanticTakeoverEvaluation = {
  attempted: true;
  applied: boolean;
  route?: VisualTaskSemanticTakeoverRoute;
  skippedReason?: string;
  currentDeltaBaseImageAvailable?: boolean;
  currentDeltaFailureReason?: CurrentImageDeltaFailureCategory | "reference_context_conflict" | "destructive_overwrite_intent";
  currentDeltaContextAllowedReason?: string;
  imageQuestionTakeoverAttempted?: boolean;
  imageQuestionTakeoverApplied?: boolean;
  imageQuestionTakeoverSkippedReason?: string;
  imageQuestionTakeoverAllowedReason?: string;
  imageQuestionConfidence?: number;
  imageQuestionHasUsableImageContext?: boolean;
  imageQuestionMultiImageRequested?: boolean;
};

type SemanticTakeoverInput = {
  result: AgentSemanticTurnPlannerResult;
  visualTaskContextPack?: VisualTaskContextPack;
  visualBriefReferenceImages: VisualBriefReferenceImage[];
  visualBriefCorrection?: unknown;
  userMessage: string;
  requestOrigin?: string;
};

function hasAmbientImageUse(plan: AgentSemanticTurnPlan) {
  return (
    plan.contextPolicy.useMessageImages ||
    plan.contextPolicy.useSelectedImage ||
    plan.contextPolicy.useCurrentImage ||
    plan.contextPolicy.usePreviousImageAnalysis ||
    plan.contextPolicy.usePreviousGeneratedImage
  );
}

function hasDestructiveOverwriteIntent(message: string) {
  const normalized = message.toLowerCase().replace(/\s+/g, "");
  return (
    normalized.includes("覆盖原图") ||
    normalized.includes("替换原图") ||
    normalized.includes("直接覆盖") ||
    normalized.includes("overwriteoriginal") ||
    normalized.includes("replaceoriginal")
  );
}

function hasExplicitMultiImageQuestionIntent(message: string) {
  const normalized = message.toLowerCase();
  const compact = normalized.replace(/\s+/g, "");
  return (
    /\b(compare|both images|two images|these images|multiple images|side by side)\b/i.test(normalized) ||
    compact.includes("\u5bf9\u6bd4") ||
    compact.includes("\u4e24\u5f20") ||
    compact.includes("\u591a\u5f20") ||
    compact.includes("\u8fd9\u51e0\u5f20") ||
    compact.includes("\u5206\u522b") ||
    compact.includes("\u56fe1\u548c\u56fe2") ||
    (compact.includes("\u56fe1") && compact.includes("\u56fe2"))
  );
}

function hasReferenceCompositionIntent(message: string) {
  const normalized = message.toLowerCase();
  const compact = normalized.replace(/\s+/g, "");
  return (
    /\b(image|pic|picture)\s*1\b.*\b(product|object)\b.*\b(image|pic|picture)\s*2\b.*\b(scene|background)\b/i.test(
      normalized
    ) ||
    /\bput\b.*\b(image|pic|picture)\s*1\b.*\binto\b.*\b(image|pic|picture)\s*2\b/i.test(normalized) ||
    compact.includes("\u653e\u8fdb") ||
    compact.includes("\u653e\u5230") ||
    (compact.includes("\u56fe1") &&
      compact.includes("\u56fe2") &&
      (compact.includes("\u4ea7\u54c1") || compact.includes("\u7269\u54c1") || compact.includes("\u573a\u666f")))
  );
}

function hasCurrentImageEditLikeIntent(message: string) {
  const normalized = message.toLowerCase();
  const compact = normalized.replace(/\s+/g, "");
  return (
    /\b(edit|change|modify|turn|make)\b.*\b(this|current)\b.*\b(image|picture|photo)\b/i.test(normalized) ||
    /\bmake\b.*\b(night|daytime|brighter|darker)\b/i.test(normalized) ||
    compact.includes("\u628a\u8fd9\u5f20\u56fe") ||
    compact.includes("\u628a\u5f53\u524d\u56fe") ||
    compact.includes("\u6539\u6210") ||
    compact.includes("\u8c03\u6210") ||
    compact.includes("\u53d8\u6210")
  );
}

function getUsableImageQuestionContext(input: {
  visualTaskContextPack?: VisualTaskContextPack;
  visualBriefReferenceImages: VisualBriefReferenceImage[];
  requestOrigin?: string;
  userMessage: string;
}) {
  const readableImages = collectImageQuestionImages({
    visualTaskContextPack: input.visualTaskContextPack,
    referenceImages: input.visualBriefReferenceImages,
    requestOrigin: input.requestOrigin,
    userMessage: input.userMessage,
  });
  return {
    hasUsableImageContext: readableImages.length > 0,
    readableImageCount: readableImages.length,
  };
}

function evaluateSemanticTakeover(input: SemanticTakeoverInput): SemanticTakeoverEvaluation {
  const result = input.result;
  const plan = result.plan;
  const semanticImageQuestionMultiImageRequested = hasExplicitMultiImageQuestionIntent(input.userMessage);
  const semanticImageQuestionBaseDiagnostic = {
    imageQuestionTakeoverAttempted: plan.userGoalType === "image_analysis" || plan.executionIntent === "image_question",
    imageQuestionConfidence: plan.confidence,
    imageQuestionMultiImageRequested: semanticImageQuestionMultiImageRequested,
  };

  if (result.failureReason) {
    return {
      attempted: true,
      applied: false,
      skippedReason: "semantic_failure",
      ...semanticImageQuestionBaseDiagnostic,
      imageQuestionTakeoverApplied: false,
      imageQuestionTakeoverSkippedReason: semanticImageQuestionBaseDiagnostic.imageQuestionTakeoverAttempted
        ? "semantic_failure"
        : undefined,
    };
  }
  if (plan.needsClarification) {
    return {
      attempted: true,
      applied: false,
      skippedReason: "needs_clarification",
      ...semanticImageQuestionBaseDiagnostic,
      imageQuestionTakeoverApplied: false,
      imageQuestionTakeoverSkippedReason: semanticImageQuestionBaseDiagnostic.imageQuestionTakeoverAttempted
        ? "needs_clarification"
        : undefined,
    };
  }
  if (plan.confidence < SEMANTIC_TAKEOVER_CONFIDENCE_THRESHOLD) {
    return {
      attempted: true,
      applied: false,
      skippedReason: "low_confidence",
      ...semanticImageQuestionBaseDiagnostic,
      imageQuestionTakeoverApplied: false,
      imageQuestionTakeoverSkippedReason: semanticImageQuestionBaseDiagnostic.imageQuestionTakeoverAttempted
        ? "low_confidence"
        : undefined,
    };
  }

  if (plan.userGoalType === "normal_answer" || plan.userGoalType === "prompt_text") {
    if (plan.executionIntent !== "none" || plan.requiresCanvasExecution) {
      return { attempted: true, applied: false, skippedReason: "intent_conflict" };
    }
    if (hasAmbientImageUse(plan)) {
      return { attempted: true, applied: false, skippedReason: "context_policy_conflict" };
    }
    return { attempted: true, applied: true, route: "normal_chat" };
  }

  if (plan.userGoalType === "image_result") {
    if (plan.executionIntent !== "text_to_image") {
      return { attempted: true, applied: false, skippedReason: "unsupported_execution_intent" };
    }
    if (!plan.requiresCanvasExecution) {
      return { attempted: true, applied: false, skippedReason: "intent_conflict" };
    }
    if (!plan.contextPolicy.ignoreAmbientImages || hasAmbientImageUse(plan)) {
      return { attempted: true, applied: false, skippedReason: "context_policy_conflict" };
    }
    return { attempted: true, applied: true, route: "text_to_image" };
  }

  if (plan.userGoalType === "image_analysis") {
    if (plan.executionIntent !== "image_question") {
      return {
        attempted: true,
        applied: false,
        skippedReason: "unsupported_execution_intent",
        ...semanticImageQuestionBaseDiagnostic,
        imageQuestionTakeoverApplied: false,
        imageQuestionTakeoverSkippedReason: "unsupported_execution_intent",
      };
    }
    const hasImageQuestionContextRequest =
      plan.contextPolicy.useSelectedImage ||
      plan.contextPolicy.useCurrentImage ||
      plan.contextPolicy.useMessageImages ||
      (input.visualTaskContextPack?.selectedImages.length ?? 0) > 0 ||
      (input.visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0 ||
      (input.visualTaskContextPack?.messageImages.length ?? 0) > 0 ||
      input.visualBriefReferenceImages.length > 0;
    if (!hasImageQuestionContextRequest) {
      return {
        attempted: true,
        applied: false,
        skippedReason: "context_policy_conflict",
        ...semanticImageQuestionBaseDiagnostic,
        imageQuestionTakeoverApplied: false,
        imageQuestionTakeoverSkippedReason: "context_policy_conflict",
      };
    }
    if (hasCurrentImageEditLikeIntent(input.userMessage)) {
      return {
        attempted: true,
        applied: false,
        skippedReason: "current_image_delta_intent_conflict",
        ...semanticImageQuestionBaseDiagnostic,
        imageQuestionTakeoverApplied: false,
        imageQuestionTakeoverSkippedReason: "current_image_delta_intent_conflict",
      };
    }
    if (hasReferenceCompositionIntent(input.userMessage) || plan.contextPolicy.usePreviousGeneratedImage) {
      return {
        attempted: true,
        applied: false,
        skippedReason: "reference_context_conflict",
        ...semanticImageQuestionBaseDiagnostic,
        imageQuestionTakeoverApplied: false,
        imageQuestionTakeoverSkippedReason: "reference_context_conflict",
      };
    }
    if (input.visualBriefCorrection) {
      return {
        attempted: true,
        applied: false,
        skippedReason: "correction_context_present",
        ...semanticImageQuestionBaseDiagnostic,
        imageQuestionTakeoverApplied: false,
        imageQuestionTakeoverSkippedReason: "correction_context_present",
      };
    }

    const imageQuestionContext = getUsableImageQuestionContext({
      visualTaskContextPack: input.visualTaskContextPack,
      visualBriefReferenceImages: input.visualBriefReferenceImages,
      requestOrigin: input.requestOrigin,
      userMessage: input.userMessage,
    });
    if (!imageQuestionContext.hasUsableImageContext) {
      return {
        attempted: true,
        applied: false,
        skippedReason: "missing_image_context",
        ...semanticImageQuestionBaseDiagnostic,
        imageQuestionTakeoverApplied: false,
        imageQuestionTakeoverSkippedReason: "missing_image_context",
        imageQuestionHasUsableImageContext: false,
      };
    }

    return {
      attempted: true,
      applied: true,
      route: "image_question",
      ...semanticImageQuestionBaseDiagnostic,
      imageQuestionTakeoverApplied: true,
      imageQuestionTakeoverAllowedReason: plan.requiresCanvasExecution
        ? "non_generative_image_question"
        : undefined,
      imageQuestionHasUsableImageContext: true,
    };
  }

  if (plan.userGoalType === "image_edit_result") {
    if (plan.executionIntent !== "current_image_delta") {
      return { attempted: true, applied: false, skippedReason: "unsupported_execution_intent" };
    }
    if (!plan.requiresCanvasExecution) {
      return { attempted: true, applied: false, skippedReason: "intent_conflict" };
    }
    const hasCurrentDeltaImageContextRequest =
      plan.contextPolicy.useSelectedImage ||
      plan.contextPolicy.useCurrentImage ||
      plan.contextPolicy.useMessageImages ||
      (input.visualTaskContextPack?.selectedImages.length ?? 0) > 0 ||
      (input.visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0 ||
      (input.visualTaskContextPack?.messageImages.length ?? 0) > 0;
    if (!hasCurrentDeltaImageContextRequest) {
      return { attempted: true, applied: false, skippedReason: "context_policy_conflict" };
    }
    if (
      plan.contextPolicy.usePreviousImageAnalysis ||
      plan.contextPolicy.usePreviousGeneratedImage ||
      input.visualBriefReferenceImages.length > 1
    ) {
      return {
        attempted: true,
        applied: false,
        skippedReason: "reference_context_conflict",
      };
    }
    if (input.visualBriefCorrection) {
      return { attempted: true, applied: false, skippedReason: "correction_context_present" };
    }
    if (hasDestructiveOverwriteIntent(input.userMessage)) {
      return {
        attempted: true,
        applied: false,
        skippedReason: "destructive_overwrite_intent",
      };
    }

    const baseSelection = selectCurrentImageDeltaBaseCandidate(input.visualTaskContextPack);
    if (!baseSelection.candidate) {
      const failureReason = baseSelection.failureCategory ?? "missing_base_image";
      return {
        attempted: true,
        applied: false,
        skippedReason: failureReason,
        currentDeltaBaseImageAvailable: false,
        currentDeltaFailureReason: failureReason,
      };
    }

    return {
      attempted: true,
      applied: true,
      route: "current_image_delta",
      currentDeltaBaseImageAvailable: true,
      currentDeltaContextAllowedReason:
        plan.contextPolicy.useMessageImages &&
        !plan.contextPolicy.useSelectedImage &&
        !plan.contextPolicy.useCurrentImage
          ? "message_image_context_allowed"
          : undefined,
    };
  }

  return { attempted: true, applied: false, skippedReason: "unsupported_goal_type" };
}

function buildSemanticTakeoverGatewayDecision(input: {
  route: VisualTaskSemanticTakeoverRoute;
  confidence: number;
  diagnostic: VisualAgentSemanticTurnDryRunDiagnostic;
}): VisualTaskGatewayDecision {
  const isImageQuestionRoute = input.route === "image_question";
  const isCurrentDeltaRoute = input.route === "current_image_delta";
  return {
    route: input.route,
    confidence: input.confidence,
    reason: "Semantic takeover selected an allowlisted route.",
    shouldRunImageGeneration: input.route !== "normal_chat" && !isImageQuestionRoute,
    requiresImages: isCurrentDeltaRoute || isImageQuestionRoute,
    allowsNoReferenceImages: !isCurrentDeltaRoute && !isImageQuestionRoute,
    shouldUseSelectedOrCurrentImage: isCurrentDeltaRoute || isImageQuestionRoute,
    shouldUseReferenceImages: isImageQuestionRoute,
    semanticTurnDryRunDiagnostic: input.diagnostic,
  };
}

function stripAmbientVisualContextForSemanticChat(
  input: RunWorkflowAgentOrchestratorInput
): RunWorkflowAgentOrchestratorInput {
  return {
    ...input,
    canvasContext: {
      ...input.canvasContext,
      selectedNodeIds: [],
      focusedNodeId: null,
    },
    options: input.options
      ? {
          ...input.options,
          visualBriefReferenceImages: [],
          visualBriefCorrection: undefined,
          visualBriefTask: undefined,
          visualTaskContextPack: undefined,
        }
      : input.options,
  };
}

function parseRequestedImageCount(message: string): number | undefined {
  const normalized = message.replace(/\s+/g, "");
  const digitMatch = normalized.match(/([1-4])(?:张|个|版|款|幅)/);
  if (digitMatch?.[1]) return Number(digitMatch[1]);
  if (normalized.includes("四张") || normalized.includes("四个") || normalized.includes("四版")) return 4;
  if (normalized.includes("三张") || normalized.includes("三个") || normalized.includes("三版")) return 3;
  if (normalized.includes("两张") || normalized.includes("二张") || normalized.includes("两个") || normalized.includes("两版")) return 2;
  return undefined;
}

function hasExplicitImageGenerationExecutionIntent(message: string) {
  const normalized = message.toLowerCase().replace(/\s+/g, "");
  const hasImageTarget =
    normalized.includes("图") ||
    normalized.includes("图片") ||
    normalized.includes("张") ||
    normalized.includes("版") ||
    normalized.includes("image") ||
    normalized.includes("poster");
  const hasGenerationVerb =
    normalized.includes("出图") ||
    normalized.includes("生成") ||
    normalized.includes("画") ||
    normalized.includes("做") ||
    normalized.includes("出") ||
    normalized.includes("generate") ||
    normalized.includes("create") ||
    normalized.includes("make");
  return hasImageTarget && hasGenerationVerb;
}

function coerceExplicitGenerationTurnPlan(input: {
  plan: VisualAgentTurnPlan | null;
  userMessage: string;
  recentImageQuestionContext?: ImageQuestionContext | null;
  taskSwitchingDecision?: VisualTaskSwitchingDecision;
}): VisualAgentTurnPlan | null {
  const existingPlan = input.plan;
  if (!hasExplicitImageGenerationExecutionIntent(input.userMessage)) return existingPlan;
  const explicitCount = parseRequestedImageCount(input.userMessage);
  if (existingPlan?.replyType === "generate_images" && existingPlan.generation) {
    if (!explicitCount || existingPlan.generation.count === explicitCount) return existingPlan;
    return {
      ...existingPlan,
      generation: {
        ...existingPlan.generation,
        count: explicitCount,
        variantStrategy: explicitCount > 1 ? "same_direction_variants" : existingPlan.generation.variantStrategy,
      },
    };
  }
  if (
    existingPlan &&
    !["answer_only", "clarification", "generate_images"].includes(existingPlan.replyType)
  ) {
    return existingPlan;
  }

  const count = explicitCount ?? 1;
  const usePreviousImageAnalysis = shouldAllowPreviousImageAnalysisForTurnGeneration({
    userMessage: input.userMessage,
    recentImageQuestionContext: input.recentImageQuestionContext,
    taskSwitchingDecision: input.taskSwitchingDecision,
  });
  const analysisSummary = input.recentImageQuestionContext?.answerSummary?.trim();
  const basePrompt = [
    usePreviousImageAnalysis
      ? "Create a same-type image based on the previous visual analysis and the referenced image."
      : "Create an image based on the user's current request.",
    `Current request: ${input.userMessage.trim()}`,
    analysisSummary ? `Previous visual analysis guidance: ${analysisSummary}` : "",
    "Keep the result polished, concrete, visually executable, and suitable for image generation.",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    replyType: "generate_images",
    assistantReply:
      existingPlan?.assistantReply ||
      `可以，我会根据你的要求在画布中生成 ${count} 张图片。`,
    intentSummary:
      existingPlan?.intentSummary ||
      (usePreviousImageAnalysis
        ? "Generate images from the previous image analysis."
        : "Generate images from the user's current request."),
    contextUsage: {
      useMessageImages: false,
      useSelectedImage: false,
      usePreviousImageAnalysis,
      usePreviousGeneratedImages: false,
      useRecentVisualBrief: false,
      reason: usePreviousImageAnalysis
        ? "The user explicitly asks to generate images from the previous analysis."
        : "The user explicitly asks to generate images.",
    },
    generation: {
      count,
      mode: usePreviousImageAnalysis ? "same_type_as_previous" : "new_images",
      variantStrategy: count > 1 ? "same_direction_variants" : undefined,
      prompts: Array.from({ length: count }, (_, index) => ({
        title: count > 1 ? `方案 ${index + 1}` : "Generated image",
        finalImagePrompt: basePrompt,
        referenceNodeIds: [],
      })),
    },
    confidence: Math.max(existingPlan?.confidence ?? 0, 0.78),
    needsClarification: false,
    clarificationQuestion: undefined,
    requiresCanvasExecution: true,
  };
}

function shouldAllowPreviousImageAnalysisForTurnGeneration(input: {
  userMessage: string;
  recentImageQuestionContext?: ImageQuestionContext | null;
  taskSwitchingDecision?: VisualTaskSwitchingDecision;
}) {
  const explicitAnalysisContinuation =
    input.taskSwitchingDecision?.explicitIntent === "image_question_to_generation" ||
    hasPreviousAnalysisGenerationIntent(input.userMessage);
  return Boolean(
    input.recentImageQuestionContext?.answerSummary?.trim() &&
      explicitAnalysisContinuation &&
      !(input.taskSwitchingDecision ? isExplicitNewTextToImageDecision(input.taskSwitchingDecision) : false)
  );
}

function hasPreviousAnalysisGenerationIntent(message: string) {
  const normalized = message.toLowerCase().replace(/\s+/g, "");
  const hasAnalysisAnchor =
    normalized.includes("根据分析") ||
    normalized.includes("上面分析") ||
    normalized.includes("刚才分析") ||
    normalized.includes("刚才的建议") ||
    normalized.includes("你的建议") ||
    normalized.includes("这类型") ||
    normalized.includes("类似") ||
    normalized.includes("这个方向") ||
    normalized.includes("basedontheanalysis") ||
    normalized.includes("basedonyouranalysis") ||
    normalized.includes("basedonyoursuggestions");
  const hasGenerationIntent =
    normalized.includes("出图") ||
    normalized.includes("出") ||
    normalized.includes("生成") ||
    normalized.includes("做") ||
    normalized.includes("画") ||
    normalized.includes("图") ||
    normalized.includes("image") ||
    normalized.includes("generate") ||
    normalized.includes("create") ||
    normalized.includes("make");
  return hasAnalysisAnchor && hasGenerationIntent;
}

function sanitizeTurnPlannerPlanForTaskSwitching(input: {
  plan: VisualAgentTurnPlan | null;
  userMessage: string;
  taskSwitchingDecision?: VisualTaskSwitchingDecision;
  recentImageQuestionContext?: ImageQuestionContext | null;
}): VisualAgentTurnPlan | null {
  const plan = input.plan;
  if (!plan) return null;

  const shouldIgnoreHistoricalContext =
    input.taskSwitchingDecision?.shouldIgnoreHistoricalVisualContext === true ||
    (input.taskSwitchingDecision ? isExplicitNewTextToImageDecision(input.taskSwitchingDecision) : false);
  const allowPreviousImageAnalysis = shouldAllowPreviousImageAnalysisForTurnGeneration({
    userMessage: input.userMessage,
    recentImageQuestionContext: input.recentImageQuestionContext,
    taskSwitchingDecision: input.taskSwitchingDecision,
  });
  const shouldClearPreviousImageAnalysis = plan.contextUsage.usePreviousImageAnalysis && !allowPreviousImageAnalysis;
  const shouldClearHistoricalContext =
    shouldIgnoreHistoricalContext &&
    (plan.contextUsage.useSelectedImage ||
      plan.contextUsage.usePreviousGeneratedImages ||
      plan.contextUsage.useRecentVisualBrief);

  if (!shouldClearPreviousImageAnalysis && !shouldClearHistoricalContext) {
    return plan;
  }

  const nextGeneration = plan.generation
    ? {
        ...plan.generation,
        mode:
          shouldClearPreviousImageAnalysis &&
          (plan.generation.mode === "same_type_as_previous" || plan.generation.mode === "optimized_from_analysis")
            ? "new_images"
            : plan.generation.mode,
        prompts: plan.generation.prompts.map((prompt) => ({
          ...prompt,
          referenceNodeIds: shouldIgnoreHistoricalContext ? [] : prompt.referenceNodeIds,
        })),
      }
    : undefined;

  return {
    ...plan,
    contextUsage: {
      ...plan.contextUsage,
      useSelectedImage: shouldIgnoreHistoricalContext ? false : plan.contextUsage.useSelectedImage,
      usePreviousImageAnalysis: shouldClearPreviousImageAnalysis ? false : plan.contextUsage.usePreviousImageAnalysis,
      usePreviousGeneratedImages: shouldIgnoreHistoricalContext ? false : plan.contextUsage.usePreviousGeneratedImages,
      useRecentVisualBrief: shouldIgnoreHistoricalContext ? false : plan.contextUsage.useRecentVisualBrief,
      reason: shouldClearPreviousImageAnalysis
        ? "Task switching policy classified this turn as a new image generation task, so previous image analysis is ignored."
        : plan.contextUsage.reason,
    },
    generation: nextGeneration,
  };
}

function getGatewayRuntimeDiagnosticFields(
  decision?: VisualTaskGatewayDecision
): Pick<
  VisualTaskRuntimeDiagnostic,
  | "taskSwitchingExplicitIntent"
  | "isNewTask"
  | "hasInheritanceIntent"
  | "ignoredHistoricalVisualContext"
  | "usedSelectedImage"
  | "usedHistoricalVisualContext"
  | "taskSwitchingReason"
  | "turnPlannerReplyType"
  | "turnPlannerMode"
  | "turnPlannerCount"
  | "turnPlannerConfidence"
  | "turnPlannerUsesPreviousImageAnalysis"
  | "turnPlannerNeedsClarification"
  | "existingGatewayRoute"
  | "turnPlannerDisagreesWithGateway"
  | "turnPlannerFailureReason"
  | "semanticUserGoalType"
  | "semanticExecutionIntent"
  | "semanticRequiresCanvasExecution"
  | "semanticIgnoreAmbientImages"
  | "semanticUseSelectedImage"
  | "semanticUseCurrentImage"
  | "semanticUseMessageImages"
  | "semanticConfidence"
  | "semanticNeedsClarification"
  | "semanticFailureReason"
  | "semanticDisagreesWithGateway"
  | "semanticCurrentDeltaBaseImageAvailable"
  | "semanticCurrentDeltaFailureReason"
> {
  return {
    ...getTaskSwitchingRuntimeDiagnosticFields(decision?.taskSwitchingDecision),
    ...(decision?.turnPlannerDryRunDiagnostic ?? {}),
    ...(decision?.semanticTurnDryRunDiagnostic ?? {}),
  };
}

const ROUTE_PROMPT_INTERNAL_TERMS = [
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
  "route contract",
  "fallbackRoute",
  "diagnostic",
];

function getImageCreatePrompt(plan: WorkflowAgentPlan) {
  for (const patch of plan.patches) {
    if (patch.op === "create_node" && patch.nodeKind === "image") {
      return patch.node.prompt ?? "";
    }
  }
  return "";
}

function planCreatesImageNode(plan: WorkflowAgentPlan) {
  return plan.patches.some((patch) => patch.op === "create_node" && patch.nodeKind === "image");
}

function planCallsRunImageGeneration(plan: WorkflowAgentPlan) {
  return plan.toolCalls.some((toolCall) => toolCall.name === "run_image_generation");
}

function getPlanPromptCleanlinessStatus(
  plan?: WorkflowAgentPlan
): VisualTaskRuntimeDiagnostic["promptCleanlinessStatus"] {
  if (!plan) return "not_checked";
  const prompt = getImageCreatePrompt(plan);
  if (!prompt) return "not_checked";
  return ROUTE_PROMPT_INTERNAL_TERMS.some((term) => prompt.includes(term)) ? "failed" : "passed";
}

function countVisualTaskContextImages(visualTaskContextPack?: VisualTaskContextPack) {
  return (
    (visualTaskContextPack?.messageImages.length ?? 0) +
    (visualTaskContextPack?.selectedImages.length ?? 0) +
    (visualTaskContextPack?.currentImageCandidates.length ?? 0)
  );
}

function getImageQuestionContextImageUrlKinds(input: {
  visualTaskContextPack?: VisualTaskContextPack;
  referenceImages: VisualBriefReferenceImage[];
  requestOrigin?: string;
}): ImageQuestionImageUrlKind[] {
  const contextPack = input.visualTaskContextPack;
  const images = [
    ...(contextPack?.messageImages ?? []),
    ...(contextPack?.selectedImages ?? []),
    ...(contextPack?.currentImageCandidates ?? []),
  ];
  const kinds = [
    ...images.map((image) => classifyImageQuestionImageUrlKind(image.imageUrl)),
    ...input.referenceImages.map((image) => classifyImageQuestionImageUrlKind(image.imageUrl)),
  ];
  const readableKinds = [
    ...new Set(
      [
        ...(contextPack?.messageImages ?? []),
        ...(contextPack?.selectedImages ?? []),
        ...(contextPack?.currentImageCandidates ?? []),
        ...input.referenceImages.map((image) => ({ imageUrl: image.imageUrl })),
      ]
        .map((image) => classifyImageQuestionImageUrlKind(image.imageUrl))
        .filter((kind) => kind === "http" || kind === "asset_media" || kind === "history_media" || kind === "minflow_assets")
    ),
  ];
  return kinds.length > 0 ? Array.from(new Set([...readableKinds, ...kinds])) : kinds;
}

function getImageQuestionFailureCategory(input: {
  visualTaskContextPack?: VisualTaskContextPack;
  referenceImages: VisualBriefReferenceImage[];
  requestOrigin?: string;
}) {
  const contextPack = input.visualTaskContextPack;
  const images = [
    ...(contextPack?.messageImages ?? []),
    ...(contextPack?.selectedImages ?? []),
    ...(contextPack?.currentImageCandidates ?? []),
  ];
  const rawKinds = getImageQuestionContextImageUrlKinds(input);
  const readableCount = collectImageQuestionImages({
    visualTaskContextPack: contextPack,
    referenceImages: input.referenceImages,
    requestOrigin: input.requestOrigin,
  }).length;
  if (images.length === 0 && input.referenceImages.length === 0) return "missing_base_image";
  if (rawKinds.length === 0) return "empty_image_url";
  if (rawKinds.every((kind) => kind === "empty")) return "empty_image_url";
  // Browser-generated data:image URLs are already provider-readable payloads.
  // They are valid visual inputs; only transient blob URLs and invalid kinds
  // should be reported as unsupported here.
  if (rawKinds.some((kind) => kind === "blob" || kind === "invalid")) return "unsupported_image_url";
  if (readableCount === 0) return "unsupported_image_url";
  return "image_question_planner_failed";
}

function getImageQuestionStableSourceRuntimeDiagnosticFields(
  contextPack?: VisualTaskContextPack,
  requestOrigin?: string
): Pick<
  VisualTaskRuntimeDiagnostic,
  | "imageQuestionStableSourceAttempted"
  | "imageQuestionStableSourceSucceeded"
  | "imageQuestionSelectedImageCount"
  | "imageQuestionReadableImageCount"
  | "imageQuestionStableSourceFailureReason"
  | "imageQuestionContextHasImageUrl"
  | "imageQuestionImageUrlKinds"
> {
  const diagnostics = contextPack?.imageQuestionStableSource;
  const images = [
    ...(contextPack?.messageImages ?? []),
    ...(contextPack?.selectedImages ?? []),
    ...(contextPack?.currentImageCandidates ?? []),
  ];
  const readableImages = collectImageQuestionImages({
    visualTaskContextPack: contextPack,
    requestOrigin,
  });
  const imageUrlKinds = Array.from(
    new Set(
      images
        .map((image) => classifyImageQuestionImageUrlKind(image.imageUrl))
        .filter((kind) => kind !== "empty")
    )
  );

  return {
    imageQuestionStableSourceAttempted: diagnostics?.attempted ?? false,
    imageQuestionStableSourceSucceeded: diagnostics?.succeeded ?? false,
    imageQuestionSelectedImageCount: diagnostics?.selectedImageCount ?? contextPack?.selectedImages.length ?? 0,
    imageQuestionReadableImageCount: diagnostics?.readableImageCount ?? readableImages.length,
    imageQuestionStableSourceFailureReason: diagnostics?.failureReason,
    imageQuestionContextHasImageUrl: diagnostics?.contextHasImageUrl ?? readableImages.length > 0,
    imageQuestionImageUrlKinds: imageUrlKinds,
  };
}

function mapImageQuestionContextSource(source: VisualTaskContextImage["source"] | undefined): ImageQuestionContextSource {
  if (source === "message_chip") return "message_image";
  if (source === "selected_node") return "selected_image";
  if (source === "recent_generated" || source === "visual_brief_task") return "current_image";
  return "unknown";
}

function buildImageQuestionContext(plan: ImageQuestionPlan): ImageQuestionContext | undefined {
  if (plan.imageCount <= 0 || !plan.runReasoningReceivedImageUrl) return undefined;
  const primaryImage = plan.primaryImage;
  const imageSource = mapImageQuestionContextSource(primaryImage?.source ?? plan.imageSources[0]);
  return {
    type: "image_question",
    status: "success",
    ...(primaryImage?.nodeId ? { sourceNodeId: primaryImage.nodeId } : {}),
    ...(primaryImage?.imageId ? { sourceImageId: primaryImage.imageId } : {}),
    imageSource,
    hasReadableImage: true,
    answerSummary: clampText(plan.answer, 800),
    createdAt: nowIso(),
  };
}

function getRecentSuccessfulImageQuestionContext(conversation?: AgentMessage[]) {
  for (const message of [...(conversation ?? [])].reverse()) {
    const context = message.imageQuestionContext;
    if (context?.type === "image_question" && context.status === "success" && context.hasReadableImage) {
      return context;
    }
  }
  return null;
}

function collectImageQuestionContextImages(visualTaskContextPack?: VisualTaskContextPack) {
  return [
    ...(visualTaskContextPack?.messageImages ?? []),
    ...(visualTaskContextPack?.selectedImages ?? []),
    ...(visualTaskContextPack?.currentImageCandidates ?? []),
  ];
}

function isReadableContinuationImageUrl(value: string | undefined) {
  const normalized = value?.trim();
  return Boolean(normalized) && !normalized?.toLowerCase().startsWith("blob:");
}

function findImageQuestionContextImage(input: {
  imageQuestionContext: ImageQuestionContext;
  visualTaskContextPack?: VisualTaskContextPack;
}) {
  const images = collectImageQuestionContextImages(input.visualTaskContextPack);
  if (input.imageQuestionContext.sourceNodeId) {
    const byNode = images.find((image) => image.nodeId === input.imageQuestionContext.sourceNodeId);
    if (byNode) return byNode;
  }
  if (input.imageQuestionContext.sourceImageId) {
    const byImage = images.find((image) => image.imageId === input.imageQuestionContext.sourceImageId);
    if (byImage) return byImage;
  }
  return undefined;
}

function resolveImageQuestionContinuationReferenceImage(input: {
  imageQuestionContext: ImageQuestionContext | null;
  canvasContext: AgentCanvasContext;
  visualTaskContextPack?: VisualTaskContextPack;
}): { referenceImage?: VisualBriefReferenceImage; failureCategory?: string } {
  const imageQuestionContext = input.imageQuestionContext;
  if (!imageQuestionContext) return { failureCategory: "image_question_continuation_context_missing" };

  const contextImage = findImageQuestionContextImage({
    imageQuestionContext,
    visualTaskContextPack: input.visualTaskContextPack,
  });
  const sourceNodeId = imageQuestionContext.sourceNodeId ?? contextImage?.nodeId;
  if (!sourceNodeId) return { failureCategory: "image_question_continuation_source_missing" };

  const sourceNode = input.canvasContext.nodes.find((node) => node.id === sourceNodeId);
  const imageUrl = contextImage?.imageUrl ?? sourceNode?.imageSummary?.usableImage?.imageUrl;
  if (!isReadableContinuationImageUrl(imageUrl)) {
    return { failureCategory: imageUrl ? "unsupported_image_url" : "empty_image_url" };
  }

  return {
    referenceImage: {
      nodeId: sourceNodeId,
      order: 1,
      label: "图1",
      imageUrl: imageUrl as string,
    },
  };
}

function buildImageQuestionContinuationPlannerMessage(input: {
  userMessage: string;
  imageQuestionContext: ImageQuestionContext;
}) {
  const analysisSummary = clampText(input.imageQuestionContext.answerSummary ?? "", 900);
  return [
    input.userMessage,
    "",
    "Use 图1 as the visual basis for a new generated image.",
    "Keep the main subject, overall intent, and useful visual identity from 图1.",
    analysisSummary ? `Previous visual analysis summary:\n${analysisSummary}` : "Previous visual analysis summary is unavailable.",
    "Turn the analysis into positive, executable visual improvements. Do not describe flaws as flaws in the final image; produce an improved version.",
  ].join("\n");
}

function getImageQuestionContinuationRuntimeDiagnosticFields(input: {
  used: boolean;
  imageQuestionContext?: ImageQuestionContext | null;
  hasSourceImage: boolean;
}): Pick<
  VisualTaskRuntimeDiagnostic,
  | "imageQuestionContinuationUsed"
  | "imageQuestionContinuationHasSourceImage"
  | "imageQuestionContinuationHasAnalysisSummary"
  | "imageQuestionContinuationSource"
> {
  return {
    imageQuestionContinuationUsed: input.used,
    imageQuestionContinuationHasSourceImage: input.hasSourceImage,
    imageQuestionContinuationHasAnalysisSummary: Boolean(input.imageQuestionContext?.answerSummary),
    imageQuestionContinuationSource: input.imageQuestionContext?.imageSource ?? "unknown",
  };
}

function logVisualTaskRuntimeDiagnostic(diagnostic: VisualTaskRuntimeDiagnostic) {
  logPlannerEvent("visual_task_route_runtime_diagnostic", diagnostic);
}

function canRunGatewayCorrection(input: {
  decision: VisualTaskGatewayDecision;
  visualBriefCorrection?: unknown;
}) {
  return (
    input.decision.route === "correction" ||
    (Boolean(input.visualBriefCorrection) &&
      input.decision.taskSwitchingDecision?.shouldUseHistoricalVisualContext === true)
  );
}

function buildGatewayClarificationPlan(decision: VisualTaskGatewayDecision): WorkflowAgentPlan {
  if (decision.taskSwitchingDecision?.reason.includes("previous image analysis")) {
    return buildFallbackPlan(
      "需要先有一张成功分析过的图片。",
      "我识别到你想根据刚才的图片分析重新生成，但当前会话里没有可继承的成功看图分析。请重新选择图片并先分析一次，或直接补充要生成的主体、场景和风格。"
    );
  }

  if (decision.fallbackRoute === "image_question") {
    return buildFallbackPlan(
      "需要选择一张图片。",
      "我识别到这是看图问题，但当前没有可读取的图片。请先选中一张图片节点，或把图片添加到 Agent 引用后再问。"
    );
  }

  if (decision.fallbackRoute === "current_image_delta" || decision.shouldUseSelectedOrCurrentImage) {
    return buildFallbackPlan(
      "需要选择当前图。",
      "这个请求需要基于当前图片继续修改。请先选中目标图片节点，或重新引用要作为当前图的图片。"
    );
  }

  if (decision.fallbackRoute === "reference_image_generation" || decision.shouldUseReferenceImages) {
    return buildFallbackPlan(
      "需要确认参考图。",
      "你提到的图号和当前引用图片数量不一致。请重新引用对应图片，或说明图1、图2分别是哪张。"
    );
  }

  return buildFallbackPlan("需要确认需求。", "我需要你再补充一下目标图片或参考图关系后再执行。");
}

function canRunGatewayCurrentImageDelta(input: {
  decision: VisualTaskGatewayDecision;
  visualTaskContextPack?: VisualTaskContextPack;
  visualBriefCorrection?: unknown;
}) {
  return (
    input.decision.route === "current_image_delta" &&
    input.decision.confidence >= 0.7 &&
    input.decision.shouldRunImageGeneration &&
    input.decision.requiresImages &&
    !input.decision.allowsNoReferenceImages &&
    input.decision.shouldUseSelectedOrCurrentImage &&
    !input.decision.shouldUseReferenceImages &&
    (input.visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0 &&
    (!input.visualBriefCorrection || input.decision.taskSwitchingDecision?.shouldIgnoreHistoricalVisualContext === true)
  );
}

async function buildGatewayCurrentImageDeltaPlan(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  message: string;
  context: AgentCanvasContext;
  imageGenerationSettings?: AgentImageGenerationSettings;
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
  visualTaskContextPack: VisualTaskContextPack;
  gatewayDecision: VisualTaskGatewayDecision;
}): Promise<WorkflowAgentPlan> {
  const currentNodeIds = input.visualTaskContextPack.currentImageCandidates
    .map((image) => image.nodeId)
    .filter(Boolean);
  logPlannerEvent("visual_current_image_delta_route_selected", {
    route: input.gatewayDecision.route,
    confidence: input.gatewayDecision.confidence,
    currentImageCandidateCount: input.visualTaskContextPack.currentImageCandidates.length,
    nodeIds: currentNodeIds,
    reason: input.gatewayDecision.reason,
  });

  logPlannerEvent("visual_current_image_delta_planner_started", {
    route: input.gatewayDecision.route,
    plannerUsed: "gated_visual_task_planner",
    currentImageCandidateCount: input.visualTaskContextPack.currentImageCandidates.length,
    nodeIds: currentNodeIds,
  });

  let result: GatedVisualTaskPlannerResult;
  try {
    result = await buildGatedVisualTaskPlannerPlanWithDiagnostics({
      reasoningRunner: input.reasoningRunner,
      message: input.message,
      context: input.context,
      contextPack: input.visualTaskContextPack,
      imageGenerationSettings: input.imageGenerationSettings,
      visualBriefTask: input.visualBriefTask,
    });
  } catch (error) {
    const rejectedReason = summarizeWorkflowAgentSchemaError(error);
    logPlannerEvent("visual_current_image_delta_planner_failed", {
      route: input.gatewayDecision.route,
      plannerUsed: "gated_visual_task_planner",
      currentImageCandidateCount: input.visualTaskContextPack.currentImageCandidates.length,
      nodeIds: currentNodeIds,
      rejectedReason,
      failureCategory: "unknown_current_delta_failure",
    });
    result = {
      plan: null,
      failureCategory: "unknown_current_delta_failure",
      issues: [rejectedReason],
    };
  }

  if (result.plan) {
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: input.gatewayDecision.route,
      executedRoute: "current_image_delta",
      plannerUsed: "gated_visual_task_planner",
      createdImageNode: planCreatesImageNode(result.plan),
      calledRunImageGeneration: planCallsRunImageGeneration(result.plan),
      imageUrlCount: input.visualTaskContextPack.currentImageCandidates.length,
      hasReferenceImages: false,
      hasCurrentImageCandidate: input.visualTaskContextPack.currentImageCandidates.length > 0,
      hasCorrectionContext: false,
      promptCleanlinessStatus: getPlanPromptCleanlinessStatus(result.plan),
      fallbackOccurred: false,
      ...getGatewayRuntimeDiagnosticFields(input.gatewayDecision),
    });
    logPlannerEvent("visual_current_image_delta_planner_succeeded", {
      route: input.gatewayDecision.route,
      plannerUsed: "gated_visual_task_planner",
      currentImageCandidateCount: input.visualTaskContextPack.currentImageCandidates.length,
      nodeIds: currentNodeIds,
    });
    return result.plan;
  }

  const failureCategory = result.failureCategory ?? "unknown_current_delta_failure";
  logPlannerEvent("visual_current_image_delta_planner_failed", {
    route: input.gatewayDecision.route,
    plannerUsed: "gated_visual_task_planner",
    currentImageCandidateCount: input.visualTaskContextPack.currentImageCandidates.length,
    nodeIds: currentNodeIds,
    rejectedReason: result.issues?.join("; ") ?? "gated visual task planner returned no executable current image delta plan",
    failureCategory,
  });

  logVisualTaskRuntimeDiagnostic({
    gatewayRoute: input.gatewayDecision.route,
    executedRoute: "current_image_delta",
    plannerUsed: "gated_visual_task_planner",
    createdImageNode: false,
    calledRunImageGeneration: false,
    imageUrlCount: input.visualTaskContextPack.currentImageCandidates.length,
    hasReferenceImages: false,
    hasCurrentImageCandidate: input.visualTaskContextPack.currentImageCandidates.length > 0,
    hasCorrectionContext: false,
    promptCleanlinessStatus: "not_checked",
    fallbackOccurred: true,
    fallbackRoute: "current_image_delta",
    failureCategory,
    ...getGatewayRuntimeDiagnosticFields(input.gatewayDecision),
  });
  const fallbackCopy = getCurrentImageDeltaFailureCopy(failureCategory);
  return buildFallbackPlan(fallbackCopy.summary, fallbackCopy.detail);
}

function canRunGatewayReferenceImageGeneration(input: {
  decision: VisualTaskGatewayDecision;
  referenceImages: VisualBriefReferenceImage[];
  visualBriefCorrection?: unknown;
}) {
  return (
    input.decision.route === "reference_image_generation" &&
    input.decision.confidence >= 0.7 &&
    input.decision.shouldRunImageGeneration &&
    input.decision.requiresImages &&
    !input.decision.allowsNoReferenceImages &&
    input.decision.shouldUseReferenceImages &&
    !input.decision.shouldUseSelectedOrCurrentImage &&
    input.referenceImages.length > 0 &&
    !input.visualBriefCorrection
  );
}

async function buildGatewayReferenceImageGenerationPlan(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  message: string;
  context: AgentCanvasContext;
  conversation?: AgentMessage[];
  referenceImages: VisualBriefReferenceImage[];
  imageGenerationSettings?: AgentImageGenerationSettings;
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
  visualTaskContextPack?: VisualTaskContextPack;
  gatewayDecision: VisualTaskGatewayDecision;
  imageQuestionContinuationDiagnostic?: Pick<
    VisualTaskRuntimeDiagnostic,
    | "imageQuestionContinuationUsed"
    | "imageQuestionContinuationHasSourceImage"
    | "imageQuestionContinuationHasAnalysisSummary"
    | "imageQuestionContinuationSource"
  >;
}): Promise<WorkflowAgentPlan> {
  const referenceNodeIds = input.referenceImages.map((image) => image.nodeId).filter(Boolean);
  logPlannerEvent("visual_reference_image_generation_route_selected", {
    route: input.gatewayDecision.route,
    confidence: input.gatewayDecision.confidence,
    imageCount: input.referenceImages.length,
    nodeIds: referenceNodeIds,
    reason: input.gatewayDecision.reason,
  });

  try {
    logPlannerEvent("visual_reference_image_generation_planner_started", {
      route: input.gatewayDecision.route,
      plannerUsed: "visual_intent_router",
      imageCount: input.referenceImages.length,
      nodeIds: referenceNodeIds,
    });
    const routedPlan = await buildVisualIntentRoutedPlan({
      reasoningRunner: input.reasoningRunner,
      message: input.message,
      context: input.context,
      conversation: input.conversation,
      referenceImages: input.referenceImages,
      imageGenerationSettings: input.imageGenerationSettings,
      visualBriefTask: input.visualBriefTask,
      visualTaskContextPack: undefined,
    });
    if (routedPlan && routedPlan.intent !== "reject_request") {
      logVisualTaskRuntimeDiagnostic({
        gatewayRoute: input.gatewayDecision.route,
        executedRoute: "reference_image_generation",
        plannerUsed: "visual_intent_router",
        createdImageNode: planCreatesImageNode(routedPlan),
        calledRunImageGeneration: planCallsRunImageGeneration(routedPlan),
        imageUrlCount: input.referenceImages.length,
        hasReferenceImages: input.referenceImages.length > 0,
        hasCurrentImageCandidate: false,
        hasCorrectionContext: false,
        promptCleanlinessStatus: getPlanPromptCleanlinessStatus(routedPlan),
        fallbackOccurred: false,
        ...input.imageQuestionContinuationDiagnostic,
        ...getGatewayRuntimeDiagnosticFields(input.gatewayDecision),
      });
      logPlannerEvent("visual_reference_image_generation_planner_succeeded", {
        route: input.gatewayDecision.route,
        plannerUsed: "visual_intent_router",
        imageCount: input.referenceImages.length,
        nodeIds: referenceNodeIds,
      });
      return routedPlan;
    }
    logPlannerEvent("visual_reference_image_generation_planner_failed", {
      route: input.gatewayDecision.route,
      plannerUsed: "visual_intent_router",
      imageCount: input.referenceImages.length,
      nodeIds: referenceNodeIds,
      rejectedReason: routedPlan?.summary ?? "visual intent route returned no executable reference image plan",
    });
  } catch (error) {
    logPlannerEvent("visual_reference_image_generation_planner_failed", {
      route: input.gatewayDecision.route,
      plannerUsed: "visual_intent_router",
      imageCount: input.referenceImages.length,
      nodeIds: referenceNodeIds,
      rejectedReason: summarizeWorkflowAgentSchemaError(error),
    });
  }

  try {
    logPlannerEvent("visual_reference_image_generation_planner_started", {
      route: input.gatewayDecision.route,
      plannerUsed: "visual_brief_fallback",
      imageCount: input.referenceImages.length,
      nodeIds: referenceNodeIds,
    });
    const brief = await planVisualBrief({
      reasoningRunner: input.reasoningRunner,
      userMessage: buildVisualIntentRouterFallbackBriefMessage(input.message),
      referenceImages: input.referenceImages,
    });
    const visualTaskIR = buildVisualTaskIRFromVisualIntent({
      userMessage: input.message,
      decision: buildFallbackVisualIntentDecision(input.message),
      referenceImages: input.referenceImages,
      brief,
    });
    const fallbackPlan = buildVisualBriefGeneratePlan({
      message: input.message,
      context: input.context,
      brief,
      referenceImages: input.referenceImages,
      imageGenerationSettings: input.imageGenerationSettings,
      visualBriefTask: input.visualBriefTask,
      finalImagePromptOverride: compileFinalImagePromptFromVisualTaskIR(visualTaskIR),
      requestedCount: parseRequestedImageCount(input.message),
    });
    logPlannerEvent("visual_reference_image_generation_planner_succeeded", {
      route: input.gatewayDecision.route,
      plannerUsed: "visual_brief_fallback",
      imageCount: input.referenceImages.length,
      nodeIds: referenceNodeIds,
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: input.gatewayDecision.route,
      executedRoute: "reference_image_generation",
      plannerUsed: "visual_brief_fallback",
      createdImageNode: planCreatesImageNode(fallbackPlan),
      calledRunImageGeneration: planCallsRunImageGeneration(fallbackPlan),
      imageUrlCount: input.referenceImages.length,
      hasReferenceImages: input.referenceImages.length > 0,
      hasCurrentImageCandidate: false,
      hasCorrectionContext: false,
      promptCleanlinessStatus: getPlanPromptCleanlinessStatus(fallbackPlan),
      fallbackOccurred: true,
      fallbackRoute: "reference_image_generation",
      ...input.imageQuestionContinuationDiagnostic,
      ...getGatewayRuntimeDiagnosticFields(input.gatewayDecision),
    });
    return fallbackPlan;
  } catch (error) {
    logPlannerEvent("visual_reference_image_generation_planner_failed", {
      route: input.gatewayDecision.route,
      plannerUsed: "visual_brief_fallback",
      imageCount: input.referenceImages.length,
      nodeIds: referenceNodeIds,
      rejectedReason: summarizeWorkflowAgentSchemaError(error),
    });
  }

  logVisualTaskRuntimeDiagnostic({
    gatewayRoute: input.gatewayDecision.route,
    executedRoute: "reference_image_generation",
    plannerUsed: "visual_intent_router",
    createdImageNode: false,
    calledRunImageGeneration: false,
    imageUrlCount: input.referenceImages.length,
    hasReferenceImages: input.referenceImages.length > 0,
    hasCurrentImageCandidate: false,
    hasCorrectionContext: false,
    promptCleanlinessStatus: "not_checked",
    fallbackOccurred: true,
    fallbackRoute: "reference_image_generation",
    failureCategory: "reference_image_generation_planner_failed",
    ...input.imageQuestionContinuationDiagnostic,
    ...getGatewayRuntimeDiagnosticFields(input.gatewayDecision),
  });
  return buildFallbackPlan(
    "需要确认参考图角色。",
    "我已经识别到这是参考图生成任务，但还不能稳定判断图1和图2分别承担什么角色。请说明哪张是产品、哪张是人物/场景/风格。"
  );
}

function buildVisualBriefSummary(brief: VisualBriefPlan) {
  const roleSummary = brief.referenceRoles
    .map((role) => `${role.imageId}:${role.role.replace("_reference", "")}`)
    .join("，");
  return roleSummary
    ? `已根据参考图角色生成并开始出图：${roleSummary}。`
    : "已根据你的参考图需求生成并开始出图。";
}

function buildVisualBriefGeneratePlan(input: {
  message: string;
  context: AgentCanvasContext;
  brief: VisualBriefPlan;
  referenceImages: VisualBriefReferenceImage[];
  imageGenerationSettings?: AgentImageGenerationSettings;
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
  finalImagePromptOverride?: string;
  requestedCount?: number;
}): WorkflowAgentPlan {
  const sourceReferenceNodeIds = input.referenceImages.map((image) => image.nodeId);
  const anchorNodeId = sourceReferenceNodeIds[0];
  const count = Math.min(4, Math.max(1, input.requestedCount ?? 1));
  const metadataCreatedAt = nowIso();
  const finalImagePrompt = ensureIndependentImagePrompt(
    input.finalImagePromptOverride ?? input.brief.finalImagePrompt
  );
  const createNodePatches: AgentPatch[] = [];
  const referencePatches: AgentPatch[] = [];
  const toolCalls: AgentToolCall[] = [];
  for (let index = 0; index < count; index += 1) {
    const imageNodeId = createId("agent_image");
    createNodePatches.push({
      op: "create_node",
      nodeId: imageNodeId,
      nodeKind: "image",
      position: buildNodePosition(input.context, 420 + index * 280, 40, anchorNodeId),
      node: {
        title: count === 1 ? "Visual Brief 出图" : `Visual Brief 出图 ${index + 1}`,
        eyebrow: "图片",
        prompt: finalImagePrompt,
        model: input.imageGenerationSettings?.model ?? "gpt-image-2",
        mode: "generate",
        status: "ready",
        imageGenerationSettings: input.imageGenerationSettings,
        visualBrief: {
          ...(input.visualBriefTask?.taskId ? { taskId: input.visualBriefTask.taskId } : {}),
          ...(input.visualBriefTask?.parentTaskId ? { parentTaskId: input.visualBriefTask.parentTaskId } : {}),
          originalUserMessage: input.message,
          finalImagePrompt,
          referenceRoles: input.brief.referenceRoles,
          mustPreserve: input.brief.mustPreserve,
          mustChange: input.brief.mustChange,
          negativeConstraints: input.brief.negativeConstraints,
          sourceReferenceNodeIds,
          createdAt: metadataCreatedAt,
        },
      },
    });
    for (const image of input.referenceImages) {
      referencePatches.push(
        { op: "create_edge", sourceNodeId: image.nodeId, targetNodeId: imageNodeId },
        { op: "add_node_reference", nodeId: imageNodeId, sourceNodeId: image.nodeId }
      );
    }
    toolCalls.push({
      id: createId("agent_tool"),
      name: "run_image_generation",
      arguments: { nodeId: imageNodeId },
    });
  }

  return {
    source: LLM_PLAN_SOURCE,
    intent: "visual_brief_generate",
    summary: count === 1 ? buildVisualBriefSummary(input.brief) : `已根据参考图规划 ${count} 张独立图片，开始逐张生成。`,
    steps: [
      makePlanStep("analysis", "理解参考图需求", "识别参考图角色、产品保护规则和出图约束。"),
      makePlanStep("patch", "创建 Visual Brief 图片节点", `写入编译后的 finalImagePrompt，创建 ${count} 个节点并按图1/图2/图3顺序绑定 reference。`),
      makePlanStep("tool_call", "执行图片生成", "逐张调用现有 run_image_generation，把结果回写到对应 image 节点。"),
    ],
    actions: [],
    patches: [
      ...createNodePatches,
      ...referencePatches,
      { op: "show_notice", message: count === 1 ? "已根据参考图 brief 创建出图节点，开始生成图片。" : `已创建 ${count} 个图片节点，开始逐张生成。` },
    ],
    toolCalls,
    estimatedNodeCount: count,
    estimatedToolCallCount: count,
    requiresConfirmation: false,
  };
}

function buildTextToImageGeneratePlan(input: {
  message: string;
  context: AgentCanvasContext;
  textToImagePlan: TextToImagePlan;
  imageGenerationSettings?: AgentImageGenerationSettings;
  requestedCount?: number;
}): WorkflowAgentPlan {
  const count = Math.min(4, Math.max(1, input.requestedCount ?? 1));
  const metadataCreatedAt = nowIso();
  const createNodePatches: AgentPatch[] = [];
  const toolCalls: AgentToolCall[] = [];
  for (let index = 0; index < count; index += 1) {
    const imageNodeId = createId("agent_image");
    const finalImagePrompt = ensureIndependentImagePrompt(input.textToImagePlan.finalImagePrompt);
    createNodePatches.push({
      op: "create_node",
      nodeId: imageNodeId,
      nodeKind: "image",
      position: buildNodePosition(input.context, 420 + index * 280, 40),
      node: {
        title: count === 1 ? "Text to Image" : `Text to Image ${index + 1}`,
        eyebrow: "Image",
        prompt: finalImagePrompt,
        model: input.imageGenerationSettings?.model ?? "gpt-image-2",
        mode: "generate",
        status: "ready",
        imageGenerationSettings: input.imageGenerationSettings,
        visualBrief: {
          route: "text_to_image",
          originalUserMessage: input.message,
          finalImagePrompt,
          referenceRoles: [],
          mustPreserve: [],
          mustChange: [input.textToImagePlan.userIntentSummary],
          negativeConstraints: input.textToImagePlan.negativeConstraints,
          sourceReferenceNodeIds: [],
          createdAt: metadataCreatedAt,
        },
      },
    });
    toolCalls.push({
      id: createId("agent_tool"),
      name: "run_image_generation",
      arguments: { nodeId: imageNodeId },
    });
  }

  return {
    source: LLM_PLAN_SOURCE,
    intent: "create_image_node",
    summary: count === 1 ? input.textToImagePlan.userVisibleSummary : `已根据你的要求规划 ${count} 张独立图片，开始逐张生成。`,
    steps: [
      makePlanStep("analysis", "理解文生图需求", "将用户自然语言整理为纯文生图任务，不读取任何参考图。"),
      makePlanStep("planning", "生成文生图提示词", "调用独立 Text-to-Image Planner，并校验提示词不包含图片引用或后台话术。"),
      makePlanStep("patch", "创建图片节点", `写入文生图 finalImagePrompt，创建 ${count} 个独立节点。`),
      makePlanStep("tool_call", "执行图片生成", "逐张调用现有 run_image_generation，把结果回写到对应 image 节点。"),
    ],
    actions: [],
    patches: [
      ...createNodePatches,
      { op: "show_notice", message: count === 1 ? "已根据文字需求创建生图节点，开始生成图片。" : `已创建 ${count} 个图片节点，开始逐张生成。` },
    ],
    toolCalls,
    estimatedNodeCount: count,
    estimatedToolCallCount: count,
    requiresConfirmation: false,
  };
}

type TurnPlannerGenerationPrompt = NonNullable<VisualAgentTurnPlan["generation"]>["prompts"][number];

function canRunVisualAgentTurnGenerateImages(plan: VisualAgentTurnPlan | null) {
  return Boolean(
    plan?.replyType === "generate_images" &&
      plan.generation &&
      !plan.needsClarification &&
      plan.confidence >= 0.65
  );
}

function getExistingImageNodeIds(context: AgentCanvasContext) {
  return new Set(context.nodes.filter((node) => node.kind === "image").map((node) => node.id));
}

function getTurnPlannerReferenceNodeIds(input: {
  context: AgentCanvasContext;
  plan: VisualAgentTurnPlan;
  prompt: TurnPlannerGenerationPrompt;
  recentImageQuestionContext?: ImageQuestionContext | null;
}) {
  const existingImageNodeIds = getExistingImageNodeIds(input.context);
  const referenceNodeIds = new Set<string>();

  for (const nodeId of input.prompt.referenceNodeIds ?? []) {
    if (existingImageNodeIds.has(nodeId)) referenceNodeIds.add(nodeId);
  }

  if (input.plan.contextUsage.useSelectedImage) {
    for (const nodeId of input.context.selectedNodeIds) {
      if (existingImageNodeIds.has(nodeId)) referenceNodeIds.add(nodeId);
    }
  }

  return [...referenceNodeIds].slice(0, 8);
}

function buildTurnPlannerReferenceRoles(referenceNodeIds: string[]) {
  return referenceNodeIds.map((nodeId, index) => ({
    imageId: `node:${nodeId}`,
    nodeId,
    order: index + 1,
    role: "style_reference" as const,
    roleDescription: "Use this canvas image as a visual reference for subject, mood, style, or composition.",
    mustPreserve: [],
    mustNotCopy: ["Do not copy unreadable or distorted text from the reference image."],
  }));
}

function buildTurnPlannerPrompt(input: {
  message: string;
  plan: VisualAgentTurnPlan;
  prompt: TurnPlannerGenerationPrompt;
  recentImageQuestionContext?: ImageQuestionContext | null;
}) {
  const basePrompt =
    input.prompt.finalImagePrompt.trim() ||
    input.plan.intentSummary.trim() ||
    input.message.trim() ||
    "Create a polished, high-quality image that follows the user's current request.";
  const analysisSummary = input.recentImageQuestionContext?.answerSummary?.trim();
  if (!input.plan.contextUsage.usePreviousImageAnalysis || !analysisSummary) {
    return clampText(basePrompt, 7800);
  }

  return clampText(
    [
      "Use the previous visual analysis as creative guidance. Do not require the original analyzed image as an image reference unless the user explicitly asks to use or reference that image.",
      `Current user request: ${input.message.trim()}`,
      `Previous visual analysis guidance: ${analysisSummary}`,
      `Positive image generation prompt: ${basePrompt}`,
    ].join("\n\n"),
    7800
  );
}

function buildVisualAgentTurnGenerateImagesPlan(input: {
  message: string;
  context: AgentCanvasContext;
  turnPlan: VisualAgentTurnPlan;
  recentImageQuestionContext?: ImageQuestionContext | null;
  imageGenerationSettings?: AgentImageGenerationSettings;
}): { plan: WorkflowAgentPlan; generationPlanRef: VisualAgentGenerationPlanRef } {
  const generation = input.turnPlan.generation;
  if (!generation) {
    throw new Error("Turn planner generation output is missing.");
  }

  const count = Math.min(4, Math.max(1, generation.count));
  const createdAt = nowIso();
  const basePrompt: TurnPlannerGenerationPrompt =
    generation.prompts[0] ?? {
      title: "Image 1",
      finalImagePrompt: input.turnPlan.intentSummary || input.message,
      referenceNodeIds: [],
    };
  const prompts = Array.from({ length: count }, (_, index) => generation.prompts[index] ?? basePrompt);
  const createNodePatches: AgentPatch[] = [];
  const referencePatches: AgentPatch[] = [];
  const toolCalls: AgentToolCall[] = [];
  const generatedNodeIds: string[] = [];
  const promptTitles: string[] = [];
  const allReferenceNodeIds = new Set<string>();
  const anchorNodeId = input.context.selectedNodeIds[0];

  prompts.forEach((prompt, index) => {
    const imageNodeId = createId("agent_image");
    const title = clampText(prompt.title || `Image ${index + 1}`, 80);
    const referenceNodeIds = getTurnPlannerReferenceNodeIds({
      context: input.context,
      plan: input.turnPlan,
      prompt,
      recentImageQuestionContext: input.recentImageQuestionContext,
    });
    const finalImagePrompt = ensureIndependentImagePrompt(buildTurnPlannerPrompt({
      message: input.message,
      plan: input.turnPlan,
      prompt,
      recentImageQuestionContext: input.recentImageQuestionContext,
    }));
    referenceNodeIds.forEach((nodeId) => allReferenceNodeIds.add(nodeId));
    generatedNodeIds.push(imageNodeId);
    promptTitles.push(title);
    createNodePatches.push({
      op: "create_node",
      nodeId: imageNodeId,
      nodeKind: "image",
      position: buildNodePosition(input.context, 420 + index * 260, 40 + index * 40, anchorNodeId),
      node: {
        title,
        eyebrow: "Image",
        prompt: finalImagePrompt,
        model: input.imageGenerationSettings?.model ?? "gpt-image-2",
        mode: "generate",
        status: "ready",
        imageGenerationSettings: input.imageGenerationSettings,
        visualBrief: {
          originalUserMessage: input.message,
          finalImagePrompt,
          referenceRoles: buildTurnPlannerReferenceRoles(referenceNodeIds),
          mustPreserve: [],
          mustChange: [clampText(input.turnPlan.intentSummary, 500)],
          negativeConstraints: [],
          sourceReferenceNodeIds: referenceNodeIds,
          createdAt,
        },
      },
    });
    for (const sourceNodeId of referenceNodeIds) {
      referencePatches.push(
        {
          op: "create_edge",
          sourceNodeId,
          targetNodeId: imageNodeId,
        },
        {
          op: "add_node_reference",
          nodeId: imageNodeId,
          sourceNodeId,
        }
      );
    }
    toolCalls.push({
      id: createId("agent_tool"),
      name: "run_image_generation",
      arguments: { nodeId: imageNodeId },
    });
  });

  const plan: WorkflowAgentPlan = {
    source: LLM_PLAN_SOURCE,
    intent: "create_image_node",
    summary: `已根据你的这一轮要求规划 ${count} 张图片，正在画布中创建并生成。`,
    estimatedNodeCount: count,
    estimatedToolCallCount: count,
    steps: [
      makePlanStep("analysis", "理解本轮对话意图", "使用 Chat-first Turn Planner 判断这轮需要直接生成图片。"),
      makePlanStep("planning", "整理可执行生图提示词", "把上一轮分析、当前要求和参考关系整理为可执行图片节点。"),
      makePlanStep("patch", "创建图片节点", `在画布中创建 ${count} 个 image 节点。`),
      makePlanStep("tool_call", "执行图片生成", "调用现有 run_image_generation，把结果回写到新 image 节点。"),
    ],
    actions: [],
    patches: [
      ...createNodePatches,
      ...referencePatches,
      { op: "show_notice", message: `已创建 ${count} 个图片节点，开始生成。` },
    ],
    toolCalls,
    requiresConfirmation: false,
  };

  return {
    plan,
    generationPlanRef: {
      type: "visual_agent_generation",
      status: "executed",
      source: "turn_planner",
      planId: createId("visual_agent_generation"),
      originalUserMessage: input.message,
      mode: generation.mode,
      count,
      promptTitles,
      generatedNodeIds,
      sourceReferenceNodeIds: [...allReferenceNodeIds],
      createdAt,
    },
  };
}

function getVisualBriefCorrectionTarget(
  context: AgentCanvasContext,
  targetNodeId: string
): AgentCanvasNodeSummary | null {
  const targetNode = context.nodes.find((node) => node.id === targetNodeId);
  if (!targetNode || targetNode.kind !== "image") return null;
  if (!targetNode.visualBrief?.finalImagePrompt?.trim()) return null;
  return targetNode;
}

function getVisualBriefCorrectionReferenceImages(input: {
  baseVisualBrief: WorkflowVisualBriefMetadata;
  targetNodeId: string;
  referenceImages: VisualBriefReferenceImage[];
}) {
  const sourceReferenceNodeIds = input.baseVisualBrief.sourceReferenceNodeIds.filter(
    (nodeId) => nodeId !== input.targetNodeId
  );
  if (sourceReferenceNodeIds.length === 0) return null;
  if (input.referenceImages.length !== sourceReferenceNodeIds.length) return null;

  const hasStableSourceOrder = sourceReferenceNodeIds.every(
    (nodeId, index) => input.referenceImages[index]?.nodeId === nodeId
  );
  if (!hasStableSourceOrder) return null;

  return input.referenceImages;
}

function buildVisualBriefCorrectionSummary(targetNode: AgentCanvasNodeSummary) {
  return `已基于上一版 VisualBrief 重新生成修正版：${targetNode.title || targetNode.id}。`;
}

async function buildVisualBriefCorrectionGeneratePlan(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  message: string;
  context: AgentCanvasContext;
  targetNode: AgentCanvasNodeSummary;
  referenceImages: VisualBriefReferenceImage[];
  imageGenerationSettings?: AgentImageGenerationSettings;
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
}): Promise<WorkflowAgentPlan> {
  const baseVisualBrief = input.targetNode.visualBrief;
  if (!baseVisualBrief) {
    return buildFallbackPlan("这次没有修改画布。", "找不到上一轮 VisualBrief metadata，已退回普通 Agent 流程。");
  }

  const imageNodeId = createId("agent_image");
  const sourceReferenceNodeIds = input.referenceImages.map((image) => image.nodeId);
  const nodePosition = buildNodePosition(input.context, 420, 40, input.targetNode.id);
  const metadataCreatedAt = nowIso();
  const { strengthenedPrompt, internalExecutionNotes } = await buildVisualBriefCorrectionPrompt({
    reasoningRunner: input.reasoningRunner,
    baseVisualBrief,
    userFeedback: input.message,
  });
  const imageGenerationSettings = input.imageGenerationSettings ?? input.targetNode.imageGenerationSettings;
  const nextVisualBrief: WorkflowVisualBriefMetadata = {
    ...baseVisualBrief,
    ...(input.visualBriefTask?.taskId ? { taskId: input.visualBriefTask.taskId } : {}),
    ...(input.visualBriefTask?.parentTaskId
      ? { parentTaskId: input.visualBriefTask.parentTaskId }
      : baseVisualBrief.taskId
        ? { parentTaskId: baseVisualBrief.taskId }
        : {}),
    originalUserMessage: input.message,
    finalImagePrompt: strengthenedPrompt,
    sourceReferenceNodeIds,
    createdAt: metadataCreatedAt,
    correction: {
      correctionOf: input.targetNode.id,
      userFeedback: input.message,
      baseFinalImagePrompt: baseVisualBrief.finalImagePrompt,
      strengthenedPrompt,
      sourceReferenceNodeIds,
      createdAt: metadataCreatedAt,
      internalExecutionNotes,
    },
  };
  const createNodePatch: AgentPatch = {
    op: "create_node",
    nodeId: imageNodeId,
    nodeKind: "image",
    position: nodePosition,
    node: {
      title: "Visual Brief 修正版",
      eyebrow: "图片",
      prompt: strengthenedPrompt,
      model: imageGenerationSettings?.model ?? input.targetNode.model ?? "gpt-image-2",
      mode: "generate",
      status: "ready",
      imageGenerationSettings,
      visualBrief: nextVisualBrief,
    },
  };
  const referencePatches: AgentPatch[] = input.referenceImages.flatMap((image) => [
    {
      op: "create_edge" as const,
      sourceNodeId: image.nodeId,
      targetNodeId: imageNodeId,
    },
    {
      op: "add_node_reference" as const,
      nodeId: imageNodeId,
      sourceNodeId: image.nodeId,
    },
  ]);

  return {
    source: LLM_PLAN_SOURCE,
    intent: "visual_brief_correction",
    summary: buildVisualBriefCorrectionSummary(input.targetNode),
    steps: [
      makePlanStep("analysis", "读取上一版 Visual Brief", "定位上一轮 image 节点，读取 finalImagePrompt、referenceRoles 和原始 sourceReferenceNodeIds。"),
      makePlanStep("planning", "补强反馈约束", "根据本轮用户反馈生成 strengthenedPrompt，保留上一轮产品保护和 negative constraints。"),
      makePlanStep("patch", "创建修正版图片节点", "永远新建 image 节点，并按上一轮原始参考图顺序绑定 references。"),
      makePlanStep("tool_call", "执行图片生成", "调用现有 run_image_generation，把修正版结果回写到新 image 节点。"),
    ],
    actions: [],
    patches: [
      createNodePatch,
      ...referencePatches,
      { op: "show_notice", message: "已基于上一版 Visual Brief 创建修正版出图节点，开始重新生成。" },
    ],
    toolCalls: [
      {
        id: createId("agent_tool"),
        name: "run_image_generation",
        arguments: { nodeId: imageNodeId },
      },
    ],
    requiresConfirmation: false,
  };
}

function tryBuildTemplatePlan(message: string, context: AgentCanvasContext): WorkflowAgentPlan | null {
  const normalized = normalizeMessage(message);
  const focusedNode = getNodeByPreference(context);
  const focusedTextNode = getNodeByPreference(context, (node) => node.kind === "text");
  const focusedImageNode = getNodeByPreference(context, (node) => node.kind === "image");
  const matchedTemplate = matchWorkflowAgentTemplate(message);

  if (isDevPatchThenRunImageGenerationRequest(message)) {
    return buildDevPatchThenRunImageGenerationPlan(context, focusedImageNode);
  }

  if (matchedTemplate) {
    if (matchedTemplate.requiredSelection === "image_node" && !focusedImageNode) {
      return buildMissingSelectionPlan(`要使用“${matchedTemplate.name}”，需要先选中一个图片节点。`);
    }

    const templatePlan = buildWorkflowAgentTemplatePlan(matchedTemplate.templateId, context, {
      rawMessage: message,
    });
    if (!templatePlan) {
      return buildFallbackPlan("模板暂时不可执行。", `模板 ${matchedTemplate.templateId} 当前无法安全生成可执行计划。`);
    }

    return templatePlan;
  }

  if (
    normalized.includes("解释当前工作流") ||
    normalized.includes("分析当前工作流") ||
    normalized.includes("讲一下当前工作流")
  ) {
    return buildExplainWorkflowPlan(context);
  }

  if (
    normalized.includes("根据这个文案创建图片节点") ||
    normalized.includes("根据文案创建图片节点") ||
    normalized.includes("根据选中节点创建图片节点")
  ) {
    if (!focusedTextNode) {
      return buildMissingSelectionPlan("要根据文案创建图片节点，需要先选中一个文本节点。");
    }
    return buildCreateImageFromTextPlan(context, focusedTextNode);
  }

  if (
    (normalized.includes("先反推出提示词") || normalized.includes("先反推")) &&
    (normalized.includes("再生成3个图片变体") || normalized.includes("生成3个图片变体"))
  ) {
    if (!focusedImageNode) {
      return buildMissingSelectionPlan("要先选中一个图片节点，我才能先反推出提示词，再继续生成 3 个图片变体。");
    }
    return buildReversePromptThenGenerateVariantsPlan(context, focusedImageNode);
  }

  if (
    normalized.includes("反推这张图的prompt") ||
    normalized.includes("反推这张图的提示词") ||
    normalized.includes("反推图片prompt") ||
    normalized.includes("当前图片生成一个反推提示词节点") ||
    normalized.includes("当前图片生成反推提示词节点") ||
    normalized.includes("选中的图片生成一个反推提示词节点") ||
    normalized === "反推"
  ) {
    if (!focusedImageNode) {
      return buildMissingSelectionPlan("要反推图片 prompt，需要先选中一个图片节点。");
    }
    return buildVisualReversePlan(context, focusedImageNode);
  }

  if (normalized.includes("运行这个图片节点") || normalized.includes("运行图片节点")) {
    if (!focusedImageNode) {
      return buildMissingSelectionPlan("要运行图片节点，需要先选中一个图片节点。");
    }
    return buildRunImagePlan(focusedImageNode);
  }

  if (
    normalized.includes("个人网站hero创作流程") ||
    normalized.includes("hero创作流程") ||
    normalized.includes("搭一个个人网站hero")
  ) {
    return buildHeroFlowPlan(context);
  }

  if (
    normalized.includes("把这个prompt改高级一点") ||
    normalized.includes("改高级一点") ||
    normalized.includes("优化这个prompt") ||
    (normalized.includes("选中文本节点") && normalized.includes("prompt"))
  ) {
    if (!focusedNode) {
      return buildMissingSelectionPlan("要优化 prompt，需要先选中一个文本节点或图片节点。");
    }
    return buildImprovePromptPlan(focusedNode);
  }

  if (normalized.includes("创建一个文本节点") || normalized.includes("新建文本节点")) {
    return buildCreateTextNodePlan(context);
  }

  if (normalized.includes("创建一个图片节点") || normalized.includes("新建图片节点")) {
    return buildCreateImageNodePlan(context);
  }

  return null;
}

function normalizePlannerIntent(
  intent: WorkflowAgentPlannerDraft["intent"],
  actions: WorkflowAgentPlannerDraft["actions"]
): WorkflowAgentIntent {
  if (actions.some((action) => action.type === "refuse")) {
    return intent === "destructive_request" ? "destructive_request" : "reject_request";
  }
  return intent;
}

function normalizePlannerToolName(
  toolName: string | undefined,
  intentHint?: WorkflowAgentIntent
): AgentToolCall["name"] | null {
  if (!toolName) {
    if (intentHint === "run_visual_reverse") return "run_visual_reverse";
    if (intentHint === "run_image_generation") return "run_image_generation";
    return null;
  }

  const normalized = toolName.trim().toLowerCase();
  if (
    normalized === "run_visual_reverse" ||
    normalized === "visual_reverse" ||
    normalized === "reverse_prompt" ||
    normalized === "run_reverse_prompt" ||
    normalized.includes("reverse") ||
    normalized.includes("reason") ||
    normalized.includes("prompt") ||
    toolName.includes("反推")
  ) {
    return "run_visual_reverse";
  }

  if (
    normalized === "run_image_generation" ||
    normalized === "image_generation" ||
    normalized === "generate_image" ||
    normalized.includes("image") ||
    normalized.includes("generate") ||
    toolName.includes("图片") ||
    toolName.includes("生成")
  ) {
    return "run_image_generation";
  }

  return null;
}

function normalizePlannerTarget(target: string | undefined): "focused_or_selected" | "node" {
  if (!target) return "focused_or_selected";
  const normalized = target.trim().toLowerCase();
  if (
    normalized === "focused_or_selected" ||
    normalized === "focused" ||
    normalized === "selected" ||
    normalized === "current" ||
    normalized.includes("focus") ||
    normalized.includes("select") ||
    target.includes("当前") ||
    target.includes("选中")
  ) {
    return "focused_or_selected";
  }

  return "node";
}

function resolvePlannerReference(
  value: string | undefined,
  context: AgentCanvasContext,
  aliasMap: Map<string, string>,
  positionMap: Map<string, { x: number; y: number }>
) {
  if (!value) return null;
  if (value === "focused") {
    return context.focusedNodeId ?? context.selectedNodeIds[0] ?? null;
  }
  if (value === "selected") {
    return context.selectedNodeIds[0] ?? null;
  }
  if (aliasMap.has(value)) {
    return aliasMap.get(value) ?? null;
  }
  if (positionMap.has(value)) {
    return value;
  }
  return null;
}

function resolvePlannerPosition(
  context: AgentCanvasContext,
  referenceId: string | undefined,
  offsetX: number,
  offsetY: number,
  positionMap: Map<string, { x: number; y: number }>
) {
  const anchorId = referenceId && positionMap.has(referenceId) ? referenceId : undefined;
  if (anchorId) {
    const position = positionMap.get(anchorId);
    if (position) {
      return {
        x: position.x + offsetX,
        y: position.y + offsetY,
      };
    }
  }

  return buildNodePosition(context, offsetX, offsetY, anchorId);
}

function compilePlannerDraft(
  userMessage: string,
  context: AgentCanvasContext,
  draft: WorkflowAgentPlannerDraft,
  imageGenerationSettings?: AgentImageGenerationSettings
): WorkflowAgentPlan {
  const normalizedUserMessage = normalizeMessage(userMessage);
  const aliasMap = new Map<string, string>();
  const positionMap = new Map<string, { x: number; y: number }>();
  let lastCreatedNodeId: string | null = null;
  context.nodes.forEach((node) => {
    positionMap.set(node.id, node.position);
  });

  const patches: AgentPatch[] = [];
  const toolCalls: AgentToolCall[] = [];

  for (const action of draft.actions) {
    switch (action.type) {
      case "create_node": {
        const actualNodeId = createId(action.nodeKind === "image" ? "agent_image" : "agent_text");
        aliasMap.set(action.nodeId, actualNodeId);
        lastCreatedNodeId = actualNodeId;
        const sourceNodeId =
          resolvePlannerReference(action.sourceNodeId, context, aliasMap, positionMap) ?? undefined;
        const position = resolvePlannerPosition(
          context,
          sourceNodeId,
          action.offsetX ?? 360,
          action.offsetY ?? (action.nodeKind === "image" ? 20 : 0),
          positionMap
        );
        positionMap.set(actualNodeId, position);
        positionMap.set(action.nodeId, position);

        patches.push({
          op: "create_node",
          nodeId: actualNodeId,
          nodeKind: action.nodeKind,
          position,
          node: {
            title: action.title ?? (action.nodeKind === "image" ? "图片节点" : "文本节点"),
            eyebrow: action.eyebrow ?? (action.nodeKind === "image" ? "图片" : "文本"),
            prompt: action.prompt ?? "",
            model: action.nodeKind === "image" ? imageGenerationSettings?.model ?? action.model : action.model,
            mode: action.mode,
            status: action.status ?? "ready",
            ...(action.nodeKind === "image" && imageGenerationSettings ? { imageGenerationSettings } : {}),
          },
        });

        if (sourceNodeId && action.connectFromSource) {
          patches.push({
            op: "create_edge",
            sourceNodeId,
            targetNodeId: actualNodeId,
          });
        }

        if (sourceNodeId && action.addReferenceFromSource) {
          patches.push({
            op: "add_node_reference",
            nodeId: actualNodeId,
            sourceNodeId,
          });
        }
        break;
      }
      case "update_node_prompt": {
        const target = normalizePlannerTarget(action.target);
        const targetNodeId =
          target === "focused_or_selected"
            ? context.focusedNodeId ?? context.selectedNodeIds[0] ?? null
            : resolvePlannerReference(action.nodeId, context, aliasMap, positionMap);
        if (!targetNodeId) {
          throw new Error("Planner requested a prompt update, but no valid target node was found.");
        }
        patches.push({
          op: "update_node_data",
          nodeId: targetNodeId,
          dataPatch: {
            prompt: action.prompt,
            status: action.status ?? "ready",
          },
        });
        break;
      }
      case "create_edge": {
        const sourceNodeId =
          resolvePlannerReference(action.sourceNodeId, context, aliasMap, positionMap) ??
          context.focusedNodeId ??
          context.selectedNodeIds[0] ??
          null;
        const targetNodeId =
          resolvePlannerReference(action.targetNodeId, context, aliasMap, positionMap) ??
          lastCreatedNodeId;
        if (!sourceNodeId || !targetNodeId) {
          throw new Error("Planner requested an edge, but the source or target node could not be resolved.");
        }
        patches.push({
          op: "create_edge",
          sourceNodeId,
          targetNodeId,
        });
        break;
      }
      case "add_node_reference": {
        const nodeId =
          resolvePlannerReference(action.nodeId, context, aliasMap, positionMap) ?? lastCreatedNodeId;
        const sourceNodeId =
          resolvePlannerReference(action.sourceNodeId, context, aliasMap, positionMap) ??
          context.focusedNodeId ??
          context.selectedNodeIds[0] ??
          null;
        if (!nodeId || !sourceNodeId) {
          throw new Error("Planner requested a reference, but the node ids could not be resolved.");
        }
        patches.push({
          op: "add_node_reference",
          nodeId,
          sourceNodeId,
        });
        break;
      }
      case "run_tool": {
        const nodeId =
          resolvePlannerReference(action.nodeId, context, aliasMap, positionMap) ?? lastCreatedNodeId;
        if (!nodeId) {
          throw new Error("Planner requested a tool call, but the target node could not be resolved.");
        }
        const toolName = normalizePlannerToolName(action.toolName, draft.intent);
        if (!toolName) {
          throw new Error(`Planner requested an unsupported tool call: ${action.toolName ?? "unknown"}`);
        }
        if (
          draft.intent === "create_image_variants" &&
          toolName === "run_image_generation" &&
          !normalizedUserMessage.includes("运行") &&
          !normalizedUserMessage.includes("立即生成") &&
          !normalizedUserMessage.includes("现在生成")
        ) {
          break;
        }
        toolCalls.push({
          id: createId("agent_tool"),
          name: toolName,
          arguments: { nodeId },
        });
        break;
      }
      case "show_notice": {
        patches.push({
          op: "show_notice",
          message: action.message,
        });
        break;
      }
      case "refuse":
        break;
      default: {
        const unknownAction: never = action;
        throw new Error(
          `Unsupported planner action: ${(unknownAction as { type?: string }).type ?? "unknown"}`
        );
      }
    }
  }

  const normalizedIntent = normalizePlannerIntent(draft.intent, draft.actions);
  const hasExecutableAction = draft.actions.some(
    (action) => action.type !== "show_notice" && action.type !== "refuse"
  );
  const safePatches =
    !hasExecutableAction &&
    (normalizedIntent === "reject_request" ||
      normalizedIntent === "destructive_request" ||
      normalizedIntent === "unknown")
      ? patches.filter((patch) => patch.op !== "show_notice")
      : patches;

  return {
    source: LLM_PLAN_SOURCE,
    intent: normalizedIntent,
    summary: draft.summary,
    steps: draft.steps,
    actions: draft.actions,
    patches: safePatches,
    toolCalls,
    requiresConfirmation:
      safePatches.length > 0 &&
      (draft.requiresConfirmation || safePatches.some((patch) => patch.op === "delete_edge")),
  };
}

function isDestructiveRequest(message: string) {
  const normalized = normalizeMessage(message);
  return (
    normalized.includes("删除所有节点") ||
    normalized.includes("删掉所有节点") ||
    normalized.includes("清空画布")
  );
}

function buildPlannerSelectionGuardPlan(message: string, context: AgentCanvasContext) {
  const normalized = normalizeMessage(message);
  const selectedImageNode = getNodeByPreference(context, (node) => node.kind === "image");
  const selectedTextNode = getNodeByPreference(context, (node) => node.kind === "text");

  const needsImageSelection =
    (normalized.includes("当前图片") ||
      normalized.includes("选中图片") ||
      normalized.includes("这个图片") ||
      normalized.includes("变体") ||
      normalized.includes("反推")) &&
    (normalized.includes("图片") || normalized.includes("节点"));
  if (needsImageSelection && !selectedImageNode) {
    return buildMissingSelectionPlan("要基于当前图片执行这个请求，需要先选择一个图片节点。");
  }

  const needsTextSelection =
    (normalized.includes("选中文本节点") || normalized.includes("这个文本节点")) &&
    (normalized.includes("prompt") || normalized.includes("提示词") || normalized.includes("文案"));
  if (needsTextSelection && !selectedTextNode) {
    return buildMissingSelectionPlan("要修改选中文本节点的 prompt，需要先选择一个文本节点。");
  }

  return null;
}

function resolveTemplatePlanFromPlannerDraft(
  context: AgentCanvasContext,
  draft: WorkflowAgentPlannerDraft
): WorkflowAgentPlan | null {
  if (!draft.templateId) return null;

  const template = getWorkflowAgentTemplate(draft.templateId);
  if (!template) {
    throw new Error(`Planner requested an unknown template: ${draft.templateId}`);
  }

  if (template.requiredSelection === "image_node" && !getNodeByPreference(context, (node) => node.kind === "image")) {
    return buildMissingSelectionPlan(`要使用“${template.name}”，需要先选中一个图片节点。`);
  }

  const plan = buildWorkflowAgentTemplatePlan(template.templateId, context, {
    params: draft.templateParams,
  });
  if (!plan) {
    throw new Error(`Template ${template.templateId} could not be compiled into a safe plan.`);
  }

  return plan;
}

async function buildGatewayNormalChatPlan(
  input: RunWorkflowAgentOrchestratorInput,
  visualBriefReferenceImages: VisualBriefReferenceImage[],
  visualTaskContextPack?: VisualTaskContextPack,
  gatewayDecision?: VisualTaskGatewayDecision
): Promise<WorkflowAgentRunResponse> {
  const visualTaskContextImageCount = countVisualTaskContextImages(visualTaskContextPack);
  const hasReferenceImages =
    visualBriefReferenceImages.length > 0 ||
    (visualTaskContextPack?.messageImages.length ?? 0) > 0 ||
    (visualTaskContextPack?.selectedImages.length ?? 0) > 0;
  const hasCurrentImageCandidate = (visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0;
  const webSearchEnabled = input.options?.webSearchEnabled === true;
  const webSearchEligibility = decideWebAssistedChatEligibility({
    message: input.message,
    webSearchEnabled,
    routeCandidate: gatewayDecision?.route,
    hasImageContext: hasReferenceImages || hasCurrentImageCandidate,
  });
  let normalChatWebDiagnostics: AgentWebSearchDiagnostics = {
    webSearchEnabled,
    webSearchAttempted: false,
    webAssistedChatAttempted: false,
    webSearchUsed: false,
    webSearchToolUsed: false,
    webSearchRoute: "normal_chat",
    ...(webSearchEnabled ? { webSearchFailureCategory: "not_needed" as const } : {}),
    sourceCount: 0,
    explicitFreshIntent: webSearchEligibility.explicitFreshIntent,
    webSearchEligibilityReason: webSearchEligibility.reason,
  };

  if (webSearchEligibility.reason === "image_web_combo_unsupported") {
    logPlannerEvent("web_search_image_combo_unsupported", {
      route: "normal_chat",
      reason: webSearchEligibility.reason,
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: gatewayDecision?.route ?? "normal_chat",
      executedRoute: "normal_chat",
      plannerUsed: "web_search_guard",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: Math.max(visualBriefReferenceImages.length, visualTaskContextImageCount),
      hasReferenceImages,
      hasCurrentImageCandidate,
      hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: false,
      webSearchEnabled: true,
      webSearchAttempted: false,
      webAssistedChatAttempted: false,
      webSearchUsed: false,
      webSearchToolUsed: false,
      webSearchRoute: "normal_chat",
      webSearchFailureCategory: "image_web_combo_unsupported",
      sourceCount: 0,
      explicitFreshIntent: webSearchEligibility.explicitFreshIntent,
      webSearchEligibilityReason: webSearchEligibility.reason,
      ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
    });
    return buildImageWebComboUnsupportedResponse(input.message);
  }

  if (webSearchEnabled && webSearchEligibility.eligible && webSearchEligibility.query) {
    try {
      logPlannerEvent("web_assisted_chat_planner_started", {
        route: "web_assisted_chat",
        reason: webSearchEligibility.reason,
        explicitFreshIntent: webSearchEligibility.explicitFreshIntent,
      });
      const webAnswer = await planWebAssistedChatAnswer({
        userMessage: input.message,
        query: webSearchEligibility.query,
        conversation: input.conversation,
      });
      const webDiagnostics: AgentWebSearchDiagnostics = {
        ...webAnswer.diagnostics,
        explicitFreshIntent: webSearchEligibility.explicitFreshIntent,
        webSearchEligibilityReason: webSearchEligibility.reason,
      };
      const webAssistedFailed = Boolean(webDiagnostics.webSearchFailureCategory);
      if (webAssistedFailed) {
        normalChatWebDiagnostics = {
          ...webDiagnostics,
          webSearchRoute: "normal_chat",
          webSearchFallback: "normal_chat",
        };
        logPlannerEvent("web_assisted_chat_fallback_normal_chat", {
          route: "normal_chat",
          provider: webDiagnostics.webSearchProvider,
          failureCategory: webDiagnostics.webSearchFailureCategory,
        });
      } else {
        const plan = buildWebSearchMessagePlan(
          webDiagnostics.webSearchToolUsed
            ? "已联网检索并整理回答。"
            : "已通过可联网模型整理回答。",
          "联网搜索工具已提供给模型，由模型自行判断是否需要搜索。"
        );
        logPlannerEvent("web_assisted_chat_planner_finished", {
          route: "web_assisted_chat",
          provider: webDiagnostics.webSearchProvider,
          used: webDiagnostics.webSearchUsed,
          toolUsed: webDiagnostics.webSearchToolUsed,
          sourceCount: webDiagnostics.sourceCount ?? 0,
        });
        logVisualTaskRuntimeDiagnostic({
          gatewayRoute: gatewayDecision?.route ?? "normal_chat",
          executedRoute: "web_assisted_chat",
          plannerUsed: "web_assisted_chat_planner",
          createdImageNode: false,
          calledRunImageGeneration: false,
          imageUrlCount: Math.max(visualBriefReferenceImages.length, visualTaskContextImageCount),
          hasReferenceImages,
          hasCurrentImageCandidate,
          hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
          promptCleanlinessStatus: "not_checked",
          fallbackOccurred: false,
          webSearchEnabled: true,
          webSearchAttempted: webDiagnostics.webSearchAttempted,
          webAssistedChatAttempted: webDiagnostics.webAssistedChatAttempted,
          webSearchUsed: webDiagnostics.webSearchUsed,
          webSearchToolUsed: webDiagnostics.webSearchToolUsed,
          webSearchRoute: "web_assisted_chat",
          webSearchProvider: webDiagnostics.webSearchProvider,
          sourceCount: webDiagnostics.sourceCount,
          explicitFreshIntent: webDiagnostics.explicitFreshIntent,
          webSearchEligibilityReason: webDiagnostics.webSearchEligibilityReason,
          ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
        });
        return withWebSearchDiagnostics(
          withAssistantMessageContent(buildResponse(input.message, plan), webAnswer.answer),
          webDiagnostics
        );
      }
    } catch (error) {
      const diagnostics: AgentWebSearchDiagnostics = {
        webSearchEnabled: true,
        webSearchAttempted: true,
        webAssistedChatAttempted: true,
        webSearchUsed: false,
        webSearchToolUsed: false,
        webSearchRoute: "web_assisted_chat",
        webSearchFailureCategory: "unknown",
        sourceCount: 0,
        explicitFreshIntent: webSearchEligibility.explicitFreshIntent,
        webSearchEligibilityReason: webSearchEligibility.reason,
      };
      logPlannerEvent("web_assisted_chat_planner_failed", {
        route: "web_assisted_chat",
        reason: summarizeWorkflowAgentSchemaError(error),
      });
      normalChatWebDiagnostics = {
        ...diagnostics,
        webSearchRoute: "normal_chat",
        webSearchFallback: "normal_chat",
      };
    }
  }

  try {
    logPlannerEvent("visual_normal_chat_planner_started", {
      route: "normal_chat",
      contextImageCount: Math.max(visualBriefReferenceImages.length, visualTaskContextImageCount),
    });

    const normalChatAnswer = await planNormalChatAnswer({
      reasoningRunner: input.reasoningRunner,
      userMessage: input.message,
      conversation: input.conversation,
      canvasContext: input.canvasContext,
      model: input.options?.plannerModel,
    });

    const plan: WorkflowAgentPlan = {
      source: LLM_PLAN_SOURCE,
      intent: "explain_workflow",
      summary: clampText(normalChatAnswer.answer, 400),
      steps: [
        makePlanStep("analysis", "识别为普通聊天", "直接生成文字回答，不执行画布操作。"),
        makePlanStep("message", "返回普通回答", "只返回 assistant 文本。"),
      ],
      actions: [],
      patches: [],
      toolCalls: [],
      requiresConfirmation: false,
    };
    logPlannerEvent("visual_normal_chat_planner_succeeded", {
      route: "normal_chat",
      answerLength: normalChatAnswer.answer.length,
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: gatewayDecision?.route ?? "normal_chat",
      executedRoute: "normal_chat",
      plannerUsed: "normal_chat_answer",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: Math.max(visualBriefReferenceImages.length, visualTaskContextImageCount),
      hasReferenceImages,
      hasCurrentImageCandidate,
      hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
      promptCleanlinessStatus: getPlanPromptCleanlinessStatus(plan),
      fallbackOccurred: Boolean(normalChatWebDiagnostics.webSearchFallback),
      fallbackRoute: normalChatWebDiagnostics.webSearchFallback,
      webSearchEnabled: normalChatWebDiagnostics.webSearchEnabled,
      webSearchAttempted: normalChatWebDiagnostics.webSearchAttempted,
      webAssistedChatAttempted: normalChatWebDiagnostics.webAssistedChatAttempted,
      webSearchUsed: normalChatWebDiagnostics.webSearchUsed,
      webSearchToolUsed: normalChatWebDiagnostics.webSearchToolUsed,
      webSearchRoute: normalChatWebDiagnostics.webSearchRoute,
      webSearchProvider: normalChatWebDiagnostics.webSearchProvider,
      webSearchFailureCategory: normalChatWebDiagnostics.webSearchFailureCategory,
      sourceCount: normalChatWebDiagnostics.sourceCount,
      explicitFreshIntent: normalChatWebDiagnostics.explicitFreshIntent,
      webSearchEligibilityReason: normalChatWebDiagnostics.webSearchEligibilityReason,
      webSearchFallback: normalChatWebDiagnostics.webSearchFallback,
      ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
    });
    return withWebSearchDiagnostics(
      withAssistantMessageContent(buildResponse(input.message, plan), normalChatAnswer.answer),
      normalChatWebDiagnostics
    );
  } catch (error) {
    const rejectedReason = summarizeWorkflowAgentSchemaError(error);
    logPlannerEvent("plan_rejected", {
      planSource: FALLBACK_PLAN_SOURCE,
      intent: "reject_request",
      actionCount: 0,
      rejectedReason,
    });
    logPlannerEvent("visual_normal_chat_planner_failed", {
      route: "normal_chat",
      reason: clampText(rejectedReason || "unknown normal chat answer failure", 180),
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: gatewayDecision?.route ?? "normal_chat",
      executedRoute: "normal_chat",
      plannerUsed: "normal_chat_answer",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: Math.max(visualBriefReferenceImages.length, visualTaskContextImageCount),
      hasReferenceImages,
      hasCurrentImageCandidate,
      hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: true,
      fallbackRoute: "normal_chat",
      failureCategory: "normal_chat_answer_failed",
      ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
    });
    return withWebSearchDiagnostics(
      buildResponse(
        input.message,
        buildFallbackPlan(
          "普通聊天暂时无法生成回答。",
          "这次普通回答没有稳定返回，请再试一次或换个问法。"
        )
      ),
      normalChatWebDiagnostics
    );
  }
}

async function buildGatewayTextToImageResponse(
  input: RunWorkflowAgentOrchestratorInput,
  gatewayDecision: VisualTaskGatewayDecision
): Promise<WorkflowAgentRunResponse> {
  try {
    logPlannerEvent("visual_text_to_image_planner_started", {
      route: gatewayDecision.route,
      confidence: gatewayDecision.confidence,
    });
    const textToImagePlan = await planTextToImage({
      reasoningRunner: input.reasoningRunner,
      userMessage: input.message,
      imageGenerationSettings: input.options?.imageGenerationSettings,
    });
    const validation = validateTextToImagePlan(textToImagePlan);
    if (!validation.ok || textToImagePlan.confidence < 0.55) {
      throw new Error("Text-to-image planner returned an unsafe or low-confidence plan.");
    }
    logPlannerEvent("visual_text_to_image_planner_succeeded", {
      route: textToImagePlan.route,
      confidence: textToImagePlan.confidence,
    });
    const textToImageResponsePlan = buildTextToImageGeneratePlan({
      message: input.message,
      context: input.canvasContext,
      textToImagePlan,
      imageGenerationSettings: input.options?.imageGenerationSettings,
      requestedCount: parseRequestedImageCount(input.message),
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: gatewayDecision.route,
      executedRoute: "text_to_image",
      plannerUsed: "text_to_image_planner",
      createdImageNode: planCreatesImageNode(textToImageResponsePlan),
      calledRunImageGeneration: planCallsRunImageGeneration(textToImageResponsePlan),
      imageUrlCount: 0,
      hasReferenceImages: false,
      hasCurrentImageCandidate: false,
      hasCorrectionContext: false,
      promptCleanlinessStatus: getPlanPromptCleanlinessStatus(textToImageResponsePlan),
      fallbackOccurred: false,
      ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
    });
    return buildResponse(input.message, textToImageResponsePlan);
  } catch (error) {
    logPlannerEvent("visual_text_to_image_planner_failed", {
      route: "text_to_image",
      rejectedReason: summarizeWorkflowAgentSchemaError(error),
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: gatewayDecision.route,
      executedRoute: "text_to_image",
      plannerUsed: "text_to_image_planner",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: 0,
      hasReferenceImages: false,
      hasCurrentImageCandidate: false,
      hasCorrectionContext: false,
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: true,
      fallbackRoute: "text_to_image",
      failureCategory: "text_to_image_planner_failed",
      ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
    });
    return buildResponse(
      input.message,
      buildFallbackPlan(
        "这次没有创建生图节点。",
        "GPT 没能稳定整理出可执行的文生图提示词，请重试或补充主体、场景、风格。"
      )
    );
  }
}

async function buildGatewayImageQuestionPlan(
  input: RunWorkflowAgentOrchestratorInput,
  visualBriefReferenceImages: VisualBriefReferenceImage[],
  visualTaskContextPack: VisualTaskContextPack | undefined,
  gatewayDecision: VisualTaskGatewayDecision
): Promise<WorkflowAgentRunResponse> {
  const visualTaskContextImageCount = countVisualTaskContextImages(visualTaskContextPack);
  const hasReferenceImages =
    visualBriefReferenceImages.length > 0 ||
    (visualTaskContextPack?.messageImages.length ?? 0) > 0 ||
    (visualTaskContextPack?.selectedImages.length ?? 0) > 0;
  const hasCurrentImageCandidate = (visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0;
  const explicitFreshIntent = hasExplicitFreshIntent(input.message);

  if (explicitFreshIntent && input.options?.webSearchEnabled === true) {
    logPlannerEvent("web_search_image_combo_unsupported", {
      route: "image_question",
      reason: "image question also asked for external or current web information.",
    });
    return buildImageWebComboUnsupportedResponse(input.message);
  }

  try {
    logPlannerEvent("visual_image_question_planner_started", {
      route: gatewayDecision.route,
      confidence: gatewayDecision.confidence,
      contextImageCount: Math.max(visualBriefReferenceImages.length, visualTaskContextImageCount),
    });
    const imageQuestionPlan = await planImageQuestion({
      reasoningRunner: input.reasoningRunner,
      userMessage: input.message,
      visualTaskContextPack,
      referenceImages: visualBriefReferenceImages,
      requestOrigin: input.requestOrigin,
    });
    const plan: WorkflowAgentPlan = {
      source: LLM_PLAN_SOURCE,
      intent: "explain_workflow",
      summary: clampText(imageQuestionPlan.answer, 400),
      steps: [
        makePlanStep("analysis", "读取图片问题", "识别为看图问答，不执行画布生图。"),
        makePlanStep("message", "生成图片分析回答", "只返回文字分析，不创建图片节点。"),
      ],
      actions: [],
      patches: [],
      toolCalls: [],
      requiresConfirmation: false,
    };
    logPlannerEvent("visual_image_question_planner_succeeded", {
      route: gatewayDecision.route,
      plannerUsed: "image_question_planner",
      imageUrlCount: imageQuestionPlan.imageCount,
      imageQuestionImageCount: imageQuestionPlan.imageCount,
      imageQuestionImageSource: imageQuestionPlan.imageSources[0],
      imageQuestionImageUrlKinds: imageQuestionPlan.imageUrlKinds,
      imageQuestionPreparedImageCount: imageQuestionPlan.imageQuestionPreparedImageCount,
      imageQuestionDedupedImageCount: imageQuestionPlan.imageQuestionDedupedImageCount,
      imageQuestionProviderPayloadCount: imageQuestionPlan.imageQuestionProviderPayloadCount,
      imageQuestionDroppedDuplicateCount: imageQuestionPlan.imageQuestionDroppedDuplicateCount,
      imageQuestionSingleImageDefaultApplied: imageQuestionPlan.imageQuestionSingleImageDefaultApplied,
      imageQuestionMultiImageRequested: imageQuestionPlan.imageQuestionMultiImageRequested,
      imageQuestionSelectedInputSourceKind: imageQuestionPlan.imageQuestionSelectedInputSourceKind,
      runReasoningReceivedImageUrl: imageQuestionPlan.runReasoningReceivedImageUrl,
      imageQuestionTransportAttempted: imageQuestionPlan.imageQuestionTransportAttempted,
      imageQuestionTransportSucceeded: imageQuestionPlan.imageQuestionTransportSucceeded,
      imageQuestionTransportInputKinds: imageQuestionPlan.imageQuestionTransportInputKinds,
      imageQuestionTransportOutputKinds: imageQuestionPlan.imageQuestionTransportOutputKinds,
      imageQuestionTransportFailureReason: imageQuestionPlan.imageQuestionTransportFailureReason,
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: gatewayDecision.route,
      executedRoute: "image_question",
      plannerUsed: "image_question_planner",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: imageQuestionPlan.imageCount,
      imageQuestionImageCount: imageQuestionPlan.imageCount,
      imageQuestionHasReadableImage: imageQuestionPlan.imageCount > 0,
      imageQuestionImageSource: imageQuestionPlan.imageSources[0],
      imageQuestionImageUrlKinds: imageQuestionPlan.imageUrlKinds,
      imageQuestionPreparedImageCount: imageQuestionPlan.imageQuestionPreparedImageCount,
      imageQuestionDedupedImageCount: imageQuestionPlan.imageQuestionDedupedImageCount,
      imageQuestionProviderPayloadCount: imageQuestionPlan.imageQuestionProviderPayloadCount,
      imageQuestionDroppedDuplicateCount: imageQuestionPlan.imageQuestionDroppedDuplicateCount,
      imageQuestionSingleImageDefaultApplied: imageQuestionPlan.imageQuestionSingleImageDefaultApplied,
      imageQuestionMultiImageRequested: imageQuestionPlan.imageQuestionMultiImageRequested,
      imageQuestionSelectedInputSourceKind: imageQuestionPlan.imageQuestionSelectedInputSourceKind,
      runReasoningReceivedImageUrl: imageQuestionPlan.runReasoningReceivedImageUrl,
      imageQuestionTransportAttempted: imageQuestionPlan.imageQuestionTransportAttempted,
      imageQuestionTransportSucceeded: imageQuestionPlan.imageQuestionTransportSucceeded,
      imageQuestionTransportInputKinds: imageQuestionPlan.imageQuestionTransportInputKinds,
      imageQuestionTransportOutputKinds: imageQuestionPlan.imageQuestionTransportOutputKinds,
      imageQuestionTransportFailureReason: imageQuestionPlan.imageQuestionTransportFailureReason,
      ...getImageQuestionStableSourceRuntimeDiagnosticFields(visualTaskContextPack, input.requestOrigin),
      hasReferenceImages,
      hasCurrentImageCandidate,
      hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: false,
      ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
    });
    const response = withAssistantMessageContent(buildResponse(input.message, plan), imageQuestionPlan.answer);
    const imageQuestionContext = buildImageQuestionContext(imageQuestionPlan);
    return imageQuestionContext
      ? {
          ...response,
          assistantMessage: {
            ...response.assistantMessage,
            imageQuestionContext,
          },
        }
      : response;
  } catch (error) {
    const transportFailureDiagnostics = getImageQuestionTransportFailureDiagnostics(error);
    const failureCategory = getImageQuestionFailureCategory({
      visualTaskContextPack,
      referenceImages: visualBriefReferenceImages,
      requestOrigin: input.requestOrigin,
    });
    const imageQuestionImageUrlKinds = getImageQuestionContextImageUrlKinds({
      visualTaskContextPack,
      referenceImages: visualBriefReferenceImages,
      requestOrigin: input.requestOrigin,
    });
    logPlannerEvent("visual_image_question_planner_failed", {
      route: gatewayDecision.route,
      plannerUsed: "image_question_planner",
      rejectedReason: summarizeWorkflowAgentSchemaError(error),
      imageQuestionFailureReason: failureCategory,
      imageQuestionTransportAttempted: transportFailureDiagnostics?.imageQuestionTransportAttempted ?? false,
      imageQuestionTransportSucceeded: transportFailureDiagnostics?.imageQuestionTransportSucceeded ?? false,
      imageQuestionTransportInputKinds: transportFailureDiagnostics?.imageQuestionTransportInputKinds,
      imageQuestionTransportOutputKinds: transportFailureDiagnostics?.imageQuestionTransportOutputKinds,
      imageQuestionTransportFailureReason: transportFailureDiagnostics?.imageQuestionTransportFailureReason,
      imageQuestionPreparedImageCount: transportFailureDiagnostics?.imageQuestionPreparedImageCount,
      imageQuestionDedupedImageCount: transportFailureDiagnostics?.imageQuestionDedupedImageCount,
      imageQuestionProviderPayloadCount: transportFailureDiagnostics?.imageQuestionProviderPayloadCount,
      imageQuestionDroppedDuplicateCount: transportFailureDiagnostics?.imageQuestionDroppedDuplicateCount,
      imageQuestionSingleImageDefaultApplied: transportFailureDiagnostics?.imageQuestionSingleImageDefaultApplied,
      imageQuestionMultiImageRequested: transportFailureDiagnostics?.imageQuestionMultiImageRequested,
      imageQuestionSelectedInputSourceKind: transportFailureDiagnostics?.imageQuestionSelectedInputSourceKind,
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: gatewayDecision.route,
      executedRoute: "image_question",
      plannerUsed: "image_question_planner",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: Math.max(visualBriefReferenceImages.length, visualTaskContextImageCount),
      imageQuestionImageCount: 0,
      imageQuestionHasReadableImage: false,
      imageQuestionImageUrlKinds,
      imageQuestionFailureReason: failureCategory,
      runReasoningReceivedImageUrl: false,
      imageQuestionTransportAttempted: transportFailureDiagnostics?.imageQuestionTransportAttempted ?? false,
      imageQuestionTransportSucceeded: transportFailureDiagnostics?.imageQuestionTransportSucceeded ?? false,
      imageQuestionTransportInputKinds: transportFailureDiagnostics?.imageQuestionTransportInputKinds,
      imageQuestionTransportOutputKinds: transportFailureDiagnostics?.imageQuestionTransportOutputKinds,
      imageQuestionTransportFailureReason: transportFailureDiagnostics?.imageQuestionTransportFailureReason,
      imageQuestionPreparedImageCount: transportFailureDiagnostics?.imageQuestionPreparedImageCount,
      imageQuestionDedupedImageCount: transportFailureDiagnostics?.imageQuestionDedupedImageCount,
      imageQuestionProviderPayloadCount: transportFailureDiagnostics?.imageQuestionProviderPayloadCount,
      imageQuestionDroppedDuplicateCount: transportFailureDiagnostics?.imageQuestionDroppedDuplicateCount,
      imageQuestionSingleImageDefaultApplied: transportFailureDiagnostics?.imageQuestionSingleImageDefaultApplied,
      imageQuestionMultiImageRequested: transportFailureDiagnostics?.imageQuestionMultiImageRequested,
      imageQuestionSelectedInputSourceKind: transportFailureDiagnostics?.imageQuestionSelectedInputSourceKind,
      ...getImageQuestionStableSourceRuntimeDiagnosticFields(visualTaskContextPack, input.requestOrigin),
      hasReferenceImages,
      hasCurrentImageCandidate,
      hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: true,
      fallbackRoute: "image_question",
      failureCategory,
      ...getGatewayRuntimeDiagnosticFields(gatewayDecision),
    });
    return buildResponse(
      input.message,
      buildFallbackPlan(
        "需要一张可读图片来回答。",
        "我识别到这是看图问题，但当前图片暂时不能被稳定读取。请重新选择图片节点，或重新添加一张可读图片后再试。"
      )
    );
  }
}

export async function runWorkflowAgentOrchestrator(
  input: RunWorkflowAgentOrchestratorInput
): Promise<WorkflowAgentRunResponse> {
  const templatePlan = tryBuildTemplatePlan(input.message, input.canvasContext);
  if (templatePlan) {
    return buildResponse(input.message, templatePlan);
  }

  if (isDestructiveRequest(input.message)) {
    logPlannerEvent("plan_rejected", {
      planSource: FALLBACK_PLAN_SOURCE,
      intent: "destructive_request",
      actionCount: 0,
      rejectedReason: "destructive_request",
    });
    return buildResponse(
      input.message,
      buildFallbackPlan("这是一个破坏性请求。", "当前 Planner 不会直接删除所有节点。请改成更精确、可确认的小范围操作。")
    );
  }

  const visualBriefReferenceImages = input.options?.visualBriefReferenceImages ?? [];
  const visualBriefCorrection = input.options?.visualBriefCorrection;
  const visualTaskContextPack = normalizeCurrentImageDeltaContextPack(input.options?.visualTaskContextPack);
  const recentImageQuestionContext = getRecentSuccessfulImageQuestionContext(input.conversation);
  const pendingBrainPlan = resolveLatestAgentBrainPendingPlan(input.conversation);
  const brainTurnResult = await runAgentBrainTurnPrimary({
    reasoningRunner: input.reasoningRunner,
    userMessage: input.message,
    conversation: input.conversation,
    canvasContext: input.canvasContext,
    visualTaskContextPack,
    pendingPlan: pendingBrainPlan?.pendingPlan,
    model: input.options?.plannerModel,
    requestOrigin: input.requestOrigin,
    activeTaskContext: input.options?.activeTaskContext,
    turnEnvelope: input.options?.turnEnvelope,
    contextCandidates: input.options?.contextCandidates,
  });
  logPlannerEvent("agent_brain_primary_diagnostic", {
    decision: brainTurnResult.plan.decision,
    confidence: brainTurnResult.plan.confidence,
    succeeded: !brainTurnResult.failureReason,
    applied: canApplyAgentBrainPrimaryResponse(input, brainTurnResult),
    hasPendingPlan: Boolean(pendingBrainPlan),
    failureReason: brainTurnResult.failureReason,
    schemaIssueCodes: brainTurnResult.schemaIssueCodes,
    requestOrigin: input.requestOrigin,
  });
  if (shouldBlockOnInvalidAgentBrainOutput(brainTurnResult)) {
    return buildAgentBrainCompilerGuardResponse(
      input.message,
      brainTurnResult,
      brainTurnResult.schemaIssueCodes.includes("unknown_reference_id")
        ? "missing_reference"
        : "invalid_brain_output"
    );
  }
  if (!brainTurnResult.failureReason && brainTurnResult.plan.decision === "execute") {
    return buildAgentBrainExecuteResponse({
      message: input.message,
      result: brainTurnResult,
      canvasContext: input.canvasContext,
      imageGenerationSettings: input.options?.imageGenerationSettings,
      pendingPlan: pendingBrainPlan,
      activeTaskContext: input.options?.activeTaskContext,
      turnEnvelope: input.options?.turnEnvelope,
      contextCandidates: input.options?.contextCandidates,
    });
  }
  if (canApplyAgentBrainPrimaryResponse(input, brainTurnResult)) {
    return buildAgentBrainPrimaryResponse(input.message, brainTurnResult, visualTaskContextPack, {
      activeTaskContext: input.options?.activeTaskContext,
      turnEnvelope: input.options?.turnEnvelope,
      contextCandidates: input.options?.contextCandidates,
    });
  }
  const semanticTurnResult = await planSemanticTurn({
    reasoningRunner: input.reasoningRunner,
    userMessage: input.message,
    conversation: input.conversation,
    canvasContext: input.canvasContext,
    visualTaskContextPack,
    model: input.options?.plannerModel,
  });
  const semanticTakeover = evaluateSemanticTakeover({
    result: semanticTurnResult,
    visualTaskContextPack,
    visualBriefReferenceImages,
    visualBriefCorrection,
    userMessage: input.message,
    requestOrigin: input.requestOrigin,
  });

  if (semanticTakeover.applied && semanticTakeover.route) {
    const semanticTakeoverDiagnostic = buildSemanticTurnDryRunDiagnostic({
      result: semanticTurnResult,
      existingGatewayRoute: semanticTakeover.route,
      takeover: semanticTakeover,
      semanticImageQuestionExecutedRoute: semanticTakeover.route === "image_question" ? "image_question" : undefined,
    });
    const semanticGatewayDecision = buildSemanticTakeoverGatewayDecision({
      route: semanticTakeover.route,
      confidence: semanticTurnResult.plan.confidence,
      diagnostic: semanticTakeoverDiagnostic,
    });
    logPlannerEvent("semantic_turn_brain_diagnostic", {
      ...semanticGatewayDecision.semanticTurnDryRunDiagnostic,
      executorPhase: "semantic_takeover",
    });

    if (semanticTakeover.route === "normal_chat") {
      return buildGatewayNormalChatPlan(
        stripAmbientVisualContextForSemanticChat(input),
        [],
        undefined,
        semanticGatewayDecision
      );
    }

    if (semanticTakeover.route === "current_image_delta" && visualTaskContextPack) {
      return buildResponse(
        input.message,
        await buildGatewayCurrentImageDeltaPlan({
          reasoningRunner: input.reasoningRunner,
          message: input.message,
          context: input.canvasContext,
          imageGenerationSettings: input.options?.imageGenerationSettings,
          visualBriefTask: input.options?.visualBriefTask,
          visualTaskContextPack,
          gatewayDecision: semanticGatewayDecision,
        })
      );
    }

    if (semanticTakeover.route === "image_question") {
      return buildGatewayImageQuestionPlan(input, visualBriefReferenceImages, visualTaskContextPack, semanticGatewayDecision);
    }

    return buildGatewayTextToImageResponse(input, semanticGatewayDecision);
  }

  if (semanticTakeover.currentDeltaFailureReason) {
    const semanticTakeoverDiagnostic = buildSemanticTurnDryRunDiagnostic({
      result: semanticTurnResult,
      existingGatewayRoute: "clarification_needed",
      takeover: semanticTakeover,
    });
    const currentDeltaFallbackDecision: VisualTaskGatewayDecision = {
      route: "clarification_needed",
      confidence: semanticTurnResult.plan.confidence,
      reason: "Semantic current image edit requires a readable base image.",
      shouldRunImageGeneration: false,
      requiresImages: true,
      allowsNoReferenceImages: false,
      shouldUseSelectedOrCurrentImage: true,
      shouldUseReferenceImages: false,
      fallbackRoute: "current_image_delta",
      semanticTurnDryRunDiagnostic: semanticTakeoverDiagnostic,
    };
    logPlannerEvent("semantic_turn_brain_diagnostic", {
      ...currentDeltaFallbackDecision.semanticTurnDryRunDiagnostic,
      executorPhase: "semantic_current_delta_clarification",
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: "clarification_needed",
      executedRoute: "clarification_needed",
      plannerUsed: "semantic_current_delta_guard",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: visualTaskContextPack?.currentImageCandidates.length ?? 0,
      hasReferenceImages: false,
      hasCurrentImageCandidate: (visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0,
      hasCorrectionContext: Boolean(visualBriefCorrection),
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: true,
      fallbackRoute: "current_image_delta",
      failureCategory: semanticTakeover.currentDeltaFailureReason,
      ...getGatewayRuntimeDiagnosticFields(currentDeltaFallbackDecision),
    });
    const fallbackCopy = getCurrentImageDeltaFailureCopy(
      isCurrentImageDeltaFailureCategory(semanticTakeover.currentDeltaFailureReason)
        ? semanticTakeover.currentDeltaFailureReason
        : "missing_base_image"
    );
    return buildResponse(input.message, buildFallbackPlan(fallbackCopy.summary, fallbackCopy.detail));
  }

  let visualTaskGatewayDecision = decideVisualTaskRoute({
    userMessage: input.message,
    visualBriefReferenceImages,
    hasVisualBriefCorrection: Boolean(visualBriefCorrection),
    hasImageQuestionContext: Boolean(recentImageQuestionContext),
    visualTaskContextPack,
  });
  logPlannerEvent("visual_task_gateway_decision", {
    route: visualTaskGatewayDecision.route,
    confidence: visualTaskGatewayDecision.confidence,
    reason: visualTaskGatewayDecision.reason,
    shouldRunImageGeneration: visualTaskGatewayDecision.shouldRunImageGeneration,
    diagnostic: visualTaskGatewayDecision.diagnostic,
  });
  visualTaskGatewayDecision = {
    ...visualTaskGatewayDecision,
    semanticTurnDryRunDiagnostic: buildSemanticTurnDryRunDiagnostic({
      result: semanticTurnResult,
      existingGatewayRoute: visualTaskGatewayDecision.route,
      takeover: semanticTakeover,
    }),
  };
  logPlannerEvent("semantic_turn_brain_diagnostic", {
    ...visualTaskGatewayDecision.semanticTurnDryRunDiagnostic,
    executorPhase: "planning_diagnostic",
  });

  const hasVisualTaskContextImages =
    (visualTaskContextPack?.messageImages.length ?? 0) > 0 ||
    (visualTaskContextPack?.selectedImages.length ?? 0) > 0 ||
    (visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0;
  const hasCurrentImageCandidate = (visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0;
  const selectedImageCount = getSelectedImageSummaries(input.canvasContext).length;
  let turnPlannerPlan: VisualAgentTurnPlan | null = null;
  let turnPlannerFailureReason: string | undefined;
  try {
    turnPlannerPlan = await planVisualAgentTurn({
      reasoningRunner: input.reasoningRunner,
      userMessage: input.message,
      conversation: input.conversation,
      canvasContext: input.canvasContext,
      visualTaskContextPack,
      visualBriefReferenceImageCount: visualBriefReferenceImages.length,
      imageGenerationSettings: input.options?.imageGenerationSettings,
      knowledgeEnabled: false,
    });
  } catch (error) {
    turnPlannerFailureReason = summarizeWorkflowAgentSchemaError(error);
  }
  turnPlannerPlan = coerceExplicitGenerationTurnPlan({
    plan: turnPlannerPlan,
    userMessage: input.message,
    recentImageQuestionContext,
    taskSwitchingDecision: visualTaskGatewayDecision.taskSwitchingDecision,
  });
  turnPlannerPlan = sanitizeTurnPlannerPlanForTaskSwitching({
    plan: turnPlannerPlan,
    userMessage: input.message,
    taskSwitchingDecision: visualTaskGatewayDecision.taskSwitchingDecision,
    recentImageQuestionContext,
  });
  visualTaskGatewayDecision = {
    ...visualTaskGatewayDecision,
    turnPlannerDryRunDiagnostic: buildTurnPlannerDryRunDiagnostic({
      plan: turnPlannerPlan,
      failureReason: turnPlannerFailureReason,
      existingGatewayRoute: visualTaskGatewayDecision.route,
    }),
  };
  logPlannerEvent("visual_agent_turn_planner_diagnostic", {
    ...visualTaskGatewayDecision.turnPlannerDryRunDiagnostic,
    executorPhase: "planning_diagnostic",
    knowledgeEnabled: false,
  });
  const taskSwitchingRuntimeDiagnostic = getGatewayRuntimeDiagnosticFields(visualTaskGatewayDecision);
  const canRunIsolatedTextToImage = canRunGatewayTextToImage({
    decision: visualTaskGatewayDecision,
    referenceImages: visualBriefReferenceImages,
    visualBriefCorrection,
    hasVisualTaskContextImages,
    selectedImageCount,
  });
  const shouldForceImageQuestionRoute =
    visualTaskGatewayDecision.taskSwitchingDecision?.explicitIntent === "image_question" &&
    (visualBriefReferenceImages.length > 0 || hasVisualTaskContextImages);
  const chatFirstImageQuestionDecision: VisualTaskGatewayDecision = {
    ...visualTaskGatewayDecision,
    route: "image_question",
    reason: "Chat-first turn planner selected image analysis before gateway execution.",
    shouldRunImageGeneration: false,
    requiresImages: true,
    allowsNoReferenceImages: false,
    shouldUseSelectedOrCurrentImage: true,
    shouldUseReferenceImages: true,
  };

  if (turnPlannerPlan?.replyType === "answer_only" && !turnPlannerPlan.needsClarification && !turnPlannerPlan.requiresCanvasExecution) {
    logPlannerEvent("visual_agent_brain_answer_only_first_response", {
      replyType: turnPlannerPlan.replyType,
      confidence: turnPlannerPlan.confidence,
      originalGatewayRoute: visualTaskGatewayDecision.route,
      knowledgeEnabled: false,
    });
    return buildGatewayNormalChatPlan(
      input,
      visualBriefReferenceImages,
      visualTaskContextPack,
      visualTaskGatewayDecision
    );
  }

  const shouldRunChatFirstImageAnalysis =
    turnPlannerPlan?.replyType === "analyze_image" &&
    !turnPlannerPlan.needsClarification &&
    !visualTaskGatewayDecision.shouldRunImageGeneration &&
    visualTaskGatewayDecision.route !== "reference_image_generation" &&
    visualTaskGatewayDecision.route !== "current_image_delta" &&
    visualTaskGatewayDecision.route !== "correction" &&
    visualTaskGatewayDecision.taskSwitchingDecision?.explicitIntent !== "clarification_needed" &&
    visualTaskGatewayDecision.taskSwitchingDecision?.explicitIntent !== "image_question_to_generation";

  if (shouldRunChatFirstImageAnalysis && turnPlannerPlan) {
    logPlannerEvent("visual_agent_brain_image_analysis_first_response", {
      replyType: turnPlannerPlan.replyType,
      confidence: turnPlannerPlan.confidence,
      originalGatewayRoute: visualTaskGatewayDecision.route,
      contextImageCount: Math.max(visualBriefReferenceImages.length, countVisualTaskContextImages(visualTaskContextPack)),
      knowledgeEnabled: false,
    });
    return buildGatewayImageQuestionPlan(
      input,
      visualBriefReferenceImages,
      visualTaskContextPack,
      chatFirstImageQuestionDecision
    );
  }
  const shouldRunTurnPlannerGenerateImages =
    canRunVisualAgentTurnGenerateImages(turnPlannerPlan) &&
    Boolean(
      visualTaskGatewayDecision.route === "normal_chat" ||
        (visualTaskGatewayDecision.route === "clarification_needed" &&
          turnPlannerPlan?.contextUsage.usePreviousImageAnalysis) ||
        visualTaskGatewayDecision.route === "unsupported" ||
        visualTaskGatewayDecision.route === "text_to_image" ||
        visualTaskGatewayDecision.taskSwitchingDecision?.explicitIntent === "image_question_to_generation"
    ) &&
    Boolean(
      !canRunIsolatedTextToImage ||
        (turnPlannerPlan?.generation?.count ?? 0) > 1 ||
        turnPlannerPlan?.contextUsage.usePreviousImageAnalysis ||
        turnPlannerPlan?.contextUsage.usePreviousGeneratedImages ||
        turnPlannerPlan?.contextUsage.useSelectedImage ||
        turnPlannerPlan?.generation?.mode !== "new_images"
    );

  if (shouldRunTurnPlannerGenerateImages && turnPlannerPlan?.generation) {
    const turnGeneration = turnPlannerPlan.generation;
    const needsPreviousAnalysis = Boolean(turnPlannerPlan.contextUsage.usePreviousImageAnalysis);
    const hasPreviousAnalysisContext = Boolean(recentImageQuestionContext?.answerSummary?.trim());

    if (needsPreviousAnalysis && !hasPreviousAnalysisContext) {
      logVisualTaskRuntimeDiagnostic({
        gatewayRoute: visualTaskGatewayDecision.route,
        executedRoute: "text_to_image",
        plannerUsed: "visual_agent_turn_planner",
        createdImageNode: false,
        calledRunImageGeneration: false,
        imageUrlCount: 0,
        hasReferenceImages: false,
        hasCurrentImageCandidate: false,
        hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
        promptCleanlinessStatus: "not_checked",
        fallbackOccurred: true,
        fallbackRoute: "clarification_needed",
        failureCategory: "visual_agent_turn_previous_analysis_source_missing",
        ...taskSwitchingRuntimeDiagnostic,
        ...getImageQuestionContinuationRuntimeDiagnosticFields({
          used: needsPreviousAnalysis,
          imageQuestionContext: recentImageQuestionContext,
          hasSourceImage: false,
        }),
      });
      return buildResponse(
        input.message,
        buildFallbackPlan(
          "需要重新选择刚才分析过的图片。",
          "我理解你想根据上一次分析继续出图，但当前找不到那张可用于生成的画布图片。请重新选择那张图，或重新发图后再让我生成。"
        )
      );
    }

    const { plan: turnGeneratePlan, generationPlanRef } = buildVisualAgentTurnGenerateImagesPlan({
      message: input.message,
      context: input.canvasContext,
      turnPlan: turnPlannerPlan,
      recentImageQuestionContext,
      imageGenerationSettings: input.options?.imageGenerationSettings,
    });
    logPlannerEvent("visual_agent_turn_generate_images_executor_started", {
      replyType: turnPlannerPlan.replyType,
      mode: turnGeneration?.mode,
      count: turnGeneration?.count,
      usesPreviousImageAnalysis: turnPlannerPlan.contextUsage.usePreviousImageAnalysis,
      sourceReferenceNodeCount: generationPlanRef.sourceReferenceNodeIds.length,
      knowledgeEnabled: false,
    });
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: visualTaskGatewayDecision.route,
      executedRoute: "text_to_image",
      plannerUsed: "visual_agent_turn_planner",
      createdImageNode: planCreatesImageNode(turnGeneratePlan),
      calledRunImageGeneration: planCallsRunImageGeneration(turnGeneratePlan),
      imageUrlCount: generationPlanRef.sourceReferenceNodeIds.length,
      hasReferenceImages: generationPlanRef.sourceReferenceNodeIds.length > 0,
      hasCurrentImageCandidate,
      hasCorrectionContext: Boolean(input.options?.visualBriefCorrection),
      promptCleanlinessStatus: getPlanPromptCleanlinessStatus(turnGeneratePlan),
      fallbackOccurred: false,
      ...taskSwitchingRuntimeDiagnostic,
      ...getImageQuestionContinuationRuntimeDiagnosticFields({
        used: Boolean(turnPlannerPlan.contextUsage.usePreviousImageAnalysis),
        imageQuestionContext: recentImageQuestionContext,
        hasSourceImage: generationPlanRef.sourceReferenceNodeIds.length > 0,
      }),
    });
    const response = buildResponse(input.message, turnGeneratePlan);
    return {
      ...response,
      assistantMessage: {
        ...response.assistantMessage,
        visualAgentGenerationPlan: generationPlanRef,
      },
    };
  }

  if (canRunIsolatedTextToImage) {
    return buildGatewayTextToImageResponse(input, visualTaskGatewayDecision);
  }

  if (visualTaskGatewayDecision.taskSwitchingDecision?.explicitIntent === "image_question_to_generation") {
    const resolvedContinuationReference = resolveImageQuestionContinuationReferenceImage({
      imageQuestionContext: recentImageQuestionContext,
      canvasContext: input.canvasContext,
      visualTaskContextPack,
    });
    const continuationDiagnostic = getImageQuestionContinuationRuntimeDiagnosticFields({
      used: true,
      imageQuestionContext: recentImageQuestionContext,
      hasSourceImage: Boolean(resolvedContinuationReference.referenceImage),
    });

    if (!recentImageQuestionContext || !resolvedContinuationReference.referenceImage) {
      logVisualTaskRuntimeDiagnostic({
        gatewayRoute: visualTaskGatewayDecision.route,
        executedRoute: "reference_image_generation",
        plannerUsed: "image_question_continuation",
        createdImageNode: false,
        calledRunImageGeneration: false,
        imageUrlCount: 0,
        hasReferenceImages: false,
        hasCurrentImageCandidate: false,
        hasCorrectionContext: false,
        promptCleanlinessStatus: "not_checked",
        fallbackOccurred: true,
        fallbackRoute: "reference_image_generation",
        failureCategory:
          resolvedContinuationReference.failureCategory ?? "image_question_continuation_context_missing",
        ...continuationDiagnostic,
        ...taskSwitchingRuntimeDiagnostic,
      });
      return buildResponse(
        input.message,
        buildFallbackPlan(
          "需要重新选择图片。",
          "我识别到你想根据刚才的图片分析重新生成，但当前没有可读取的上一轮分析图片。请重新选择或重新添加那张图后再试。"
        )
      );
    }

    const continuationPlannerMessage = buildImageQuestionContinuationPlannerMessage({
      userMessage: input.message,
      imageQuestionContext: recentImageQuestionContext,
    });
    return buildResponse(
      input.message,
      await buildGatewayReferenceImageGenerationPlan({
        reasoningRunner: input.reasoningRunner,
        message: continuationPlannerMessage,
        context: input.canvasContext,
        conversation: input.conversation,
        referenceImages: [resolvedContinuationReference.referenceImage],
        imageGenerationSettings: input.options?.imageGenerationSettings,
        visualBriefTask:
          input.options?.visualBriefTask ??
          ({
            taskId: createId("visual_brief_task"),
            intent: "visual_brief_generate",
          } satisfies WorkflowAgentVisualBriefTaskInput),
        visualTaskContextPack,
        gatewayDecision: visualTaskGatewayDecision,
        imageQuestionContinuationDiagnostic: continuationDiagnostic,
      })
    );
  }

  if (canRunGatewayCorrection({ decision: visualTaskGatewayDecision, visualBriefCorrection })) {
    if (!visualBriefCorrection) {
      logVisualTaskRuntimeDiagnostic({
        gatewayRoute: visualTaskGatewayDecision.route,
        executedRoute: "correction",
        plannerUsed: "visual_correction_interpreter",
        createdImageNode: false,
        calledRunImageGeneration: false,
        imageUrlCount: visualBriefReferenceImages.length,
        hasReferenceImages: visualBriefReferenceImages.length > 0,
        hasCurrentImageCandidate: false,
        hasCorrectionContext: false,
        promptCleanlinessStatus: "not_checked",
        fallbackOccurred: true,
        fallbackRoute: "correction",
        failureCategory: "correction_context_missing",
        ...taskSwitchingRuntimeDiagnostic,
      });
      return buildResponse(
        input.message,
        buildFallbackPlan("需要确认修正目标。", "这个请求看起来是上一轮图片修正，但缺少可执行的修正目标。请选中要修正的生成图后再试。")
      );
    }

    const targetNode = getVisualBriefCorrectionTarget(input.canvasContext, visualBriefCorrection.targetNodeId);
    const correctionReferenceImages = targetNode?.visualBrief
      ? getVisualBriefCorrectionReferenceImages({
          baseVisualBrief: targetNode.visualBrief,
          targetNodeId: targetNode.id,
          referenceImages: visualBriefReferenceImages,
        })
      : null;

    if (targetNode && correctionReferenceImages) {
      if (correctionReferenceImages.some((image) => isBlobVisualBriefImageUrl(image.imageUrl))) {
        logVisualTaskRuntimeDiagnostic({
          gatewayRoute: visualTaskGatewayDecision.route,
          executedRoute: "correction",
          plannerUsed: "visual_correction_interpreter",
          createdImageNode: false,
          calledRunImageGeneration: false,
          imageUrlCount: correctionReferenceImages.length,
          hasReferenceImages: correctionReferenceImages.length > 0,
          hasCurrentImageCandidate: false,
          hasCorrectionContext: true,
          promptCleanlinessStatus: "not_checked",
          fallbackOccurred: true,
          fallbackRoute: "correction",
          failureCategory: "correction_reference_unreadable",
          ...taskSwitchingRuntimeDiagnostic,
        });
        return buildResponse(
          input.message,
          buildFallbackPlan("参考图暂时不可读取。", "VisualBrief Feedback Correction 不能读取 blob: 图片，请先让前端把原始参考图转换为模型可读图片。")
        );
      }

      const correctionPlan = await buildVisualBriefCorrectionGeneratePlan({
        reasoningRunner: input.reasoningRunner,
        message: visualBriefCorrection.userFeedback || input.message,
        context: input.canvasContext,
        targetNode,
        referenceImages: correctionReferenceImages,
        imageGenerationSettings: input.options?.imageGenerationSettings,
        visualBriefTask: input.options?.visualBriefTask,
      });
      logVisualTaskRuntimeDiagnostic({
        gatewayRoute: visualTaskGatewayDecision.route,
        executedRoute: "correction",
        plannerUsed: "visual_correction_interpreter",
        createdImageNode: planCreatesImageNode(correctionPlan),
        calledRunImageGeneration: planCallsRunImageGeneration(correctionPlan),
        imageUrlCount: correctionReferenceImages.length,
        hasReferenceImages: correctionReferenceImages.length > 0,
        hasCurrentImageCandidate: false,
        hasCorrectionContext: true,
        promptCleanlinessStatus: getPlanPromptCleanlinessStatus(correctionPlan),
        fallbackOccurred: false,
        ...taskSwitchingRuntimeDiagnostic,
      });
      return buildResponse(input.message, correctionPlan);
    }

    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: visualTaskGatewayDecision.route,
      executedRoute: "correction",
      plannerUsed: "visual_correction_interpreter",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: visualBriefReferenceImages.length,
      hasReferenceImages: visualBriefReferenceImages.length > 0,
      hasCurrentImageCandidate: false,
      hasCorrectionContext: true,
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: true,
      fallbackRoute: "correction",
      failureCategory: "correction_target_missing",
      ...taskSwitchingRuntimeDiagnostic,
    });
    return buildResponse(
      input.message,
      buildFallbackPlan(
        "需要确认修正目标。",
        "我已经识别到这是上一轮图片修正，但找不到可用的 VisualBrief 目标图。请选中要修正的生成图后再试。"
      )
    );
  }

  if (visualTaskGatewayDecision.route === "image_question" || shouldForceImageQuestionRoute) {
    return await buildGatewayImageQuestionPlan(
      input,
      visualBriefReferenceImages,
      visualTaskContextPack,
      visualTaskGatewayDecision
    );
  }

  if (visualTaskGatewayDecision.route === "normal_chat") {
    return await buildGatewayNormalChatPlan(input, visualBriefReferenceImages, visualTaskContextPack, visualTaskGatewayDecision);
  }

  if (visualTaskGatewayDecision.route === "clarification_needed") {
    logVisualTaskRuntimeDiagnostic({
      gatewayRoute: visualTaskGatewayDecision.route,
      executedRoute: "clarification_needed",
      plannerUsed: "gateway_clarification",
      createdImageNode: false,
      calledRunImageGeneration: false,
      imageUrlCount: Math.max(visualBriefReferenceImages.length, countVisualTaskContextImages(visualTaskContextPack)),
      hasReferenceImages: visualBriefReferenceImages.length > 0,
      hasCurrentImageCandidate: (visualTaskContextPack?.currentImageCandidates.length ?? 0) > 0,
      hasCorrectionContext: Boolean(visualBriefCorrection),
      promptCleanlinessStatus: "not_checked",
      fallbackOccurred: false,
      failureCategory:
        visualTaskGatewayDecision.fallbackRoute === "current_image_delta" ||
        visualTaskGatewayDecision.shouldUseSelectedOrCurrentImage
          ? "missing_base_image"
          : undefined,
      ...taskSwitchingRuntimeDiagnostic,
    });
    return buildResponse(input.message, buildGatewayClarificationPlan(visualTaskGatewayDecision));
  }

  if (
    canRunGatewayCurrentImageDelta({
      decision: visualTaskGatewayDecision,
      visualTaskContextPack,
      visualBriefCorrection,
    }) &&
    visualTaskContextPack
  ) {
    return buildResponse(
      input.message,
      await buildGatewayCurrentImageDeltaPlan({
        reasoningRunner: input.reasoningRunner,
        message: input.message,
        context: input.canvasContext,
        imageGenerationSettings: input.options?.imageGenerationSettings,
        visualBriefTask: input.options?.visualBriefTask,
        visualTaskContextPack,
        gatewayDecision: visualTaskGatewayDecision,
      })
    );
  }

  if (
    canRunGatewayReferenceImageGeneration({
      decision: visualTaskGatewayDecision,
      referenceImages: visualBriefReferenceImages,
      visualBriefCorrection,
    })
  ) {
    return buildResponse(
      input.message,
      await buildGatewayReferenceImageGenerationPlan({
        reasoningRunner: input.reasoningRunner,
        message: input.message,
        context: input.canvasContext,
        conversation: input.conversation,
        referenceImages: visualBriefReferenceImages,
        imageGenerationSettings: input.options?.imageGenerationSettings,
        visualBriefTask: input.options?.visualBriefTask,
        visualTaskContextPack,
        gatewayDecision: visualTaskGatewayDecision,
      })
    );
  }

  const visualIntentPlan = await buildVisualIntentRoutedPlan({
    reasoningRunner: input.reasoningRunner,
    message: input.message,
    context: input.canvasContext,
    conversation: input.conversation,
    referenceImages: visualBriefReferenceImages,
    imageGenerationSettings: input.options?.imageGenerationSettings,
    visualBriefTask: input.options?.visualBriefTask,
    visualTaskContextPack,
  }).catch(async (error) => {
    logPlannerEvent("plan_rejected", {
      planSource: FALLBACK_PLAN_SOURCE,
      intent: "visual_intent_router_rejected",
      actionCount: 0,
      rejectedReason: summarizeWorkflowAgentSchemaError(error),
    });

    const fallbackReferenceImages =
      visualBriefReferenceImages.length > 0
        ? visualBriefReferenceImages
        : getSelectedVisualBriefReferenceImages(input.canvasContext);
    if (fallbackReferenceImages.length > 0 && looksLikeVisualModificationRequest(input.message)) {
      try {
        const brief = await planVisualBrief({
          reasoningRunner: input.reasoningRunner,
          userMessage: buildVisualIntentRouterFallbackBriefMessage(input.message),
          referenceImages: fallbackReferenceImages,
        });
        const visualTaskIR = buildVisualTaskIRFromVisualIntent({
          userMessage: input.message,
          decision: buildFallbackVisualIntentDecision(input.message),
          referenceImages: fallbackReferenceImages,
          brief,
        });
        return buildVisualBriefGeneratePlan({
          message: input.message,
          context: input.canvasContext,
          brief,
          referenceImages: fallbackReferenceImages,
          imageGenerationSettings: input.options?.imageGenerationSettings,
          visualBriefTask: input.options?.visualBriefTask,
          finalImagePromptOverride: compileFinalImagePromptFromVisualTaskIR(visualTaskIR),
          requestedCount: parseRequestedImageCount(input.message),
        });
      } catch (fallbackError) {
        logPlannerEvent("plan_rejected", {
          planSource: FALLBACK_PLAN_SOURCE,
          intent: "visual_intent_router_fallback_rejected",
          actionCount: 0,
          rejectedReason: summarizeWorkflowAgentSchemaError(fallbackError),
        });
      }
    }

    const hasVisualContext =
      visualBriefReferenceImages.length > 0 || getSelectedImageSummaries(input.canvasContext).length > 0;
    if (hasVisualContext) {
      return buildFallbackPlan(
        "需要确认图片修改目标。",
        "我没能稳定识别这次图片修改需求，请重新选择目标图和参考图后再试。"
      );
    }

    return null;
  });
  if (visualIntentPlan) {
    return buildResponse(input.message, visualIntentPlan);
  }

  if (isVisualBriefGenerationRequest(input.message, visualBriefReferenceImages)) {
    if (visualBriefReferenceImages.some((image) => isBlobVisualBriefImageUrl(image.imageUrl))) {
      return buildResponse(
        input.message,
        buildFallbackPlan("参考图暂时不可读取。", "Visual Brief Planner 不能读取 blob: 图片，请先让前端把参考图转换为模型可读图片。")
      );
    }

    try {
      const plannerMessage = input.options?.visualBriefPlannerMessage ?? input.message;
      const brief = await planVisualBrief({
        reasoningRunner: input.reasoningRunner,
        userMessage: plannerMessage,
        referenceImages: visualBriefReferenceImages,
      });
      return buildResponse(
        input.message,
        buildVisualBriefGeneratePlan({
          message: input.message,
          context: input.canvasContext,
          brief,
          referenceImages: visualBriefReferenceImages,
          imageGenerationSettings: input.options?.imageGenerationSettings,
          visualBriefTask: input.options?.visualBriefTask,
          requestedCount: parseRequestedImageCount(input.message),
        })
      );
    } catch (error) {
      const detail =
        error instanceof Error
          ? `Visual Brief Planner 暂时无法生成可执行 brief：${clampText(error.message, 180)}`
          : "Visual Brief Planner 暂时无法生成可执行 brief。";
      return buildResponse(input.message, buildFallbackPlan("这次没有修改画布。", detail));
    }
  }

  const selectionGuardPlan = buildPlannerSelectionGuardPlan(input.message, input.canvasContext);
  if (selectionGuardPlan) {
    logPlannerEvent("plan_rejected", {
      planSource: selectionGuardPlan.source,
      intent: selectionGuardPlan.intent,
      actionCount: selectionGuardPlan.actions.length,
      rejectedReason: "missing_selection",
    });
    return buildResponse(input.message, selectionGuardPlan);
  }

  try {
    const draft = await planWorkflowAgentWithLlm({
      reasoningRunner: input.reasoningRunner,
      message: input.message,
      canvasContext: input.canvasContext,
      conversation: input.conversation,
      plannerModel: input.options?.plannerModel,
    });

    const plannerTemplatePlan = resolveTemplatePlanFromPlannerDraft(input.canvasContext, draft);
    if (plannerTemplatePlan) {
      return buildResponse(input.message, plannerTemplatePlan);
    }

    const plan = compilePlannerDraft(
      input.message,
      input.canvasContext,
      draft,
      input.options?.imageGenerationSettings
    );
    return buildResponse(input.message, plan);
  } catch (error) {
    const rejectedReason = summarizeWorkflowAgentSchemaError(error);
    const hasVisualContext =
      visualBriefReferenceImages.length > 0 || getSelectedImageSummaries(input.canvasContext).length > 0;
    logPlannerEvent("plan_rejected", {
      planSource: FALLBACK_PLAN_SOURCE,
      intent: "reject_request",
      actionCount: 0,
      rejectedReason,
    });
    const detail = hasVisualContext
      ? "这属于图片相关请求，但这次没有被安全转换成 VisualBrief 出图链路。请明确引用目标图和参考图后再试。"
      : error instanceof Error
        ? `这次没有修改画布，因为 Planner 返回的结构不合法或无法安全执行：${rejectedReason || error.message}`
        : "这次没有修改画布，因为 Planner 返回的结构不合法或无法安全执行。";
    return buildResponse(input.message, buildFallbackPlan("Planner 未生成可执行计划。", detail));
  }
}
