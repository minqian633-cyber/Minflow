import type { Viewport } from "@xyflow/react";
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowNodeKind,
  WorkflowRunStatus,
} from "@/components/workflow/workflow-types";
import type { VisualTaskContextPack } from "./visual-task-context-pack";
import type { VisualBriefReferenceImage, WorkflowVisualBriefMetadata } from "./visual-brief-types";
import type { AgentBrainTurnMemory } from "./agent-brain-turn-memory";
import type {
  AgentActiveTaskContext,
  AgentContextDecision,
  AgentTaskCheckpoint,
  AgentTurnEnvelope,
  AgentContextCandidate,
} from "./agent-task-context";

export type AgentMessageRole = "user" | "assistant" | "system";
export type AgentMessageAttachment = {
  id: string;
  type: "skill" | "image";
  label: string;
  imageUrl?: string;
  mediaRef?: string;
  artifactId?: string;
  nodeId?: string;
  width?: number;
  height?: number;
  status?: "generating" | "completed" | "failed" | "cancelled";
  referenceStatus?: "ready" | "unreadable";
  referenceError?: string;
  placeholderId?: string;
};
export type ImageQuestionContextSource = "message_image" | "selected_image" | "current_image" | "unknown";
export type ImageQuestionContext = {
  type: "image_question";
  status: "success" | "failed";
  sourceNodeId?: string;
  sourceImageId?: string;
  imageSource?: ImageQuestionContextSource;
  hasReadableImage: boolean;
  answerSummary?: string;
  createdAt: string;
};
export type VisualAgentGenerationMode =
  | "new_images"
  | "variants"
  | "optimized_from_analysis"
  | "same_type_as_previous"
  | "reference_based";
export type VisualAgentGenerationPlanRef = {
  type: "visual_agent_generation";
  status: "executed" | "failed";
  source: "turn_planner";
  planId: string;
  originalUserMessage: string;
  mode: VisualAgentGenerationMode;
  count: number;
  promptTitles: string[];
  generatedNodeIds: string[];
  sourceReferenceNodeIds: string[];
  createdAt: string;
};
export type AgentMessageProcessPlanStep = {
  step: string;
  status: string;
};
export type AgentMessageProcessBlock =
  | {
      id: string;
      type: "thinking";
      text: string;
      active: boolean;
      startedAt?: number;
      durationMs?: number;
      collapsed?: boolean;
    }
  | {
      id: string;
      type: "tool";
      toolUseId: string;
      name: string;
      status: "running" | "done" | "error" | "cancelled";
      detail?: string | null;
      result?: string | null;
    }
  | {
      id: string;
      type: "note";
      level: "info" | "warn" | "error";
      text: string;
    }
  | {
      id: string;
      type: "plan";
      explanation?: string | null;
      steps: AgentMessageProcessPlanStep[];
    };
export type AgentMessageProcessMeta = {
  startedAt?: number;
  completedAt?: number;
  collapsed?: boolean;
};
export type AgentRunStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "partially_failed"
  | "requires_confirmation"
  | "undone";
export type AgentTurnPhase =
  | "queued"
  | "thinking"
  | "proposed"
  | "executing"
  | "waiting_for_generation"
  | "completed"
  | "partially_failed"
  | "failed"
  | "cancelled";
export type AgentTurnLifecycle = {
  version: 1;
  phase: AgentTurnPhase;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
};
export type AgentRunStepStatus = "pending" | "running" | "completed" | "failed" | "skipped";
export type AgentRunStepKind = "analysis" | "planning" | "patch" | "tool_call" | "message" | "error";
export type WorkflowAgentPlanSource = "template" | "llm" | "brain" | "fallback";
export type WorkflowAgentToolName = "run_image_generation" | "run_visual_reverse";
export type WorkflowAgentTemplateCategory = "website" | "image" | "commerce" | "prompt" | "marketing";
export type WorkflowAgentTemplateLayoutDirection = "horizontal" | "vertical";
export type WorkflowAgentTemplateRiskLevel = "low" | "medium" | "high";
export type WorkflowAgentTemplateId =
  | "personal_website_hero_flow"
  | "image_variant_exploration_flow"
  | "ecommerce_main_image_flow";
export type WorkflowAgentTemplateRequiredSelection = "none" | "image_node" | "text_node" | "any_node";
export type WorkflowAgentTemplateValidationCode =
  | "selection_required"
  | "image_node_required"
  | "text_node_required"
  | "usable_image_required"
  | "prompt_required"
  | "too_many_nodes_selected";
export type AgentRunSnapshotStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "partially_failed"
  | "requires_confirmation"
  | "undone";
export type WorkflowAgentIntent =
  | "create_text_node"
  | "create_image_node"
  | "create_image_variants"
  | "update_prompt"
  | "connect_nodes"
  | "run_image_generation"
  | "run_visual_reverse"
  | "reverse_prompt_then_generate_variants"
  | "build_hero_flow"
  | "build_ecommerce_main_image_flow"
  | "visual_brief_generate"
  | "visual_brief_correction"
  | "web_assisted_chat"
  | "explain_workflow"
  | "destructive_request"
  | "reject_request"
  | "unknown";

export type WorkflowAgentTemplateParams = {
  siteGoal?: string;
  tone?: string;
  visualStyle?: string;
  variantCount?: number;
  variationStyle?: string;
  shouldRunVisualReverse?: boolean;
  shouldRunImageGeneration?: boolean;
  productType?: string;
  sellingPoints?: string;
};

export type AgentImageGenerationSettings = {
  model?: string;
  providerId?: string;
  aspectRatio?: string;
  quality?: "low" | "medium" | "high";
  resolution?: "1k" | "2k" | "4k";
  multiplier?: "1x" | "2x" | "4x" | "8x";
};

export type AgentWebSearchSource = {
  title?: string;
  url?: string;
  snippet?: string;
  domain?: string;
};

export type AgentWebSearchFailureCategory =
  | "disabled"
  | "not_needed"
  | "visual_route"
  | "image_web_combo_unsupported"
  | "provider_not_configured"
  | "provider_unsupported"
  | "provider_auth_failed"
  | "provider_rate_limited"
  | "provider_timeout"
  | "provider_bad_response"
  | "provider_circuit_open"
  | "fallback_normal_chat"
  | "unknown"
  | "provider_unconfigured"
  | "unsupported"
  | "upstream_error"
  | "timeout"
  | "response_parse_failed";

export type AgentWebSearchDiagnostics = {
  webSearchEnabled: boolean;
  webSearchAttempted: boolean;
  webSearchUsed: boolean;
  webSearchRoute: "disabled" | "normal_chat" | "web_assisted_chat";
  webAssistedChatAttempted?: boolean;
  webSearchToolUsed?: boolean;
  webSearchProvider?: string;
  webSearchFailureCategory?: AgentWebSearchFailureCategory;
  sourceCount?: number;
  explicitFreshIntent?: boolean;
  webSearchEligibilityReason?: string;
  webSearchFallback?: "normal_chat";
};

export type WorkflowAgentRunDiagnostics = {
  webSearch?: AgentWebSearchDiagnostics;
};

export type VisualBriefTaskIntent =
  | "visual_brief_generate"
  | "visual_brief_correction"
  | "visual_brief_continuation";

export type VisualBriefTaskStatus = "scheduled" | "running" | "completed" | "failed";

export type VisualBriefTaskRef = {
  taskId: string;
  runId?: string;
  userMessageId: string;
  assistantMessageId?: string;
  intent: VisualBriefTaskIntent;
  status: VisualBriefTaskStatus;
  originalUserMessage: string;
  finalImagePrompt?: string;
  sourceReferenceNodeIds: string[];
  generatedNodeIds: string[];
  primaryGeneratedNodeId?: string;
  baseTaskId?: string;
  correctionOfNodeId?: string;
  imageGenerationSettings?: AgentImageGenerationSettings;
  createdAt: string;
  updatedAt?: string;
};

export type WorkflowAgentVisualBriefTaskInput = {
  taskId: string;
  parentTaskId?: string;
  intent: VisualBriefTaskIntent;
};

export type WorkflowAgentTemplateNodePlan = {
  kind: WorkflowNodeKind;
  title: string;
  eyebrow?: string;
  description: string;
};

export type WorkflowAgentTemplateEdgePlan = {
  source: string;
  target: string;
  description?: string;
};

export type WorkflowAgentTemplate = {
  templateId: WorkflowAgentTemplateId;
  name: string;
  description: string;
  shortDescription: string;
  longDescription: string;
  category: WorkflowAgentTemplateCategory;
  tags: string[];
  requiredSelection: WorkflowAgentTemplateRequiredSelection;
  requiresUsableImage?: boolean;
  requiresPrompt?: boolean;
  minSelectedNodes?: number;
  maxSelectedNodes?: number;
  validationMessage?: string;
  estimatedNodeCount: number;
  estimatedToolCallCount: number;
  defaultLayoutDirection: WorkflowAgentTemplateLayoutDirection;
  riskLevel: WorkflowAgentTemplateRiskLevel;
  recommendedNextActions: string[];
  defaultParams?: WorkflowAgentTemplateParams;
  nodesPlan: WorkflowAgentTemplateNodePlan[];
  edgesPlan: WorkflowAgentTemplateEdgePlan[];
  defaultPrompts: Record<string, string>;
  optionalToolCalls?: WorkflowAgentToolName[];
  safetyRules: string[];
  suggestedPrompt: string;
  triggerPhrases: string[];
  intent: WorkflowAgentIntent;
};

export type AgentNodeReferenceSummary = {
  sourceNodeId: string;
  sourceNodeKind: WorkflowNodeKind;
  label: string;
  title: string;
  hasImage: boolean;
  imageName?: string;
};

export type AgentCanvasNodeSummary = {
  id: string;
  kind: WorkflowNodeKind;
  title: string;
  eyebrow: string;
  status: WorkflowRunStatus;
  position: { x: number; y: number };
  size?: { width?: number; height?: number };
  prompt: string;
  model: string;
  mode?: string;
  imageSummary?: {
    imageName?: string;
    hasImage: boolean;
    hasUsableImage?: boolean;
    width?: number;
    height?: number;
    sourceKind?: string;
    sourceLabel?: string;
    usableImage?: {
      source: "history" | "artifact" | "output" | "node" | "param_url" | "param_artifact";
      imageUrl?: string;
      artifactId?: string;
    };
  };
  referenceCount: number;
  references: AgentNodeReferenceSummary[];
  visualBrief?: WorkflowVisualBriefMetadata;
  imageGenerationSettings?: AgentImageGenerationSettings;
};

export type WorkflowAgentTemplateValidationResult = {
  ok: boolean;
  reason?: string;
  code?: WorkflowAgentTemplateValidationCode;
  usableImage?: {
    nodeId: string;
    imageUrl?: string;
    artifactId?: string;
    source: string;
  };
};

export type AgentCanvasEdgeSummary = {
  id: string;
  source: string;
  target: string;
};

export type AgentCanvasContext = {
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  focusedNodeId: string | null;
  viewport: Viewport;
  nodes: AgentCanvasNodeSummary[];
  edges: AgentCanvasEdgeSummary[];
};

export type AgentPatchCreateNode = {
  op: "create_node";
  nodeId: string;
  nodeKind: WorkflowNodeKind;
  position?: { x: number; y: number };
  node: {
    title?: string;
    eyebrow?: string;
    prompt?: string;
    model?: string;
    mode?: string;
    status?: WorkflowRunStatus;
    visualBrief?: WorkflowVisualBriefMetadata;
    imageGenerationSettings?: AgentImageGenerationSettings;
  };
};

export type AgentPatchUpdateNodeData = {
  op: "update_node_data";
  nodeId: string;
  dataPatch: {
    title?: string;
    eyebrow?: string;
    prompt?: string;
    model?: string;
    mode?: string;
    status?: WorkflowRunStatus;
  };
};

export type AgentPatchMoveNode = {
  op: "move_node";
  nodeId: string;
  position: { x: number; y: number };
};

export type AgentPatchCreateEdge = {
  op: "create_edge";
  edgeId?: string;
  sourceNodeId: string;
  targetNodeId: string;
};

export type AgentPatchDeleteEdge = {
  op: "delete_edge";
  edgeId: string;
};

export type AgentPatchAddNodeReference = {
  op: "add_node_reference";
  nodeId: string;
  sourceNodeId: string;
};

export type AgentPatchSetNodeStatus = {
  op: "set_node_status";
  nodeId: string;
  status: WorkflowRunStatus;
};

export type AgentPatchShowNotice = {
  op: "show_notice";
  message: string;
};

export type AgentPatch =
  | AgentPatchCreateNode
  | AgentPatchUpdateNodeData
  | AgentPatchMoveNode
  | AgentPatchCreateEdge
  | AgentPatchDeleteEdge
  | AgentPatchAddNodeReference
  | AgentPatchSetNodeStatus
  | AgentPatchShowNotice;

export type AgentToolCall =
  | {
      id: string;
      name: "run_image_generation";
      arguments: {
        nodeId: string;
        runId?: string;
        batchId?: string;
        batchItemId?: string;
        batchIndex?: number;
        batchCount?: number;
      };
    }
  | {
      id: string;
      name: "run_visual_reverse";
      arguments: { nodeId: string };
    };

export type AgentToolExecutionResult = {
  nodeId: string;
  status: "success";
  prompt?: string;
  artifactIds?: string[];
  generatedImageUrl?: string;
  generatedCount?: number;
  generatedNodeIds?: string[];
  historyId?: string | null;
};

export type WorkflowAgentPlanStep = {
  kind: AgentRunStepKind;
  title: string;
  detail?: string;
  status?: AgentRunStepStatus;
};

export type WorkflowAgentPlanAction =
  | {
      type: "create_node";
      nodeId: string;
      nodeKind: WorkflowNodeKind;
      title?: string;
      eyebrow?: string;
      prompt?: string;
      model?: string;
      mode?: string;
      status?: WorkflowRunStatus;
      sourceNodeId?: string;
      connectFromSource?: boolean;
      addReferenceFromSource?: boolean;
      offsetX?: number;
      offsetY?: number;
    }
  | {
      type: "update_node_prompt";
      target?: string;
      nodeId?: string;
      prompt: string;
      status?: WorkflowRunStatus;
    }
  | {
      type: "create_edge";
      sourceNodeId?: string;
      targetNodeId?: string;
    }
  | {
      type: "add_node_reference";
      nodeId?: string;
      sourceNodeId?: string;
    }
  | {
      type: "run_tool";
      toolName?: string;
      nodeId?: string;
    }
  | {
      type: "show_notice";
      message: string;
    }
  | {
      type: "refuse";
      message: string;
    };

export type WorkflowAgentPlannerDraft = {
  intent: WorkflowAgentIntent;
  templateId?: WorkflowAgentTemplateId;
  templateParams?: WorkflowAgentTemplateParams;
  summary: string;
  previewSummary?: string;
  recommendedNextActions?: string[];
  steps: WorkflowAgentPlanStep[];
  actions: WorkflowAgentPlanAction[];
  requiresConfirmation: boolean;
};

export type WorkflowAgentPlan = {
  source: WorkflowAgentPlanSource;
  intent: WorkflowAgentIntent;
  templateId?: WorkflowAgentTemplateId;
  templateName?: string;
  templateParams?: WorkflowAgentTemplateParams;
  summary: string;
  previewSummary?: string;
  recommendedNextActions?: string[];
  estimatedNodeCount?: number;
  estimatedToolCallCount?: number;
  steps: WorkflowAgentPlanStep[];
  actions: WorkflowAgentPlanAction[];
  patches: AgentPatch[];
  toolCalls: AgentToolCall[];
  executionSteps?: AgentRunStep[];
  requiresConfirmation: boolean;
};

export type AgentRunStep = {
  id: string;
  stepId: string;
  kind: AgentRunStepKind;
  title: string;
  detail?: string;
  status: AgentRunStepStatus;
  description?: string;
  actionType?: "patch" | "tool_call" | "message" | "plan";
  startedAt?: string;
  completedAt?: string;
  error?: string;
  toolName?: WorkflowAgentToolName | AgentPatch["op"] | "run_template" | "tool_call";
  displayName?: string;
  targetNodeId?: string;
  targetNodeTitle?: string;
  durationMs?: number;
  errorCode?: string;
  errorMessage?: string;
  retryable?: boolean;
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  dependsOn?: string[];
  patches?: AgentPatch[];
  toolCalls?: AgentToolCall[];
};

export type AgentRun = {
  id: string;
  status: AgentRunStatus;
  turnLifecycle?: AgentTurnLifecycle;
  userMessage: string;
  createdAt: string;
  completedAt?: string;
  steps: AgentRunStep[];
  intent?: WorkflowAgentIntent;
  summary?: string;
  planSource?: WorkflowAgentPlanSource;
  templateId?: WorkflowAgentTemplateId;
  templateName?: string;
  templateParams?: WorkflowAgentTemplateParams;
  recommendedNextActions?: string[];
  previewSummary?: string;
};

export type AgentRunCanvasSnapshot = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
};

export type AgentRunSnapshot = {
  runId: string;
  createdAt: string;
  before: AgentRunCanvasSnapshot & {
    selectedNodeIds: string[];
    selectedEdgeIds: string[];
    focusedNodeId: string | null;
    viewport?: Viewport;
  };
  after: AgentRunCanvasSnapshot;
  beforeHash?: string;
  afterHash?: string;
  patches: AgentPatch[];
  toolCalls: AgentToolCall[];
  summary?: string;
  status: AgentRunSnapshotStatus;
};

export type AgentRunHistoryEntry = {
  runId: string;
  historyKind: "run" | "explain";
  createdAt: string;
  userMessage: string;
  originalUserMessage: string;
  status: AgentRunStatus | AgentRunSnapshotStatus;
  summary: string;
  stepCount: number;
  completedStepCount: number;
  failedStepCount: number;
  createdNodeCount: number;
  updatedNodeCount: number;
  toolCallCount: number;
  templateId?: WorkflowAgentTemplateId;
  templateName?: string;
  planSource?: WorkflowAgentPlanSource;
  canUndo: boolean;
  isUndone: boolean;
  failedStepIds: string[];
  failedToolCalls: Array<{
    id: string;
    name: WorkflowAgentToolName;
    displayName?: string;
    nodeId?: string;
    nodeTitle?: string;
    errorCode?: string;
    errorMessage?: string;
    retryable?: boolean;
  }>;
  failedReasonSummary?: string;
  retryable: boolean;
  retryPrompt?: string;
  retryHint?: string;
  relatedNodeIds?: string[];
  toolSummaries: Array<{
    id: string;
    toolName: string;
    displayName: string;
    status: AgentRunStepStatus;
    targetNodeId?: string;
    targetNodeTitle?: string;
    startedAt?: string;
    completedAt?: string;
    durationMs?: number;
    errorCode?: string;
    errorMessage?: string;
    retryable?: boolean;
  }>;
  toolStats: Array<{
    toolName: string;
    displayName: string;
    total: number;
    pending: number;
    running: number;
    completed: number;
    failed: number;
    skipped: number;
    retryable: boolean;
    failedReasons: string[];
  }>;
  steps: Pick<
    AgentRunStep,
    | "id"
    | "title"
    | "status"
    | "detail"
    | "error"
    | "toolName"
    | "displayName"
    | "targetNodeId"
    | "targetNodeTitle"
    | "durationMs"
    | "errorCode"
    | "errorMessage"
    | "retryable"
  >[];
};

export type AgentMessage = {
  id: string;
  role: AgentMessageRole;
  content: string;
  createdAt: string;
  runId?: string;
  attachments?: AgentMessageAttachment[];
  visualBriefTaskRefs?: VisualBriefTaskRef[];
  imageQuestionContext?: ImageQuestionContext;
  visualAgentGenerationPlan?: VisualAgentGenerationPlanRef;
  brainTurn?: AgentBrainTurnMemory;
  contextDecision?: AgentContextDecision;
  taskCheckpoint?: AgentTaskCheckpoint;
  processBlocks?: AgentMessageProcessBlock[];
  processMeta?: AgentMessageProcessMeta;
};

export type WorkflowAgentRunRequest = {
  message: string;
  canvasContext: AgentCanvasContext;
  conversation?: AgentMessage[];
  options?: {
    dryRun?: boolean;
    plannerModel?: string;
    plannerModelConfigId?: string;
    plannerProviderId?: string;
    visualBriefReferenceImages?: VisualBriefReferenceImage[];
    visualBriefPlannerMessage?: string;
    visualBriefCorrection?: {
      targetNodeId: string;
      userFeedback: string;
    };
    visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
    imageGenerationSettings?: AgentImageGenerationSettings;
    visualTaskContextPack?: VisualTaskContextPack;
    activeTaskContext?: AgentActiveTaskContext;
    turnEnvelope?: AgentTurnEnvelope;
    contextCandidates?: AgentContextCandidate[];
    webSearchEnabled?: boolean;
  };
};

export type WorkflowAgentRunResponse = {
  run: AgentRun;
  assistantMessage: AgentMessage;
  plan: WorkflowAgentPlan;
  patches: AgentPatch[];
  toolCalls: AgentToolCall[];
  requiresConfirmation: boolean;
  diagnostics?: WorkflowAgentRunDiagnostics;
};
