"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Viewport } from "@xyflow/react";
import { collectAgentCanvasContext } from "./collect-agent-canvas-context";
import { applyAgentPatches } from "./apply-agent-patches";
import { assertAgentGenerationPreflight } from "./agent-generation-preflight";
import {
  resolveAgentToolBatchTerminalStatus,
  runAgentToolCallsSequentially,
} from "./agent-tool-call-batch-runner";
import {
  analyzeWorkflowAgentCanvas,
  type WorkflowAgentCanvasAnalysis,
} from "@/lib/workflow-agent/agent-context-analyzer";
import { resolveAgentUsableImage } from "@/lib/workflow-agent/agent-node-adapters";
import {
  buildWorkflowExplanation,
  formatWorkflowExplanation,
  isWorkflowExplainRequest,
} from "@/lib/workflow-agent/agent-workflow-explainer";
import {
  buildAgentRunFailureSummary,
  calculateDurationMs,
  collectAgentToolDisplayInfo,
  formatAgentToolError,
  formatAgentToolName,
  formatToolCallDisplayName,
  summarizeAgentToolStats,
} from "@/lib/workflow-agent/agent-tool-display";
import {
  clearAgentRunHistory,
  loadAgentRunHistory,
  saveAgentRunHistory,
} from "@/lib/workflow-agent/agent-run-history-storage";
import {
  syncAgentTurnLifecycle,
  transitionAgentTurnLifecycle,
} from "@/lib/workflow-agent/agent-turn-lifecycle";
import {
  DETAIL_PAGE_MAX_SCREEN_COUNT,
  createUniversalDetailPageWorkflowTemplate,
  UNIVERSAL_DETAIL_PAGE_SKILL_ID,
} from "../workflow-detail-page-template";
import {
  readProjectAgentChatFromServer,
  saveProjectAgentChatToServer,
} from "../project-storage";
import {
  createEmptyAgentChatSession,
  deriveAgentChatSessionTitle,
  type AgentChatSession,
} from "@/lib/workflow-agent/agent-chat-sessions";
import { requestWorkflowAgentRun } from "@/components/workflow/agent/workflow-agent-run-client";
import {
  getAgentAttachmentNodeId,
  resolveAgentVisualContextImageSource,
} from "./agent-visual-context-image-source";
import { syncNodeReferencesWithEdges } from "../workflow-reference-sync";
import type {
  AgentMessage,
  AgentMessageAttachment,
  AgentImageGenerationSettings,
  AgentPatch,
  AgentRun,
  AgentRunHistoryEntry,
  AgentRunSnapshot,
  AgentRunSnapshotStatus,
  AgentRunStep,
  AgentToolCall,
  AgentToolExecutionResult,
  VisualBriefTaskRef,
  WorkflowAgentVisualBriefTaskInput,
  WorkflowAgentPlan,
  WorkflowAgentRunResponse,
} from "./agent-types";
import {
  collectVisualBriefTaskRefs,
  explicitlyUsesCurrentReferenceImages,
  mentionsPreviousVisualBriefTask,
  resolveVisualBriefTaskTarget,
  type VisualBriefTaskTargetMode,
} from "./visual-brief-task-resolver";
import type {
  VisualBriefReferenceImage,
  WorkflowVisualBriefMetadata,
} from "@/lib/workflow-agent/visual-brief-types";
import {
  applyAgentContextDecision,
  createAgentContextDecisionFromBrainTurn,
  markAgentTaskOutputCompleted,
  markAgentTaskOutputFailed,
} from "@/lib/workflow-agent/agent-task-ledger";
import { createAgentTurnEnvelope, type AgentTaskCheckpoint } from "@/lib/workflow-agent/agent-task-context";
import { buildAgentContextCandidates } from "@/lib/workflow-agent/agent-context-candidates";
import {
  createVisualTaskImageId,
  summarizeVisualBriefTaskRef,
  truncateVisualTaskContextText,
  type ImageQuestionStableSourceDiagnostics,
  type VisualBriefImageSummary,
  type VisualTaskContextImage,
  type VisualTaskContextPack,
} from "@/lib/workflow-agent/visual-task-context-pack";
import { decideVisualTaskRoute } from "@/lib/workflow-agent/visual-task-gateway";
import {
  decideTaskContextPolicy,
  isExplicitNewTextToImageDecision,
  type VisualTaskSwitchingDecision,
} from "@/lib/workflow-agent/visual-task-switching-policy";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import { applyWorkflowImageStableSourceToNode, ensureWorkflowImageStableSourceUrl } from "../workflow-image-source";

const MAX_AGENT_RUN_HISTORY = 20;
const MAX_AGENT_SNAPSHOT_HISTORY = 5;
const LARGE_DATA_URL_THRESHOLD = 8_192;
const UNIVERSAL_DETAIL_PAGE_DEFAULT_COUNT = 4;
const UNIVERSAL_DETAIL_PAGE_MAX_COUNT = DETAIL_PAGE_MAX_SCREEN_COUNT;
const UNIVERSAL_DETAIL_PAGE_DEFAULT_RATIO = "9:16";
const UNIVERSAL_DETAIL_PAGE_DEFAULT_RESOLUTION: WorkflowImageParams["resolution"] = "1k";
const UNIVERSAL_DETAIL_PAGE_RATIOS = ["9:16", "3:4", "2:3", "1:1", "16:9", "4:3", "3:2"];
const UNIVERSAL_DETAIL_PAGE_RESOLUTIONS: WorkflowImageParams["resolution"][] = ["1k", "2k", "4k"];

type UniversalDetailPageSessionStep =
  | "selling_points_choice"
  | "selling_points_input"
  | "style_choice"
  | "style_input"
  | "ratio_choice"
  | "count_choice"
  | "resolution_choice"
  | "final_confirm";

type UniversalDetailPageSession = {
  id: string;
  step: UniversalDetailPageSessionStep;
  imageReferences: AgentMessageAttachment[];
  userBrief: string;
  sellingPoints: string;
  sellingPointsMode?: "user" | "auto";
  designStyle: string;
  designStyleMode?: "user" | "auto";
  aspectRatio: string;
  imageCount: number;
  resolution: WorkflowImageParams["resolution"];
};

type AgentFrontendToolRunOutcome = {
  hasFailure: boolean;
  status: "completed" | "failed" | "partially_failed";
  wasCancelled: boolean;
  toolResults: AgentToolExecutionResult[];
  failedNodeIds: string[];
};

type ActiveNativeAgentTurn = {
  id: string;
  cancelled: boolean;
  runId?: string;
};

type ActiveNativeImageBatch = {
  runId?: string;
  cancelled: boolean;
  activeNodeId: string | null;
  pendingNodeIds: Set<string>;
};

function resolveRunHistoryScopeKey(workflowName?: string) {
  return workflowName?.trim() || "global";
}

type WorkflowAgentConfig = {
  projectId?: string;
  workflowName?: string;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  focusedNodeId: string | null;
  viewport: Viewport;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  setEdges: Dispatch<SetStateAction<WorkflowCanvasEdge[]>>;
  setSelectedNodeIds?: Dispatch<SetStateAction<string[]>>;
  setSelectedEdgeIds?: Dispatch<SetStateAction<string[]>>;
  setFocusedNodeId?: Dispatch<SetStateAction<string | null>>;
  restoreViewport?: (viewport: Viewport) => Promise<unknown> | unknown;
  runImageGeneration: (
    node: WorkflowCanvasNode,
    options?: { nodes?: WorkflowCanvasNode[] }
  ) => Promise<AgentToolExecutionResult | void> | AgentToolExecutionResult | void;
  cancelImageGeneration?: (nodeId: string) => void;
  runVisualReverse: (
    node: WorkflowCanvasNode,
    options?: { nodes?: WorkflowCanvasNode[]; edges?: WorkflowCanvasEdge[] }
  ) => Promise<AgentToolExecutionResult | void> | AgentToolExecutionResult | void;
  runLongImageStitch?: (
    node: WorkflowCanvasNode,
    options?: { nodes?: WorkflowCanvasNode[]; edges?: WorkflowCanvasEdge[] }
  ) => Promise<AgentToolExecutionResult | void> | AgentToolExecutionResult | void;
  resolveModelImageUrl?: (url: string) => Promise<string> | string;
  addNotice: (message: string) => void;
};

export type WorkflowAgentController = {
  messages: AgentMessage[];
  chatSessions: AgentChatSession[];
  activeChatSessionId: string | null;
  runs: AgentRun[];
  activeRun: AgentRun | null;
  activeRunSnapshot: AgentRunSnapshot | null;
  lastAgentRunSnapshot: AgentRunSnapshot | null;
  agentRunHistory: AgentRunSnapshot[];
  runHistoryEntries: AgentRunHistoryEntry[];
  undoneRunIds: string[];
  pendingPatches: AgentPatch[];
  isSending: boolean;
  error: string | null;
  selectionSummary: string;
  canvasAnalysis: WorkflowAgentCanvasAnalysis | null;
  hasCanvasChangedSinceActiveRun: boolean;
  activeSkillSession: AgentSkillSessionView | null;
  setPlannerModelSelection: (selection: { model?: string; modelConfigId?: string; providerId?: string } | null) => void;
  chooseSkillSessionOption: (value: string) => Promise<void>;
  createChatSession: () => void;
  switchChatSession: (sessionId: string) => void;
  deleteChatSession: (sessionId: string) => void;
  refreshChatSessions: () => Promise<void>;
  sendMessage: (
    message: string,
    options?: {
      requestMessage?: string;
      attachments?: AgentMessageAttachment[];
      imageGenerationSettings?: AgentImageGenerationSettings;
      webSearchEnabled?: boolean;
      plannerModel?: string;
      plannerModelConfigId?: string;
      plannerProviderId?: string;
    }
  ) => Promise<void>;
  interrupt: () => Promise<void>;
  retryRun: (runId: string) => Promise<void>;
  clearRunHistory: () => void;
  confirmPendingPatches: () => Promise<void>;
  rejectPendingPatches: () => void;
  undoLastRun: () => Promise<void>;
  restoreRunBefore: (runId: string) => Promise<void>;
  executeFrontendToolCalls: (
    toolCalls: AgentToolCall[],
    snapshot?: { nodes: WorkflowCanvasNode[]; edges: WorkflowCanvasEdge[] },
    runId?: string
  ) => Promise<void>;
};

type BeforeRunSnapshot = AgentRunSnapshot["before"];
type CanvasSelectionState = {
  selectedNodeIds?: string[];
  selectedEdgeIds?: string[];
  focusedNodeId?: string | null;
};

function createAgentChatSignature(activeSessionId: string | null, sessions: AgentChatSession[]) {
  return JSON.stringify({ activeSessionId, sessions });
}

type AgentSkillSessionChoice = {
  label: string;
  value: string;
};

export type AgentSkillSessionView = {
  id: string;
  title: string;
  prompt: string;
  choices: AgentSkillSessionChoice[];
};

function createUserMessage(content: string, attachments?: AgentMessageAttachment[]): AgentMessage {
  return {
    id: `agent_user_${Date.now()}_${crypto.randomUUID()}`,
    role: "user",
    content,
    createdAt: new Date().toISOString(),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
  };
}

function createAssistantMessage(content: string, runId?: string): AgentMessage {
  return {
    id: `agent_assistant_${Date.now()}_${crypto.randomUUID()}`,
    role: "assistant",
    content,
    createdAt: new Date().toISOString(),
    runId,
  };
}

function resolveSessionTaskCheckpoint(session: AgentChatSession | undefined): AgentTaskCheckpoint | undefined {
  if (!session) return undefined;
  if (session.taskCheckpoint) return session.taskCheckpoint;
  if (!session.activeTaskContext) return undefined;
  return {
    version: 1,
    lastTurnId: session.activeTaskContext.sourceTurnId,
    activeTask: session.activeTaskContext,
    updatedAt: session.activeTaskContext.updatedAt,
  };
}

function buildTaskCheckpointFromResponse(input: {
  response: WorkflowAgentRunResponse;
  envelope: ReturnType<typeof createAgentTurnEnvelope>;
  previous?: AgentTaskCheckpoint;
  generatedNodeIds: string[];
}) {
  const brainTurn = input.response.assistantMessage.brainTurn;
  if (!brainTurn) return input.previous;

  const decision =
    input.response.assistantMessage.contextDecision ??
    createAgentContextDecisionFromBrainTurn({
      turnId: input.envelope.turnId,
      brainTurn,
      ...(input.previous?.activeTask &&
      (brainTurn.contextUsage.usePendingPlan ||
        brainTurn.contextUsage.lineageMode === "refine_latest" ||
        brainTurn.contextUsage.lineageMode === "reuse_original_references")
        ? { activeTaskId: input.previous.activeTask.taskId }
        : {}),
      createdAt: input.response.assistantMessage.createdAt,
    });
  const checkpoint = applyAgentContextDecision({
    previous: input.previous?.activeTask,
    envelope: input.envelope,
    decision,
    originalReferenceNodeIds: brainTurn.contextUsage.orderedReferenceNodeIds,
    latestGeneratedNodeIds: input.generatedNodeIds,
    pendingPlanId: brainTurn.planId,
    now: input.response.assistantMessage.createdAt,
  });
  return checkpoint;
}

function nativeImagePlaceholderId(runId: string, nodeId: string) {
  return `native_image_placeholder_${runId}_${nodeId}`;
}

function nativeImagePlaceholderAttachmentId(placeholderId: string) {
  return `native_image_placeholder_attachment_${placeholderId}`;
}

function collectNativeImageGenerationNodeIds(toolCalls: AgentToolCall[], plan?: WorkflowAgentPlan) {
  const seen = new Set<string>();
  const nodeIds: string[] = [];
  const addToolCall = (toolCall: AgentToolCall) => {
    if (toolCall.name !== "run_image_generation") return;
    const nodeId = toolCall.arguments.nodeId;
    if (seen.has(nodeId)) return;
    seen.add(nodeId);
    nodeIds.push(nodeId);
  };

  toolCalls.forEach(addToolCall);
  (plan?.executionSteps ?? []).forEach((step) => {
    (step.toolCalls ?? []).forEach(addToolCall);
  });

  return nodeIds;
}

function withNativeImageGenerationPlaceholders(message: AgentMessage, runId: string, nodeIds: string[]): AgentMessage {
  if (nodeIds.length === 0) return message.runId ? message : { ...message, runId };

  const existingAttachments = message.attachments ?? [];
  const attachments = [...existingAttachments];
  for (const nodeId of nodeIds) {
    const placeholderId = nativeImagePlaceholderId(runId, nodeId);
    if (attachments.some((attachment) => attachment.placeholderId === placeholderId)) continue;
    attachments.push({
      id: nativeImagePlaceholderAttachmentId(placeholderId),
      type: "image",
      label: "Native generated image",
      status: "generating",
      placeholderId,
      nodeId,
    });
  }

  return {
    ...message,
    runId: message.runId ?? runId,
    attachments,
  };
}

function updateNativeImageGenerationAttachment(
  messages: AgentMessage[],
  runId: string,
  nodeId: string,
  update: (attachment: AgentMessageAttachment, placeholderId: string) => AgentMessageAttachment
) {
  const placeholderId = nativeImagePlaceholderId(runId, nodeId);
  return messages.map((message) => {
    if (message.runId !== runId || !message.attachments?.length) return message;

    let changed = false;
    const attachments = message.attachments.map((attachment) => {
      if (attachment.type !== "image") return attachment;
      if (attachment.placeholderId !== placeholderId && attachment.nodeId !== nodeId) return attachment;
      changed = true;
      return update(attachment, placeholderId);
    });

    return changed ? { ...message, attachments } : message;
  });
}

function markNativeImageGenerationCompleted(messages: AgentMessage[], runId: string, result: AgentToolExecutionResult) {
  const artifactId = result.artifactIds?.find((item) => item.trim());
  return updateNativeImageGenerationAttachment(messages, runId, result.nodeId, (attachment, placeholderId) => ({
    ...attachment,
    id: attachment.id || nativeImagePlaceholderAttachmentId(placeholderId),
    label: attachment.label || "Native generated image",
    status: "completed",
    placeholderId,
    nodeId: result.nodeId,
    ...(artifactId ? { artifactId } : {}),
    ...(result.generatedImageUrl ? { imageUrl: result.generatedImageUrl } : {}),
  }));
}

function markNativeImageGenerationFailed(messages: AgentMessage[], runId: string, nodeId: string) {
  return updateNativeImageGenerationAttachment(messages, runId, nodeId, (attachment, placeholderId) =>
    attachment.status === "completed"
      ? attachment
      : {
          ...attachment,
          id: attachment.id || nativeImagePlaceholderAttachmentId(placeholderId),
          label: attachment.label || "Native generated image",
          status: "failed",
          placeholderId,
          nodeId,
        }
  );
}

function markNativeImageGenerationCancelled(messages: AgentMessage[], runId: string, nodeId: string) {
  return updateNativeImageGenerationAttachment(messages, runId, nodeId, (attachment, placeholderId) =>
    attachment.status === "completed"
      ? attachment
      : {
          ...attachment,
          id: attachment.id || nativeImagePlaceholderAttachmentId(placeholderId),
          label: attachment.label || "Native generated image",
          status: "cancelled",
          placeholderId,
          nodeId,
        }
  );
}

function buildNativeAgentTurnCancelledError() {
  const error = new Error("NATIVE_AGENT_TURN_CANCELLED");
  error.name = "AbortError";
  return error;
}

function isNativeAgentTurnCancelledError(error: unknown) {
  return error instanceof Error && error.name === "AbortError" && error.message === "NATIVE_AGENT_TURN_CANCELLED";
}

function throwIfNativeAgentTurnCancelled(turn: ActiveNativeAgentTurn) {
  if (turn.cancelled) throw buildNativeAgentTurnCancelledError();
}

function createAssistantErrorMessage(content: string): AgentMessage {
  return {
    id: `agent_error_${Date.now()}_${crypto.randomUUID()}`,
    role: "assistant",
    content,
    createdAt: new Date().toISOString(),
  };
}

function sanitizeAgentUiErrorMessage(value: unknown) {
  const raw = value instanceof Error ? value.message : typeof value === "string" ? value : "Workflow agent request failed";
  const redacted = raw
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[data-url-redacted]")
    .replace(/\b[A-Za-z0-9+/]{160,}={0,2}\b/g, "[base64-redacted]")
    .replace(/(authorization|api[-_ ]?key|token)\s*[:=]\s*['"]?[^'"\s]+/gi, "$1=[redacted]")
    .trim();
  return redacted || "Workflow agent request failed";
}

function isUniversalDetailPageSkillAttachment(attachment: AgentMessageAttachment) {
  return attachment.type === "skill" && attachment.id === UNIVERSAL_DETAIL_PAGE_SKILL_ID;
}

function isUniversalDetailPageSkillRequest(input: {
  requestMessage: string;
  attachments?: AgentMessageAttachment[];
}) {
  if (input.attachments?.some(isUniversalDetailPageSkillAttachment)) return true;
  return input.requestMessage.replace(/\s+/g, "").includes("通用一键详情页");
}

function getImageAttachments(attachments?: AgentMessageAttachment[]) {
  return (attachments ?? []).filter((attachment) => attachment.type === "image");
}

function isBlobImageUrl(value: unknown) {
  return typeof value === "string" && value.trim().toLowerCase().startsWith("blob:");
}

function isVisualBriefCorrectionRequest(message: string) {
  const normalized = message.replace(/\s+/g, "").toLowerCase();
  if (!normalized) return false;

  return [
    "不对",
    "不行",
    "错了",
    "没按",
    "没有按",
    "不像",
    "变了",
    "偏了",
    "重新",
    "重做",
    "再生成",
    "再来",
    "修正",
    "wrong",
    "regenerate",
    "retry",
    "again",
  ].some((keyword) => normalized.includes(keyword));
}

function getRequestedVisualBriefMultiplier(message: string): AgentImageGenerationSettings["multiplier"] | undefined {
  const normalized = message.replace(/\s+/g, "").toLowerCase();
  const digitMatch = normalized.match(/([1248])(?:张|張|个|個|版|幅|images?|imgs?)/);
  const digitCount = digitMatch ? Number.parseInt(digitMatch[1], 10) : null;
  const chineseCount = [
    { value: 1, keywords: ["一张", "一張", "一个", "一個", "一版", "一幅"] },
    { value: 2, keywords: ["两张", "兩張", "二张", "二張", "两个", "兩個", "二个", "二個", "两版", "兩版", "二版"] },
    { value: 4, keywords: ["四张", "四張", "四个", "四個", "四版", "四幅"] },
    { value: 8, keywords: ["八张", "八張", "八个", "八個", "八版", "八幅"] },
  ].find((option) => option.keywords.some((keyword) => normalized.includes(keyword)))?.value;
  const count = digitCount ?? chineseCount;

  if (count === 1 || count === 2 || count === 4 || count === 8) {
    return `${count}x`;
  }

  return undefined;
}

function isVisualBriefContinuationRequest(message: string) {
  const normalized = message.replace(/\s+/g, "").toLowerCase();
  if (!normalized) return false;

  const mentionsPreviousBrief = [
    "之前",
    "前面",
    "刚才",
    "剛才",
    "上次",
    "上一轮",
    "上一輪",
    "上一版",
    "原来的要求",
    "原來的要求",
    "之前的要求",
    "前面的要求",
    "刚才的要求",
    "剛才的要求",
    "previous",
    "last",
  ].some((keyword) => normalized.includes(keyword));
  const asksForMoreImages = [
    "再生成",
    "再出",
    "再来",
    "再來",
    "再做",
    "继续生成",
    "繼續生成",
    "多生成",
    "generateagain",
    "regenerate",
    "moreimages",
  ].some((keyword) => normalized.includes(keyword));

  return mentionsPreviousBrief && (asksForMoreImages || Boolean(getRequestedVisualBriefMultiplier(message)));
}

function isCurrentImageDeltaRequest(message: string) {
  const normalized = message.replace(/\s+/g, "").toLowerCase();
  if (!normalized) return false;

  const hasCurrentAnchor = [
    "\u57fa\u4e8e\u8fd9\u5f20\u56fe",
    "\u57fa\u4e8e\u8fd9\u5f20",
    "\u8fd9\u5f20\u56fe",
    "\u8fd9\u5f20",
    "\u5f53\u524d\u56fe",
    "\u5f53\u524d\u8fd9\u5f20",
    "\u8fd9\u7248",
    "\u5c31\u5728\u8fd9\u7248",
    "thisimage",
    "currentimage",
    "thisversion",
  ].some((keyword) => normalized.includes(keyword));
  const hasDelta = [
    "\u53ea\u65b0\u589e",
    "\u53ea\u589e\u52a0",
    "\u53ea\u52a0",
    "\u65b0\u589e",
    "\u589e\u52a0",
    "\u52a0\u4e00\u70b9",
    "\u8865\u4e00\u4e2a",
    "\u53ea\u4fee",
    "\u53ea\u6539",
    "\u4ec5\u4fee",
    "\u4ec5\u6539",
    "onlyadd",
    "justadd",
    "onlychange",
  ].some((keyword) => normalized.includes(keyword));
  const hasPreserveRest = [
    "\u5176\u4ed6\u4fdd\u6301\u4e0d\u53d8",
    "\u5176\u4ed6\u4e0d\u53d8",
    "\u5176\u4f59\u4fdd\u6301\u4e0d\u53d8",
    "\u522b\u7684\u90fd\u522b\u52a8",
    "\u5176\u4ed6\u90fd\u522b\u52a8",
    "keepeverythingelse",
    "everythingelseunchanged",
  ].some((keyword) => normalized.includes(keyword));

  return hasCurrentAnchor && (hasDelta || hasPreserveRest);
}

function getVisualBriefMetadata(node: WorkflowCanvasNode | undefined): WorkflowVisualBriefMetadata | null {
  if (!node || node.data.kind !== "image") return null;
  return node.data.visualBrief ?? null;
}

function hasUsableVisualBriefMetadata(node: WorkflowCanvasNode | undefined) {
  const metadata = getVisualBriefMetadata(node);
  return Boolean(metadata?.finalImagePrompt?.trim() && metadata.sourceReferenceNodeIds.length > 0);
}

function getImageGenerationSettingsFromNode(node: WorkflowCanvasNode): AgentImageGenerationSettings | undefined {
  if (node.data.kind !== "image") return undefined;
  const params = node.data.params as WorkflowImageParams;

  return {
    model: params.model,
    aspectRatio: params.aspectRatio,
    quality: params.quality,
    resolution: params.resolution,
  };
}

function summarizeVisualBriefForTaskContext(input: {
  metadata?: WorkflowVisualBriefMetadata | null;
  taskRef?: VisualBriefTaskRef;
}): VisualBriefImageSummary | undefined {
  const metadata = input.metadata;
  const taskRef = input.taskRef;
  if (!metadata && !taskRef) return undefined;

  const referenceRolesSummary = metadata?.referenceRoles
    .slice(0, 8)
    .map((role) => `${role.imageId}:${role.role}:${role.roleDescription}`)
    .join("; ");

  return {
    finalImagePromptSummary: truncateVisualTaskContextText(taskRef?.finalImagePrompt ?? metadata?.finalImagePrompt, 700),
    referenceRolesSummary: truncateVisualTaskContextText(referenceRolesSummary, 700),
    mustPreserveSummary: truncateVisualTaskContextText(metadata?.mustPreserve.join("; "), 700),
    mustChangeSummary: truncateVisualTaskContextText(metadata?.mustChange.join("; "), 700),
    negativeConstraintsSummary: truncateVisualTaskContextText(metadata?.negativeConstraints.join("; "), 700),
    sourceReferenceNodeIds: metadata?.sourceReferenceNodeIds ?? taskRef?.sourceReferenceNodeIds,
    generatedNodeIds: taskRef?.generatedNodeIds,
    primaryGeneratedNodeId: taskRef?.primaryGeneratedNodeId,
  };
}

async function resolveNodeModelReadableImageUrl(input: {
  node: WorkflowCanvasNode;
  attachment?: AgentMessageAttachment;
  resolveModelImageUrl?: (url: string) => Promise<string> | string;
}) {
  const usableImage = resolveAgentUsableImage(input.node);
  const rawImageUrl = resolveAgentVisualContextImageSource({
    nodeImageUrl: usableImage?.imageUrl,
    attachment: input.attachment,
  });
  if (!rawImageUrl) return undefined;

  try {
    const imageUrl = input.resolveModelImageUrl
      ? await Promise.resolve(input.resolveModelImageUrl(rawImageUrl))
      : rawImageUrl;
    return isBlobImageUrl(imageUrl) ? undefined : imageUrl;
  } catch {
    return undefined;
  }
}

function getUniqueImageNodesById(nodes: WorkflowCanvasNode[], nodeIds: Array<string | undefined | null>) {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  return nodeIds.flatMap((nodeId) => {
    if (!nodeId || seen.has(nodeId)) return [];
    seen.add(nodeId);
    const node = nodesById.get(nodeId);
    return node?.data.kind === "image" ? [node] : [];
  });
}

async function buildVisualTaskContextImage(input: {
  node: WorkflowCanvasNode;
  label: string;
  source: VisualTaskContextImage["source"];
  resolveModelImageUrl?: (url: string) => Promise<string> | string;
  isUserAttached?: boolean;
  isGenerated?: boolean;
  priority?: number;
  reason?: string;
  taskRef?: VisualBriefTaskRef;
  attachment?: AgentMessageAttachment;
}): Promise<VisualTaskContextImage> {
  const metadata = getVisualBriefMetadata(input.node);
  const imageUrl = await resolveNodeModelReadableImageUrl({
    node: input.node,
    attachment: input.attachment,
    resolveModelImageUrl: input.resolveModelImageUrl,
  });

  return {
    imageId: createVisualTaskImageId(input.node.id, `${input.source}:${input.label}`),
    nodeId: input.node.id,
    label: input.label,
    ...(imageUrl ? { imageUrl } : {}),
    title: input.node.data.title,
    source: input.source,
    isUserAttached: input.isUserAttached,
    isGenerated: input.isGenerated,
    priority: input.priority,
    reason: input.reason,
    visualBriefTaskId: metadata?.taskId ?? input.taskRef?.taskId,
    visualBriefSummary: summarizeVisualBriefForTaskContext({ metadata, taskRef: input.taskRef }),
  };
}

async function buildVisualTaskContextPack(input: {
  userMessage: string;
  attachments?: AgentMessageAttachment[];
  selectedNodeIds?: string[];
  focusedNodeId?: string | null;
  nodes: WorkflowCanvasNode[];
  messages: AgentMessage[];
  resolveModelImageUrl?: (url: string) => Promise<string> | string;
}): Promise<VisualTaskContextPack> {
  const recentTaskRefs = collectVisualBriefTaskRefs(input.messages);
  const imageAttachments = getImageAttachments(input.attachments);
  const imageAttachmentByNodeId = new Map(
    imageAttachments.map((attachment) => [getAgentAttachmentNodeId(attachment), attachment])
  );
  const attachmentNodes = getUniqueImageNodesById(
    input.nodes,
    imageAttachments.map(getAgentAttachmentNodeId)
  );
  const selectedNodes = getUniqueImageNodesById(input.nodes, [
    ...(input.selectedNodeIds ?? []),
    input.focusedNodeId,
  ]);
  const taskRefByGeneratedNodeId = new Map<string, VisualBriefTaskRef>();
  const recentGeneratedNodeIds: string[] = [];

  for (const taskRef of [...recentTaskRefs].reverse()) {
    const nodeIds = [taskRef.primaryGeneratedNodeId, ...taskRef.generatedNodeIds].filter(
      (nodeId): nodeId is string => Boolean(nodeId)
    );
    for (const nodeId of nodeIds) {
      if (taskRefByGeneratedNodeId.has(nodeId)) continue;
      taskRefByGeneratedNodeId.set(nodeId, taskRef);
      recentGeneratedNodeIds.push(nodeId);
    }
    if (recentGeneratedNodeIds.length >= 6) break;
  }

  const recentGeneratedNodes = getUniqueImageNodesById(input.nodes, recentGeneratedNodeIds);
  const messageImages = await Promise.all(
    attachmentNodes.map((node, index) =>
      buildVisualTaskContextImage({
        node,
        label: `Image ${index + 1}`,
        source: "message_chip",
        attachment: imageAttachmentByNodeId.get(node.id),
        resolveModelImageUrl: input.resolveModelImageUrl,
        isUserAttached: true,
        priority: 90 - index,
        reason: "Image referenced in the current user message.",
      })
    )
  );
  const selectedImages = await Promise.all(
    selectedNodes.map((node, index) =>
      buildVisualTaskContextImage({
        node,
        label: `Selected ${index + 1}`,
        source: "selected_node",
        attachment: imageAttachmentByNodeId.get(node.id),
        resolveModelImageUrl: input.resolveModelImageUrl,
        isGenerated: Boolean(getVisualBriefMetadata(node)),
        priority: 110 - index,
        reason: "Image node selected or focused when the user submitted the Agent request.",
        taskRef: recentTaskRefs.find(
          (taskRef) => taskRef.generatedNodeIds.includes(node.id) || taskRef.primaryGeneratedNodeId === node.id
        ),
      })
    )
  );
  const recentGeneratedImages = await Promise.all(
    recentGeneratedNodes.map((node, index) =>
      buildVisualTaskContextImage({
        node,
        label: `Recent result ${index + 1}`,
        source: "recent_generated",
        resolveModelImageUrl: input.resolveModelImageUrl,
        isGenerated: true,
        priority: 80 - index,
        reason: "Recent generated VisualBrief image from the Agent conversation task ledger.",
        taskRef: taskRefByGeneratedNodeId.get(node.id),
      })
    )
  );
  const candidateByImageId = new Map<string, VisualTaskContextImage & { priority: number; reason: string }>();
  for (const candidate of [...selectedImages, ...messageImages, ...recentGeneratedImages]) {
    const priority = candidate.priority ?? 0;
    const reason = candidate.reason ?? "Candidate image for the current visual task.";
    const existing = candidateByImageId.get(candidate.imageId);
    if (existing && existing.priority >= priority) continue;
    candidateByImageId.set(candidate.imageId, {
      ...candidate,
      priority,
      reason,
    });
  }

  return {
    userMessage: input.userMessage,
    messageImages: messageImages.map((image) => ({
      ...image,
      source: "message_chip",
      isUserAttached: true,
    })),
    selectedImages: selectedImages
      .filter((image): image is VisualTaskContextImage & { nodeId: string } => Boolean(image.nodeId))
      .map((image) => ({
        ...image,
        source: "selected_node",
      })),
    currentImageCandidates: Array.from(candidateByImageId.values())
      .sort((left, right) => right.priority - left.priority)
      .slice(0, 8),
    recentVisualBriefTasks: recentTaskRefs.slice(-8).map(summarizeVisualBriefTaskRef),
    capabilities: {
      canUseMaskEdit: false,
      canUseInPlaceEdit: false,
      overwritesExistingImage: false,
      executionMode: "controlled_regenerate_new_node",
    },
  };
}

type ImageQuestionStableSourcePreparation = Pick<
  ImageQuestionStableSourceDiagnostics,
  "attempted" | "succeeded" | "failureReason"
>;

function isStableImageQuestionContextUrl(value: unknown) {
  if (typeof value !== "string") return false;
  const normalized = value.trim();
  if (!normalized) return false;
  if (normalized.toLowerCase().startsWith("blob:")) return false;
  if (/^data:image\//i.test(normalized)) {
    return normalized.length <= 8 * 1024 * 1024 && /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=_-]+$/i.test(normalized);
  }
  return /^https?:\/\//i.test(normalized) || normalized.startsWith("/");
}

function countReadableImageQuestionContextImages(contextPack: VisualTaskContextPack) {
  return [
    ...contextPack.messageImages,
    ...contextPack.selectedImages,
    ...contextPack.currentImageCandidates,
  ].filter((image) => isStableImageQuestionContextUrl(image.imageUrl)).length;
}

function getImageQuestionStableSourceNodeIds(input: {
  contextPack: VisualTaskContextPack;
  selectedNodeIds?: string[];
  focusedNodeId?: string | null;
}) {
  const nodeIds = new Set<string>();
  for (const nodeId of input.selectedNodeIds ?? []) {
    if (nodeId) nodeIds.add(nodeId);
  }
  if (input.focusedNodeId) nodeIds.add(input.focusedNodeId);

  for (const image of [
    ...input.contextPack.selectedImages,
    ...input.contextPack.currentImageCandidates.filter(
      (candidate) => candidate.source === "selected_node" || candidate.source === "message_chip"
    ),
    ...input.contextPack.messageImages,
  ]) {
    if (image.nodeId) nodeIds.add(image.nodeId);
  }

  return [...nodeIds];
}

function getAgentVisualStableSourceNodeIds(input: {
  attachments?: AgentMessageAttachment[];
  selectedNodeIds?: string[];
  focusedNodeId?: string | null;
}) {
  const nodeIds = new Set<string>();

  for (const attachment of getImageAttachments(input.attachments)) {
    const nodeId = attachment.nodeId || attachment.id;
    if (nodeId) nodeIds.add(nodeId);
  }

  for (const nodeId of input.selectedNodeIds ?? []) {
    if (nodeId) nodeIds.add(nodeId);
  }

  if (input.focusedNodeId) nodeIds.add(input.focusedNodeId);

  return [...nodeIds];
}

async function prepareAgentVisualStableSourceNodes(input: {
  nodes: WorkflowCanvasNode[];
  nodeIds: string[];
}): Promise<{ nodes: WorkflowCanvasNode[]; attempted: boolean; changed: boolean; preparedNodeIds: string[]; failedNodeIds: string[] }> {
  if (input.nodeIds.length === 0) {
    return { nodes: input.nodes, attempted: false, changed: false, preparedNodeIds: [], failedNodeIds: [] };
  }

  const nodesById = new Map(input.nodes.map((node) => [node.id, node]));
  const preparedNodeIds: string[] = [];
  const failedNodeIds: string[] = [];
  let attempted = false;
  let changed = false;

  for (const nodeId of input.nodeIds) {
    const node = nodesById.get(nodeId);
    if (!node || node.data.kind !== "image") continue;

    const currentImageUrl = resolveAgentUsableImage(node)?.imageUrl;
    if (isStableImageQuestionContextUrl(currentImageUrl)) {
      preparedNodeIds.push(node.id);
      continue;
    }

    attempted = true;
    try {
      const resolution = await ensureWorkflowImageStableSourceUrl(node);
      if (!isStableImageQuestionContextUrl(resolution.imageUrl)) {
        failedNodeIds.push(node.id);
        continue;
      }

      preparedNodeIds.push(node.id);
      if (resolution.changed) {
        changed = true;
        nodesById.set(node.id, applyWorkflowImageStableSourceToNode(node, resolution));
      }
    } catch {
      failedNodeIds.push(node.id);
    }
  }

  return {
    nodes: changed ? input.nodes.map((node) => nodesById.get(node.id) ?? node) : input.nodes,
    attempted,
    changed,
    preparedNodeIds,
    failedNodeIds,
  };
}

function shouldPrepareImageQuestionStableSource(input: {
  decision: ReturnType<typeof decideVisualTaskRoute>;
  taskSwitchingDecision: VisualTaskSwitchingDecision;
}) {
  return input.decision.route === "image_question" || input.taskSwitchingDecision.explicitIntent === "image_question";
}

function classifyImageQuestionStableSourceFailure(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("large") || message.includes("oversize") || message.includes("too big")) {
    return "stable_source_too_large";
  }
  if (message.includes("fetch") || message.includes("read") || message.includes("unavailable")) {
    return "stable_source_unavailable";
  }
  return "stable_source_failed";
}

async function prepareImageQuestionStableSourceContext(input: {
  nodes: WorkflowCanvasNode[];
  contextPack: VisualTaskContextPack;
  selectedNodeIds?: string[];
  focusedNodeId?: string | null;
}): Promise<{ nodes: WorkflowCanvasNode[]; preparation: ImageQuestionStableSourcePreparation }> {
  const nodeIds = getImageQuestionStableSourceNodeIds({
    contextPack: input.contextPack,
    selectedNodeIds: input.selectedNodeIds,
    focusedNodeId: input.focusedNodeId,
  });
  if (nodeIds.length === 0) {
    return {
      nodes: input.nodes,
      preparation: { attempted: false, succeeded: countReadableImageQuestionContextImages(input.contextPack) > 0 },
    };
  }

  let attempted = false;
  let succeeded = false;
  let changed = false;
  let failureReason: string | undefined;
  const nodesById = new Map(input.nodes.map((node) => [node.id, node]));

  for (const nodeId of nodeIds) {
    const node = nodesById.get(nodeId);
    if (!node || node.data.kind !== "image") continue;

    const currentImageUrl = resolveAgentUsableImage(node)?.imageUrl;
    if (isStableImageQuestionContextUrl(currentImageUrl)) {
      succeeded = true;
      continue;
    }

    attempted = true;
    try {
      const resolution = await ensureWorkflowImageStableSourceUrl(node);
      if (!isStableImageQuestionContextUrl(resolution.imageUrl)) {
        failureReason = failureReason ?? "stable_source_unavailable";
        continue;
      }
      succeeded = true;
      if (resolution.changed) {
        changed = true;
        nodesById.set(node.id, applyWorkflowImageStableSourceToNode(node, resolution));
      }
    } catch (error) {
      failureReason = failureReason ?? classifyImageQuestionStableSourceFailure(error);
    }
  }

  return {
    nodes: changed ? input.nodes.map((node) => nodesById.get(node.id) ?? node) : input.nodes,
    preparation: {
      attempted,
      succeeded,
      failureReason: succeeded ? undefined : failureReason,
    },
  };
}

function withImageQuestionStableSourceDiagnostics(
  contextPack: VisualTaskContextPack,
  preparation: ImageQuestionStableSourcePreparation
): VisualTaskContextPack {
  const readableImageCount = countReadableImageQuestionContextImages(contextPack);
  return {
    ...contextPack,
    imageQuestionStableSource: {
      attempted: preparation.attempted,
      succeeded: preparation.succeeded || readableImageCount > 0,
      selectedImageCount: contextPack.selectedImages.length,
      readableImageCount,
      contextHasImageUrl: readableImageCount > 0,
      ...(preparation.failureReason && readableImageCount === 0 ? { failureReason: preparation.failureReason } : {}),
    },
  };
}

function buildVisualBriefContinuationPlannerMessage(input: {
  userMessage: string;
  metadata: Pick<WorkflowVisualBriefMetadata, "originalUserMessage" | "finalImagePrompt">;
}) {
  return [
    "这是用户要求基于上一轮 VisualBrief 任务继续出图，不是修改上一版成图，也不是把上一版成图当作 edit_target。",
    "请复用上一轮保存的原始参考图、参考图角色分工、产品保护约束和 finalImagePrompt，生成新的结果。",
    `上一轮用户原始需求：${input.metadata.originalUserMessage}`,
    `上一轮 finalImagePrompt：${input.metadata.finalImagePrompt}`,
    `本轮用户要求：${input.userMessage}`,
    "本轮参考图顺序仍然使用上一轮原始参考图的顺序：图1、图2、图3依次对应 sourceReferenceNodeIds。用户在本轮自然语言中要求的每一张图都应作为独立出图任务，不要合并成拼图或联系表。",
  ].join("\n\n");
}

function getRecentUserRequirementContext(messages: AgentMessage[]) {
  return [...messages]
    .reverse()
    .find((message) => {
      if (message.role !== "user") return false;
      const content = message.content.trim();
      if (!content) return false;
      return !isVisualBriefCorrectionRequest(content) || Boolean(message.attachments?.length);
    })?.content.trim();
}

function buildNewVisualBriefPlannerMessage(input: {
  userMessage: string;
  messages: AgentMessage[];
}) {
  if (!mentionsPreviousVisualBriefTask(input.userMessage)) return undefined;

  const previousRequirement = getRecentUserRequirementContext(input.messages);
  if (!previousRequirement) return undefined;

  return [
    "这是用户本轮明确引用的新参考图组，请把本轮图1/图2/图3作为新的 VisualBrief 任务参考图，不要从旧 VisualBrief 结果里猜目标图组。",
    "如果本轮用户说“刚才/最后的要求”，请优先指代下面这条最近的用户需求上下文；但参考图顺序必须使用本轮引用图片的顺序。",
    `最近用户需求上下文：${previousRequirement}`,
    `本轮用户要求：${input.userMessage}`,
  ].join("\n\n");
}

async function resolveVisualBriefReferenceImages(input: {
  references: Array<{ nodeId: string; label?: string; imageUrl?: string }>;
  nodes: WorkflowCanvasNode[];
  resolveModelImageUrl?: (url: string) => Promise<string> | string;
}): Promise<VisualBriefReferenceImage[]> {
  const nodesById = new Map(input.nodes.map((node) => [node.id, node]));
  const referenceImages: VisualBriefReferenceImage[] = [];

  for (const [index, reference] of input.references.entries()) {
    const node = nodesById.get(reference.nodeId);
    if (!node || node.data.kind !== "image") {
      throw new Error(`找不到可用于 Visual Brief 的参考图节点：${reference.label || reference.nodeId}`);
    }

    const usableImage = resolveAgentUsableImage(node);
    const rawImageUrl = reference.imageUrl || usableImage?.imageUrl;
    if (!rawImageUrl) {
      throw new Error(`参考图 ${index + 1} 没有可读取的图片结果。`);
    }

    const imageUrl = input.resolveModelImageUrl
      ? await Promise.resolve(input.resolveModelImageUrl(rawImageUrl))
      : rawImageUrl;
    if (isBlobImageUrl(imageUrl)) {
      throw new Error(`参考图 ${index + 1} 仍是 blob: URL，无法交给服务端 Planner 读取。`);
    }

    referenceImages.push({
      nodeId: node.id,
      order: index + 1,
      label: reference.label || `图${index + 1}`,
      imageUrl,
    });
  }

  return referenceImages;
}

async function buildVisualBriefReferenceImages(input: {
  userMessage: string;
  userMessageId: string;
  attachments?: AgentMessageAttachment[];
  selectedNodeIds?: string[];
  focusedNodeId?: string | null;
  nodes: WorkflowCanvasNode[];
  messages: AgentMessage[];
  resolveModelImageUrl?: (url: string) => Promise<string> | string;
}): Promise<{
  referenceImages: VisualBriefReferenceImage[];
  plannerMessage?: string;
  visualBriefCorrection?: {
    targetNodeId: string;
    userFeedback: string;
  };
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
  visualBriefTaskMode?: VisualBriefTaskTargetMode;
  visualBriefTaskBaseId?: string;
  visualBriefTaskCorrectionOfNodeId?: string;
  imageGenerationSettings?: AgentImageGenerationSettings;
  clarifyingQuestion?: string;
}> {
  const imageAttachments = getImageAttachments(input.attachments);
  const attachmentNodes = imageAttachments
    .map((attachment) => input.nodes.find((node) => node.id === getAgentAttachmentNodeId(attachment)))
    .filter((node): node is WorkflowCanvasNode => Boolean(node));
  const hasNewReferenceImages =
    imageAttachments.length > 0 && attachmentNodes.some((node) => !hasUsableVisualBriefMetadata(node));
  const recentTaskRefs = collectVisualBriefTaskRefs(input.messages);
  const targetResolution = resolveVisualBriefTaskTarget({
    userMessage: input.userMessage,
    hasNewReferenceImages,
    selectedNodeIds: input.selectedNodeIds,
    focusedNodeId: input.focusedNodeId,
    nodes: input.nodes,
    recentTaskRefs,
  });
  const currentImageDeltaReferenceNodes = isCurrentImageDeltaRequest(input.userMessage)
    ? getUniqueImageNodesById(input.nodes, [
        ...(input.selectedNodeIds ?? []),
        input.focusedNodeId,
        ...imageAttachments.map((attachment) => attachment.id),
      ])
    : [];

  if (currentImageDeltaReferenceNodes.length > 0) {
    const targetNode = currentImageDeltaReferenceNodes[0];
    const metadata = getVisualBriefMetadata(targetNode);
    const targetTask =
      recentTaskRefs.find(
        (taskRef) => taskRef.generatedNodeIds.includes(targetNode.id) || taskRef.primaryGeneratedNodeId === targetNode.id
      ) ?? recentTaskRefs.find((taskRef) => taskRef.taskId === metadata?.taskId);
    const referenceImages = await resolveVisualBriefReferenceImages({
      references: [
        {
          nodeId: targetNode.id,
          label: "Image 1",
        },
      ],
      nodes: input.nodes,
      resolveModelImageUrl: input.resolveModelImageUrl,
    }).catch(() => []);
    const baseTaskId = targetTask?.taskId ?? metadata?.taskId;

    return {
      referenceImages,
      visualBriefTask: {
        taskId: `visual_brief_task_${Date.now()}_${crypto.randomUUID()}`,
        ...(baseTaskId ? { parentTaskId: baseTaskId } : {}),
        intent: "visual_brief_continuation",
      },
      visualBriefTaskMode: "task_continuation",
      visualBriefTaskBaseId: baseTaskId,
      imageGenerationSettings:
        targetTask?.imageGenerationSettings ?? getImageGenerationSettingsFromNode(targetNode),
    };
  }

  if (targetResolution.mode === "ask_clarify") {
    return {
      referenceImages: [],
      clarifyingQuestion: "我找到了多组 Visual Brief 出图任务，但这次没法稳定判断你要重做哪一组。请选中目标结果，或说“按选中的这张修正”。",
    };
  }

  if (targetResolution.mode === "task_continuation" || targetResolution.mode === "task_correction") {
    const nodesById = new Map(input.nodes.map((node) => [node.id, node]));
    const targetNode = targetResolution.targetNodeId ? nodesById.get(targetResolution.targetNodeId) : undefined;
    const metadata = getVisualBriefMetadata(targetNode);
    const targetTask = targetResolution.targetTask;
    const sourceNodeIds = Array.from(
      new Set(
        (targetTask?.sourceReferenceNodeIds.length
          ? targetTask.sourceReferenceNodeIds
          : metadata?.sourceReferenceNodeIds ?? []
        ).filter((nodeId) => nodeId !== targetResolution.targetNodeId)
      )
    );

    if (sourceNodeIds.length > 0) {
      const referenceImages = await resolveVisualBriefReferenceImages({
        references: sourceNodeIds.map((nodeId, index) => ({
          nodeId,
          label: `图${index + 1}`,
        })),
        nodes: input.nodes,
        resolveModelImageUrl: input.resolveModelImageUrl,
      }).catch(() => null);

      if (referenceImages?.length) {
        const baseTaskId = targetTask?.taskId ?? metadata?.taskId;
        const visualBriefTask: WorkflowAgentVisualBriefTaskInput = {
          taskId: `visual_brief_task_${Date.now()}_${crypto.randomUUID()}`,
          ...(baseTaskId ? { parentTaskId: baseTaskId } : {}),
          intent:
            targetResolution.mode === "task_correction"
              ? "visual_brief_correction"
              : "visual_brief_continuation",
        };
        const inheritedSettings =
          targetTask?.imageGenerationSettings || (targetNode ? getImageGenerationSettingsFromNode(targetNode) : undefined);
        const imageGenerationSettings = inheritedSettings;

        if (targetResolution.mode === "task_correction" && targetNode && metadata?.sourceReferenceNodeIds.length) {
          return {
            referenceImages,
            visualBriefCorrection: {
              targetNodeId: targetNode.id,
              userFeedback: input.userMessage,
            },
            visualBriefTask,
            visualBriefTaskMode: targetResolution.mode,
            visualBriefTaskBaseId: baseTaskId,
            visualBriefTaskCorrectionOfNodeId: targetNode.id,
            ...(imageGenerationSettings && Object.keys(imageGenerationSettings).length > 0 ? { imageGenerationSettings } : {}),
          };
        }

        return {
          referenceImages,
          plannerMessage: buildVisualBriefContinuationPlannerMessage({
            userMessage: input.userMessage,
            metadata: {
              originalUserMessage:
                targetTask?.originalUserMessage ?? metadata?.originalUserMessage ?? input.userMessage,
              finalImagePrompt:
                targetTask?.finalImagePrompt ?? metadata?.finalImagePrompt ?? "",
            },
          }),
          visualBriefTask,
          visualBriefTaskMode: targetResolution.mode,
          visualBriefTaskBaseId: baseTaskId,
          ...(imageGenerationSettings && Object.keys(imageGenerationSettings).length > 0 ? { imageGenerationSettings } : {}),
        };
      }
    }
  }

  if (
    targetResolution.mode === "fallback" &&
    targetResolution.targetNodeId &&
    (isVisualBriefContinuationRequest(input.userMessage) || isVisualBriefCorrectionRequest(input.userMessage))
  ) {
    const nodesById = new Map(input.nodes.map((node) => [node.id, node]));
    const targetNode = nodesById.get(targetResolution.targetNodeId);
    const metadata = getVisualBriefMetadata(targetNode);

    if (targetNode && metadata?.sourceReferenceNodeIds.length) {
      const sourceNodeIds = Array.from(new Set(metadata.sourceReferenceNodeIds.filter((nodeId) => nodeId !== targetNode.id)));
      const referenceImages = await resolveVisualBriefReferenceImages({
        references: sourceNodeIds.map((nodeId, index) => ({
          nodeId,
          label: `图${index + 1}`,
        })),
        nodes: input.nodes,
        resolveModelImageUrl: input.resolveModelImageUrl,
      }).catch(() => null);

      if (referenceImages?.length) {
        const baseTaskId = metadata.taskId;
        const visualBriefTask: WorkflowAgentVisualBriefTaskInput = {
          taskId: `visual_brief_task_${Date.now()}_${crypto.randomUUID()}`,
          ...(baseTaskId ? { parentTaskId: baseTaskId } : {}),
          intent: isVisualBriefCorrectionRequest(input.userMessage)
            ? "visual_brief_correction"
            : "visual_brief_continuation",
        };

        if (isVisualBriefCorrectionRequest(input.userMessage)) {
          return {
            referenceImages,
            visualBriefCorrection: {
              targetNodeId: targetNode.id,
              userFeedback: input.userMessage,
            },
            visualBriefTask,
            visualBriefTaskMode: "task_correction",
            visualBriefTaskBaseId: baseTaskId,
            visualBriefTaskCorrectionOfNodeId: targetNode.id,
            imageGenerationSettings: getImageGenerationSettingsFromNode(targetNode),
          };
        }

        return {
          referenceImages,
          plannerMessage: buildVisualBriefContinuationPlannerMessage({
            userMessage: input.userMessage,
            metadata,
          }),
          visualBriefTask,
          visualBriefTaskMode: "task_continuation",
          visualBriefTaskBaseId: baseTaskId,
          imageGenerationSettings: getImageGenerationSettingsFromNode(targetNode),
        };
      }
    }
  }

  if (imageAttachments.length === 0) return { referenceImages: [] };

  const plannerMessage =
    explicitlyUsesCurrentReferenceImages(input.userMessage) || mentionsPreviousVisualBriefTask(input.userMessage)
      ? buildNewVisualBriefPlannerMessage({
          userMessage: input.userMessage,
          messages: input.messages,
        })
      : undefined;

  return {
    referenceImages: await resolveVisualBriefReferenceImages({
      references: imageAttachments.map((attachment, index) => ({
        nodeId: getAgentAttachmentNodeId(attachment),
        label: `图${index + 1}`,
        imageUrl: attachment.imageUrl,
      })),
      nodes: input.nodes,
      resolveModelImageUrl: input.resolveModelImageUrl,
    }),
    ...(plannerMessage ? { plannerMessage } : {}),
    visualBriefTask: {
      taskId: `visual_brief_task_${Date.now()}_${crypto.randomUUID()}`,
      intent: "visual_brief_generate",
    },
    visualBriefTaskMode: "new_visual_brief",
  };
}

type VisualBriefReferenceImageBuildResult = Awaited<ReturnType<typeof buildVisualBriefReferenceImages>>;

function hasVisualTaskContextPackImages(contextPack: VisualTaskContextPack) {
  return (
    contextPack.currentImageCandidates.length > 0 ||
    contextPack.messageImages.length > 0 ||
    contextPack.selectedImages.length > 0
  );
}

function hasVisualTaskContextPackSourceReferences(contextPack: VisualTaskContextPack) {
  return (
    contextPack.recentVisualBriefTasks.some((task) => task.sourceReferenceNodeIds.length > 0) ||
    contextPack.currentImageCandidates.some(
      (candidate) => (candidate.visualBriefSummary?.sourceReferenceNodeIds?.length ?? 0) > 0
    ) ||
    contextPack.selectedImages.some((candidate) => (candidate.visualBriefSummary?.sourceReferenceNodeIds?.length ?? 0) > 0)
  );
}

function pruneVisualTaskContextPackForSwitching(
  contextPack: VisualTaskContextPack,
  decision: VisualTaskSwitchingDecision
): VisualTaskContextPack {
  if (isExplicitNewTextToImageDecision(decision)) {
    return {
      ...contextPack,
      messageImages: [],
      selectedImages: [],
      currentImageCandidates: [],
      recentVisualBriefTasks: [],
    };
  }

  if (decision.explicitIntent === "normal_chat") {
    const hasExplicitMessageImages = contextPack.messageImages.length > 0;
    return {
      ...contextPack,
      messageImages: hasExplicitMessageImages ? contextPack.messageImages : [],
      selectedImages: hasExplicitMessageImages ? contextPack.selectedImages : [],
      currentImageCandidates: hasExplicitMessageImages ? contextPack.currentImageCandidates : [],
      recentVisualBriefTasks: [],
    };
  }

  if (decision.explicitIntent === "image_question") {
    return {
      ...contextPack,
      currentImageCandidates: contextPack.currentImageCandidates.filter(
        (candidate) => candidate.source === "message_chip" || candidate.source === "selected_node"
      ),
      recentVisualBriefTasks: [],
    };
  }

  if (decision.explicitIntent === "image_question_to_generation") {
    return {
      ...contextPack,
      recentVisualBriefTasks: [],
    };
  }

  if (decision.explicitIntent === "current_image_delta" || decision.explicitIntent === "clarification_needed") {
    return {
      ...contextPack,
      currentImageCandidates: contextPack.currentImageCandidates.filter(
        (candidate) => candidate.source === "message_chip" || candidate.source === "selected_node"
      ),
      recentVisualBriefTasks: decision.shouldUseHistoricalVisualContext ? contextPack.recentVisualBriefTasks : [],
    };
  }

  if (decision.shouldIgnoreHistoricalVisualContext) {
    return {
      ...contextPack,
      currentImageCandidates: contextPack.currentImageCandidates.filter(
        (candidate) => candidate.source === "message_chip" || candidate.source === "selected_node"
      ),
      recentVisualBriefTasks: [],
    };
  }

  return contextPack;
}

function shouldSkipVisualBriefReferenceResolutionForRoute(
  decision: ReturnType<typeof decideVisualTaskRoute>,
  taskSwitchingDecision: VisualTaskSwitchingDecision
) {
  if (isExplicitNewTextToImageDecision(taskSwitchingDecision)) return true;
  if (
    taskSwitchingDecision.explicitIntent === "normal_chat" ||
    taskSwitchingDecision.explicitIntent === "image_question" ||
    taskSwitchingDecision.explicitIntent === "image_question_to_generation"
  ) {
    return true;
  }
  if (decision.route === "image_question") return true;
  return (
    decision.route === "normal_chat" &&
    decision.diagnostic?.inputSummary.hasNormalChatIntent === true &&
    !decision.shouldRunImageGeneration &&
    !decision.requiresImages
  );
}

function shouldSendVisualExecutionOptionsForRoute(
  decision: ReturnType<typeof decideVisualTaskRoute>,
  taskSwitchingDecision: VisualTaskSwitchingDecision
) {
  if (taskSwitchingDecision.explicitIntent === "normal_chat" || taskSwitchingDecision.explicitIntent === "image_question") {
    return false;
  }
  return decision.route !== "normal_chat" && decision.route !== "image_question";
}

function mergeAgentImageGenerationSettings(input: {
  composerSettings?: AgentImageGenerationSettings;
  contextSettings?: AgentImageGenerationSettings;
}): AgentImageGenerationSettings | undefined {
  if (!input.composerSettings && !input.contextSettings) return undefined;

  const merged: AgentImageGenerationSettings = {
    ...(input.composerSettings ?? {}),
    ...(input.contextSettings ?? {}),
  };
  // Legacy multiplier values may still exist in persisted nodes or older
  // conversations. They are image-node compatibility data, never Agent batch
  // cardinality, so do not forward them into Brain/planner context.
  delete merged.multiplier;
  const composerModel = input.composerSettings?.model?.trim();
  if (composerModel) {
    merged.model = composerModel;
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

function hasRecentSuccessfulImageQuestionContext(messages: AgentMessage[]) {
  return messages.some(
    (message) =>
      message.imageQuestionContext?.type === "image_question" &&
      message.imageQuestionContext.status === "success" &&
      message.imageQuestionContext.hasReadableImage
  );
}

function clampUniversalDetailImageCount(value: unknown) {
  const count = typeof value === "number" ? value : Number(String(value ?? "").replace(/[^\d]/g, ""));
  if (!Number.isFinite(count)) return UNIVERSAL_DETAIL_PAGE_DEFAULT_COUNT;
  return Math.min(Math.max(Math.floor(count), 1), UNIVERSAL_DETAIL_PAGE_MAX_COUNT);
}

function normalizeUniversalDetailResolution(value: string): WorkflowImageParams["resolution"] | null {
  const normalized = value.trim().toLowerCase();
  return UNIVERSAL_DETAIL_PAGE_RESOLUTIONS.includes(normalized as WorkflowImageParams["resolution"])
    ? (normalized as WorkflowImageParams["resolution"])
    : null;
}

function parseUniversalDetailRatio(value: string) {
  const normalized = value.trim();
  return UNIVERSAL_DETAIL_PAGE_RATIOS.includes(normalized) ? normalized : "";
}

function createUniversalDetailSessionView(session: UniversalDetailPageSession | null): AgentSkillSessionView | null {
  if (!session) return null;

  switch (session.step) {
    case "selling_points_choice":
      return {
        id: session.id,
        title: "通用一键详情页",
        prompt: "商品卖点是否已经有明确内容？",
        choices: [
          { label: "有卖点", value: "有" },
          { label: "无，自动提炼", value: "无" },
        ],
      };
    case "style_choice":
      return {
        id: session.id,
        title: "通用一键详情页",
        prompt: "是否有设计风格要求？",
        choices: [
          { label: "有风格要求", value: "有" },
          { label: "无，自动推荐", value: "无" },
        ],
      };
    case "ratio_choice":
      return {
        id: session.id,
        title: "通用一键详情页",
        prompt: "选择详情页图片比例。",
        choices: UNIVERSAL_DETAIL_PAGE_RATIOS.map((ratio) => ({ label: ratio, value: ratio })),
      };
    case "count_choice":
      return {
        id: session.id,
        title: "通用一键详情页",
        prompt: "选择需要生成的详情页图片数量。",
        choices: Array.from({ length: UNIVERSAL_DETAIL_PAGE_MAX_COUNT }, (_, index) => {
          const count = index + 1;
          return { label: `${count} 张`, value: String(count) };
        }),
      };
    case "resolution_choice":
      return {
        id: session.id,
        title: "通用一键详情页",
        prompt: "选择图片分辨率。",
        choices: UNIVERSAL_DETAIL_PAGE_RESOLUTIONS.map((resolution) => ({
          label: resolution.toUpperCase(),
          value: resolution,
        })),
      };
    case "final_confirm":
      return {
        id: session.id,
        title: "通用一键详情页",
        prompt: "确认后会自动在画布生成节点并开始出图。",
        choices: [
          { label: "确认生成", value: "确认生成" },
          { label: "取消", value: "取消" },
        ],
      };
    default:
      return null;
  }
}

function formatUniversalDetailSummary(session: UniversalDetailPageSession) {
  return [
    "详情页生成需求确认",
    "",
    `引用图片数量：${session.imageReferences.length}`,
    `商品卖点：${session.sellingPointsMode === "user" ? session.sellingPoints : "由内置一键详情提示词自动处理"}`,
    `设计风格：${session.designStyleMode === "user" ? session.designStyle : "由内置一键详情提示词自动适配"}`,
    `图片比例：${session.aspectRatio}`,
    `图片数量：${session.imageCount} 张`,
    `图片分辨率：${session.resolution.toUpperCase()}`,
    "",
    "确认后我会在画布中生成详情页工作流，并自动开始逐屏出图，最后拼接成长图。",
  ].join("\n");
}

function updateGeneratedNodeSnapshot(
  nodes: WorkflowCanvasNode[],
  nodeId: string,
  result: AgentToolExecutionResult | void
) {
  if (!result?.generatedImageUrl) return nodes;

  return nodes.map((node) => {
    if (node.id !== nodeId || node.data.kind !== "image") return node;
    const params = node.data.params as WorkflowImageParams;

    return {
      ...node,
      data: {
        ...node.data,
        status: "success" as const,
        params: {
          ...params,
          sourceImageUrl: result.generatedImageUrl,
          sourceImageName: `${node.data.title} 结果`,
          sourceImageArtifactId: result.artifactIds?.[0],
        } satisfies WorkflowImageParams,
      },
    };
  });
}

function parseResponse(payload: unknown): WorkflowAgentRunResponse {
  if (!payload || typeof payload !== "object") {
    throw new Error("Invalid workflow agent response");
  }

  const candidate = payload as Partial<WorkflowAgentRunResponse> & { error?: unknown };
  if (typeof candidate.error === "string") {
    throw new Error(candidate.error);
  }
  if (
    !candidate.run ||
    !candidate.assistantMessage ||
    !candidate.plan ||
    !Array.isArray(candidate.patches) ||
    !Array.isArray(candidate.toolCalls)
  ) {
    throw new Error("Workflow agent response is missing required fields");
  }

  return candidate as WorkflowAgentRunResponse;
}

function buildAssistantVisualBriefTaskRefs(input: {
  assistantMessageId: string;
  runId: string;
  userMessageId: string;
  requestMessage: string;
  patches: AgentPatch[];
  toolCalls: AgentToolCall[];
  visualBriefTask?: WorkflowAgentVisualBriefTaskInput;
  visualBriefTaskBaseId?: string;
  visualBriefTaskCorrectionOfNodeId?: string;
  imageGenerationSettings?: AgentImageGenerationSettings;
}): VisualBriefTaskRef[] {
  if (!input.visualBriefTask) return [];

  const createNodePatch = input.patches.find(
    (patch): patch is Extract<AgentPatch, { op: "create_node" }> =>
      patch.op === "create_node" &&
      patch.nodeKind === "image" &&
      patch.node.visualBrief?.taskId === input.visualBriefTask?.taskId
  );
  const visualBrief = createNodePatch?.node.visualBrief;
  if (!createNodePatch || !visualBrief?.finalImagePrompt?.trim()) return [];

  const willRunImageGeneration = input.toolCalls.some(
    (toolCall) => toolCall.name === "run_image_generation" && toolCall.arguments.nodeId === createNodePatch.nodeId
  );

  return [
    {
      taskId: input.visualBriefTask.taskId,
      runId: input.runId,
      userMessageId: input.userMessageId,
      assistantMessageId: input.assistantMessageId,
      intent: input.visualBriefTask.intent,
      status: willRunImageGeneration ? "running" : "scheduled",
      originalUserMessage: visualBrief.originalUserMessage || input.requestMessage,
      finalImagePrompt: visualBrief.finalImagePrompt,
      sourceReferenceNodeIds: visualBrief.sourceReferenceNodeIds,
      generatedNodeIds: [createNodePatch.nodeId],
      primaryGeneratedNodeId: createNodePatch.nodeId,
      ...(input.visualBriefTaskBaseId || input.visualBriefTask.parentTaskId
        ? { baseTaskId: input.visualBriefTaskBaseId ?? input.visualBriefTask.parentTaskId }
        : {}),
      ...(input.visualBriefTaskCorrectionOfNodeId || visualBrief.correction?.correctionOf
        ? { correctionOfNodeId: input.visualBriefTaskCorrectionOfNodeId ?? visualBrief.correction?.correctionOf }
        : {}),
      ...(input.imageGenerationSettings ? { imageGenerationSettings: input.imageGenerationSettings } : {}),
      createdAt: visualBrief.createdAt || new Date().toISOString(),
    },
  ];
}

function withVisualBriefTaskRefs(message: AgentMessage, taskRefs: VisualBriefTaskRef[]): AgentMessage {
  if (taskRefs.length === 0) return message;

  return {
    ...message,
    visualBriefTaskRefs: [...(message.visualBriefTaskRefs ?? []), ...taskRefs],
  };
}

function getNodeTitle(nodes: WorkflowCanvasNode[], nodeId: string) {
  const node = nodes.find((item) => item.id === nodeId);
  if (!node) return undefined;
  return node.data.title || (node.data.kind === "image" ? "Image 节点" : "Text 节点");
}

function upsertToolCallStep(
  steps: AgentRunStep[],
  toolCall: AgentToolCall,
  status: AgentRunStep["status"],
  options?: {
    detail?: string;
    error?: unknown;
    startedAt?: string;
    completedAt?: string;
    availableNodes?: WorkflowCanvasNode[];
  }
) {
  const stepId = `agent_tool_step_${toolCall.id}`;
  const existingStep = steps.find((step) => step.id === stepId || step.stepId === stepId);
  const formattedError = options?.error ? formatAgentToolError(options.error) : null;
  const startedAt = options?.startedAt ?? existingStep?.startedAt;
  const completedAt = options?.completedAt ?? (status === "completed" || status === "failed" || status === "skipped" ? new Date().toISOString() : undefined);
  const targetNodeTitle = options?.availableNodes ? getNodeTitle(options.availableNodes, toolCall.arguments.nodeId) : existingStep?.targetNodeTitle;
  const displayName = formatToolCallDisplayName(toolCall);
  const targetDetail = targetNodeTitle ? `目标：${targetNodeTitle}` : `目标节点：${toolCall.arguments.nodeId}`;
  const statusDetail =
    options?.detail ??
    (status === "pending"
      ? "等待调用现有工作流能力。"
      : status === "running"
        ? `正在调用${displayName}。`
        : status === "completed"
          ? `${displayName}已完成。`
          : formattedError
            ? formattedError.message
            : `${displayName}执行失败。`);
  const nextStep: AgentRunStep = {
    id: stepId,
    stepId,
    kind: "tool_call",
    title: displayName,
    detail: [targetDetail, statusDetail].filter(Boolean).join(" · "),
    description: statusDetail,
    status,
    actionType: "tool_call",
    startedAt,
    completedAt,
    durationMs: calculateDurationMs(startedAt, completedAt),
    toolName: toolCall.name,
    displayName,
    targetNodeId: toolCall.arguments.nodeId,
    targetNodeTitle,
    error: formattedError?.message,
    errorCode: formattedError?.code,
    errorMessage: formattedError?.message,
    retryable: formattedError?.retryable,
    input: {
      toolName: toolCall.name,
      targetNodeId: toolCall.arguments.nodeId,
    },
    toolCalls: [toolCall],
  };

  const index = steps.findIndex((step) => step.id === stepId || step.stepId === stepId);
  if (index === -1) {
    return [...steps, nextStep];
  }

  return steps.map((step) => (step.id === stepId || step.stepId === stepId ? nextStep : step));
}

function getPatchTargetNodeId(patch: AgentPatch) {
  if ("nodeId" in patch && typeof patch.nodeId === "string") return patch.nodeId;
  if ("targetNodeId" in patch && typeof patch.targetNodeId === "string") return patch.targetNodeId;
  return undefined;
}

function resolveStepDisplayFields(step: AgentRunStep, nodes: WorkflowCanvasNode[]) {
  const primaryToolCall = step.toolCalls?.[0];
  if (primaryToolCall) {
    return {
      toolName: primaryToolCall.name,
      displayName: formatToolCallDisplayName(primaryToolCall),
      targetNodeId: primaryToolCall.arguments.nodeId,
      targetNodeTitle: getNodeTitle(nodes, primaryToolCall.arguments.nodeId),
    };
  }

  const primaryPatch = step.patches?.[0];
  if (primaryPatch) {
    const targetNodeId = getPatchTargetNodeId(primaryPatch);
    return {
      toolName: primaryPatch.op,
      displayName: formatAgentToolName(primaryPatch.op),
      targetNodeId,
      targetNodeTitle: targetNodeId ? getNodeTitle(nodes, targetNodeId) : undefined,
    };
  }

  return {};
}

function collectImageArtifactIds(node: WorkflowCanvasNode) {
  return (node.data.outputs ?? [])
    .flatMap((output) => (output.kind === "image" ? output.artifactIds : []))
    .filter((artifactId, index, list) => list.indexOf(artifactId) === index);
}

function deriveToolResult(toolCall: AgentToolCall, node: WorkflowCanvasNode | undefined): AgentToolExecutionResult {
  if (!node) {
    throw new Error(`找不到节点 ${toolCall.arguments.nodeId}`);
  }

  if (toolCall.name === "run_visual_reverse") {
    if (node.data.kind !== "text") {
      throw new Error("视觉反推的目标节点必须是 text 节点");
    }

    const prompt =
      typeof node.data.params === "object" && node.data.params && "prompt" in node.data.params
        ? String(node.data.params.prompt ?? "").trim()
        : "";
    if (!prompt) {
      throw new Error("视觉反推没有写回可用的 prompt");
    }

    return {
      nodeId: node.id,
      status: "success",
      prompt,
      artifactIds: (node.data.outputs ?? []).flatMap((output) => output.artifactIds),
    };
  }

  if (node.data.kind !== "image") {
    throw new Error("图片生成的目标节点必须是 image 节点");
  }

  const artifactIds = collectImageArtifactIds(node);
  const generatedImageUrl =
    typeof node.data.params === "object" && node.data.params && "sourceImageUrl" in node.data.params
      ? typeof node.data.params.sourceImageUrl === "string"
        ? node.data.params.sourceImageUrl
        : undefined
      : undefined;

  if (artifactIds.length === 0 && !generatedImageUrl) {
    throw new Error("图片生成没有回写可用结果");
  }

  return {
    nodeId: node.id,
    status: "success",
    artifactIds,
    generatedImageUrl,
    generatedCount: artifactIds.length || (generatedImageUrl ? 1 : 0),
    generatedNodeIds: [node.id],
  };
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    return structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

function sanitizeSnapshotValue(value: unknown): unknown {
  if (typeof value === "string") {
    if (value.startsWith("data:image/") && value.length > LARGE_DATA_URL_THRESHOLD) {
      return "[snapshot-omitted-data-url]";
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSnapshotValue(item));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, sanitizeSnapshotValue(item)])
    );
  }

  return value;
}

function cloneSnapshotNodes(nodes: WorkflowCanvasNode[]) {
  return sanitizeSnapshotValue(deepClone(nodes)) as WorkflowCanvasNode[];
}

function cloneSnapshotEdges(edges: WorkflowCanvasEdge[]) {
  return sanitizeSnapshotValue(deepClone(edges)) as WorkflowCanvasEdge[];
}

function cloneViewport(viewport: Viewport | undefined) {
  if (!viewport) return undefined;
  return {
    x: viewport.x,
    y: viewport.y,
    zoom: viewport.zoom,
  } satisfies Viewport;
}

function syncSelectionState(
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection?: CanvasSelectionState
) {
  if (!selection) {
    return { nodes, edges };
  }

  const selectedNodeIds = new Set(selection.selectedNodeIds ?? []);
  const selectedEdgeIds = new Set(selection.selectedEdgeIds ?? []);

  return {
    nodes: nodes.map((node) => ({
      ...node,
      selected: selectedNodeIds.has(node.id),
    })),
    edges: edges.map((edge) => ({
      ...edge,
      selected: selectedEdgeIds.has(edge.id),
    })),
  };
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
}

function hashString(input: string) {
  let hash = 5381;
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 33) ^ input.charCodeAt(index);
  }

  return (hash >>> 0).toString(36);
}

function normalizeNodeForHash(node: WorkflowCanvasNode) {
  return {
    id: node.id,
    type: node.type,
    parentId: node.parentId ?? null,
    position: {
      x: node.position.x,
      y: node.position.y,
    },
    width: node.width ?? null,
    height: node.height ?? null,
    hidden: Boolean(node.hidden),
    zIndex: node.zIndex ?? null,
    data: sanitizeSnapshotValue(node.data),
  };
}

function normalizeEdgeForHash(edge: WorkflowCanvasEdge) {
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
    type: edge.type ?? null,
    animated: Boolean(edge.animated),
    hidden: Boolean(edge.hidden),
    data: sanitizeSnapshotValue(edge.data ?? null),
  };
}

function computeCanvasHash(nodes: WorkflowCanvasNode[], edges: WorkflowCanvasEdge[]) {
  const serialized = stableStringify({
    nodes: nodes.map((node) => normalizeNodeForHash(node)).sort((left, right) => left.id.localeCompare(right.id)),
    edges: edges.map((edge) => normalizeEdgeForHash(edge)).sort((left, right) => left.id.localeCompare(right.id)),
  });

  return hashString(serialized);
}

function upsertRunSnapshot(history: AgentRunSnapshot[], snapshot: AgentRunSnapshot) {
  return [snapshot, ...history.filter((item) => item.runId !== snapshot.runId)].slice(0, MAX_AGENT_SNAPSHOT_HISTORY);
}

function upsertRunHistoryEntry(history: AgentRunHistoryEntry[], entry: AgentRunHistoryEntry) {
  return [entry, ...history.filter((item) => item.runId !== entry.runId)].slice(0, MAX_AGENT_RUN_HISTORY);
}

function collectPatchNodeCounts(patches: AgentPatch[]) {
  const createdNodeIds = new Set<string>();
  const updatedNodeIds = new Set<string>();

  for (const patch of patches) {
    if (patch.op === "create_node") {
      createdNodeIds.add(patch.nodeId);
      continue;
    }

    if (
      patch.op === "update_node_data" ||
      patch.op === "move_node" ||
      patch.op === "add_node_reference" ||
      patch.op === "set_node_status"
    ) {
      updatedNodeIds.add(patch.nodeId);
    }
  }

  for (const createdNodeId of createdNodeIds) {
    updatedNodeIds.delete(createdNodeId);
  }

  return {
    createdNodeCount: createdNodeIds.size,
    updatedNodeCount: updatedNodeIds.size,
  };
}

function collectStepToolCallCount(run: AgentRun) {
  return run.steps.reduce((count, step) => count + (step.toolCalls?.length ?? 0), 0);
}

function collectFailedToolCalls(run: AgentRun): AgentRunHistoryEntry["failedToolCalls"] {
  return run.steps
    .filter((step) => step.status === "failed")
    .flatMap((step) =>
      (step.toolCalls ?? []).map((toolCall) => ({
        id: toolCall.id,
        name: toolCall.name,
        displayName: step.displayName ?? formatToolCallDisplayName(toolCall),
        nodeId: toolCall.arguments.nodeId,
        nodeTitle: step.targetNodeTitle,
        errorCode: step.errorCode,
        errorMessage: step.errorMessage ?? step.error,
        retryable: step.retryable,
      }))
    );
}

function collectFailedStepIds(run: AgentRun) {
  return run.steps.filter((step) => step.status === "failed").map((step) => step.stepId || step.id);
}

function collectFailureMessages(run: AgentRun) {
  return run.steps
    .filter((step) => step.status === "failed")
    .map((step) => step.errorMessage?.trim() || step.error?.trim() || step.detail?.trim() || step.title.trim())
    .filter(Boolean);
}

function collectRelatedNodeIds(run: AgentRun, snapshot?: AgentRunSnapshot) {
  if (!snapshot) return [];

  const beforeNodeIds = new Set(snapshot.before.nodes.map((node) => node.id));
  const relatedNodeIds = new Set<string>();

  const addIfExisting = (value: unknown) => {
    if (typeof value === "string" && beforeNodeIds.has(value)) {
      relatedNodeIds.add(value);
    }
  };

  const readNodeIdsFromObject = (value: unknown) => {
    if (!value || typeof value !== "object") return;

    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (key.endsWith("NodeId")) {
        addIfExisting(item);
        continue;
      }

      if (key.endsWith("NodeIds") && Array.isArray(item)) {
        item.forEach(addIfExisting);
      }
    }
  };

  for (const toolCall of snapshot.toolCalls) {
    addIfExisting(toolCall.arguments.nodeId);
  }

  for (const patch of snapshot.patches) {
    switch (patch.op) {
      case "update_node_data":
      case "move_node":
      case "set_node_status":
        addIfExisting(patch.nodeId);
        break;
      case "create_edge":
        addIfExisting(patch.sourceNodeId);
        addIfExisting(patch.targetNodeId);
        break;
      case "add_node_reference":
        addIfExisting(patch.nodeId);
        addIfExisting(patch.sourceNodeId);
        break;
      default:
        break;
    }
  }

  for (const step of run.steps) {
    readNodeIdsFromObject(step.input);
  }

  return Array.from(relatedNodeIds);
}

function resolveRetryMetadata(
  run: AgentRun,
  snapshot?: AgentRunSnapshot
): Pick<
  AgentRunHistoryEntry,
  "failedStepIds" | "failedToolCalls" | "failedReasonSummary" | "retryable" | "retryPrompt" | "retryHint" | "relatedNodeIds"
> {
  const failedStepIds = collectFailedStepIds(run);
  const failedToolCalls = collectFailedToolCalls(run);
  const failureMessages = collectFailureMessages(run);
  const failedReasonSummary = failureMessages[0] ?? (run.status === "failed" ? run.summary : undefined);
  const combinedFailureText = [run.summary, ...failureMessages].filter(Boolean).join(" ").toLowerCase();
  const relatedNodeIds = collectRelatedNodeIds(run, snapshot);
  const retryPrompt = `重试：${run.userMessage}`;

  const nonRetryableMatchers = [
    "需要先选择",
    "缺少可操作节点",
    "没有可用图片",
    "image 节点没有",
    "必须是",
    "schema",
    "unknown action",
    "destructive",
    "已取消",
    "取消",
    "拒绝执行",
    "安全回退",
    "找不到节点",
    "原始节点已经不存在",
  ];
  const retryableMatchers = [
    "timed out",
    "timeout",
    "network",
    "fetch",
    "socket",
    "econn",
    "upstream",
    "上游",
    "temporary",
    "tool call failed",
    "工具执行失败",
    "没有返回可用结果",
    "request failed",
  ];

  const isFailureStatus =
    run.status === "failed" ||
    run.status === "partially_failed" ||
    snapshot?.status === "failed" ||
    snapshot?.status === "partially_failed";
  const rejectedByPlanner =
    run.planSource === "fallback" ||
    run.intent === "reject_request" ||
    run.intent === "destructive_request";
  const hasNonRetryableSignal = nonRetryableMatchers.some((matcher) => combinedFailureText.includes(matcher));
  const hasRetryableSignal = retryableMatchers.some((matcher) => combinedFailureText.includes(matcher));
  const hasRetryableToolFailure = failedToolCalls.some((toolCall) => toolCall.retryable !== false);

  if (!isFailureStatus || failedStepIds.length === 0) {
    return {
      failedStepIds,
      failedToolCalls,
      failedReasonSummary,
      retryable: false,
      retryHint: "这次执行没有失败步骤，不需要重试。",
      relatedNodeIds,
    };
  }

  if (rejectedByPlanner || hasNonRetryableSignal) {
    return {
      failedStepIds,
      failedToolCalls,
      failedReasonSummary,
      retryable: false,
      retryPrompt,
      retryHint: "这次失败更像是输入条件或安全校验问题，先修正选区、节点类型或请求内容后再试。",
      relatedNodeIds,
    };
  }

  if (hasRetryableSignal || hasRetryableToolFailure) {
    return {
      failedStepIds,
      failedToolCalls,
      failedReasonSummary,
      retryable: true,
      retryPrompt,
      retryHint: "会基于当前画布上下文重新发起这次任务，并创建一条新的执行记录。",
      relatedNodeIds,
    };
  }

  return {
    failedStepIds,
    failedToolCalls,
    failedReasonSummary,
    retryable: false,
    retryPrompt,
    retryHint: "这次失败原因不适合直接重试，建议先检查当前节点、选区或请求内容。",
    relatedNodeIds,
  };
}

function resolveRunHistoryStatus(run: AgentRun, snapshot?: AgentRunSnapshot): AgentRunHistoryEntry["status"] {
  if (snapshot?.status) {
    return snapshot.status;
  }

  return run.status;
}

function createRunHistoryEntry(run: AgentRun, snapshot?: AgentRunSnapshot): AgentRunHistoryEntry {
  const stepCount = run.steps.length;
  const completedStepCount = run.steps.filter((step) => step.status === "completed").length;
  const failedStepCount = run.steps.filter((step) => step.status === "failed").length;
  const patchCounts = collectPatchNodeCounts(snapshot?.patches ?? []);
  const status = resolveRunHistoryStatus(run, snapshot);
  const isUndone = status === "undone";
  const retryMetadata = resolveRetryMetadata(run, snapshot);
  const toolSummaries = collectAgentToolDisplayInfo(run.steps);
  const toolStats = summarizeAgentToolStats(toolSummaries);
  const canUndo =
    Boolean(snapshot?.before) &&
    !isUndone &&
    status !== "queued" &&
    status !== "running" &&
    status !== "requires_confirmation";

  return {
    runId: run.id,
    historyKind: "run",
    createdAt: run.createdAt,
    userMessage: run.userMessage,
    originalUserMessage: run.userMessage,
    status,
    summary: run.summary ?? snapshot?.summary ?? run.previewSummary ?? run.userMessage,
    stepCount,
    completedStepCount,
    failedStepCount,
    createdNodeCount: patchCounts.createdNodeCount,
    updatedNodeCount: patchCounts.updatedNodeCount,
    toolCallCount: snapshot?.toolCalls.length ?? collectStepToolCallCount(run),
    templateId: run.templateId,
    templateName: run.templateName,
    planSource: run.planSource,
    canUndo,
    isUndone,
    failedStepIds: retryMetadata.failedStepIds,
    failedToolCalls: retryMetadata.failedToolCalls,
    failedReasonSummary: retryMetadata.failedReasonSummary,
    retryable: retryMetadata.retryable,
    retryPrompt: retryMetadata.retryPrompt,
    retryHint: isUndone && retryMetadata.retryable
      ? "这次失败 run 已经撤销。重新发起时会创建一条新的执行记录。"
      : retryMetadata.retryHint,
    relatedNodeIds: retryMetadata.relatedNodeIds,
    toolSummaries,
    toolStats,
    steps: run.steps.map((step) => ({
      id: step.id,
      title: step.title,
      status: step.status,
      detail: step.detail,
      error: step.error,
      toolName: step.toolName,
      displayName: step.displayName,
      targetNodeId: step.targetNodeId,
      targetNodeTitle: step.targetNodeTitle,
      durationMs: step.durationMs,
      errorCode: step.errorCode,
      errorMessage: step.errorMessage,
      retryable: step.retryable,
    })),
  };
}

export function useWorkflowAgent(config: WorkflowAgentConfig): WorkflowAgentController {
  const projectId = config.projectId;
  const addNotice = config.addNotice;
  const runHistoryScopeKey = useMemo(() => resolveRunHistoryScopeKey(config.workflowName), [config.workflowName]);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [chatSessions, setChatSessions] = useState<AgentChatSession[]>([]);
  const [activeChatSessionId, setActiveChatSessionId] = useState<string | null>(null);
  const [taskCheckpoint, setTaskCheckpoint] = useState<AgentTaskCheckpoint | undefined>(undefined);
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [activeRun, setActiveRun] = useState<AgentRun | null>(null);
  const [pendingPatches, setPendingPatches] = useState<AgentPatch[]>([]);
  const [pendingToolCalls, setPendingToolCalls] = useState<AgentToolCall[]>([]);
  const [pendingRunId, setPendingRunId] = useState<string | null>(null);
  const [agentRunHistory, setAgentRunHistory] = useState<AgentRunSnapshot[]>([]);
  const [localRunHistoryEntries, setLocalRunHistoryEntries] = useState<AgentRunHistoryEntry[]>(() =>
    loadAgentRunHistory(config.workflowName)
  );
  const [loadedRunHistoryScopeKey, setLoadedRunHistoryScopeKey] = useState(runHistoryScopeKey);
  const [hiddenRunHistoryIds, setHiddenRunHistoryIds] = useState<string[]>([]);
  const [undoneRunIds, setUndoneRunIds] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [universalDetailPageSession, setUniversalDetailPageSession] = useState<UniversalDetailPageSession | null>(null);
  const [loadedAgentChatProjectId, setLoadedAgentChatProjectId] = useState<string | null>(null);
  const latestNodesRef = useRef(config.nodes);
  const latestEdgesRef = useRef(config.edges);
  const runHistoryRef = useRef<AgentRunSnapshot[]>([]);
  const undoneRunIdsRef = useRef<string[]>([]);
  const agentChatSaveNoticeShownRef = useRef(false);
  const activeNativeAgentTurnRef = useRef<ActiveNativeAgentTurn | null>(null);
  const activeNativeImageBatchRef = useRef<ActiveNativeImageBatch | null>(null);
  const agentChatLastSavedSignatureRef = useRef("");
  const plannerModelSelectionRef = useRef<{ model?: string; modelConfigId?: string; providerId?: string } | null>(null);

  const setPlannerModelSelection = useCallback(
    (selection: { model?: string; modelConfigId?: string; providerId?: string } | null) => {
      plannerModelSelectionRef.current = selection;
    },
    []
  );

  useEffect(() => {
    if (!projectId) {
      const resetTimer = window.setTimeout(() => {
        setMessages([]);
        setChatSessions([]);
        setActiveChatSessionId(null);
        setTaskCheckpoint(undefined);
        setLoadedAgentChatProjectId(null);
        agentChatLastSavedSignatureRef.current = "";
      }, 0);
      return () => window.clearTimeout(resetTimer);
    }

    let cancelled = false;
    const resetTimer = window.setTimeout(() => {
      if (cancelled) return;
      setMessages([]);
      setChatSessions([]);
      setActiveChatSessionId(null);
      setTaskCheckpoint(undefined);
      setLoadedAgentChatProjectId(null);
      agentChatLastSavedSignatureRef.current = "";
    }, 0);

    void readProjectAgentChatFromServer(projectId).then(
      (projectAgentChat) => {
        if (cancelled) return;
        window.clearTimeout(resetTimer);
        setChatSessions(projectAgentChat.sessions);
        setActiveChatSessionId(projectAgentChat.activeSessionId);
        setTaskCheckpoint(
          resolveSessionTaskCheckpoint(
            projectAgentChat.sessions.find((session) => session.id === projectAgentChat.activeSessionId)
          )
        );
        setMessages(projectAgentChat.messages);
        setLoadedAgentChatProjectId(projectId);
        agentChatLastSavedSignatureRef.current = createAgentChatSignature(
          projectAgentChat.activeSessionId,
          projectAgentChat.sessions
        );
        agentChatSaveNoticeShownRef.current = false;
      },
      (error) => {
        if (cancelled) return;
        window.clearTimeout(resetTimer);
        console.warn("[workflow-agent] failed to load project agent chat", error);
        const fallbackSession = createEmptyAgentChatSession();
        setChatSessions([fallbackSession]);
        setActiveChatSessionId(fallbackSession.id);
        setTaskCheckpoint(undefined);
        setMessages([]);
        setLoadedAgentChatProjectId(projectId);
        agentChatLastSavedSignatureRef.current = createAgentChatSignature(fallbackSession.id, [fallbackSession]);
        addNotice("Agent 对话读取失败，本次会话仍可继续，但刷新后可能不会恢复。");
      }
    );

    return () => {
      cancelled = true;
      window.clearTimeout(resetTimer);
    };
  }, [addNotice, projectId]);

  useEffect(() => {
    if (!projectId || loadedAgentChatProjectId !== projectId || !activeChatSessionId) return;

    const timeoutId = window.setTimeout(() => {
      setChatSessions((currentSessions) => {
        const sessionIndex = currentSessions.findIndex((session) => session.id === activeChatSessionId);
        if (sessionIndex < 0) return currentSessions;

        const currentSession = currentSessions[sessionIndex];
        const nextTitle = deriveAgentChatSessionTitle(messages, currentSession.title || "新会话");
        const messagesUnchanged = JSON.stringify(currentSession.messages) === JSON.stringify(messages);
        const checkpointUnchanged = JSON.stringify(currentSession.taskCheckpoint) === JSON.stringify(taskCheckpoint);
        if (messagesUnchanged && checkpointUnchanged && currentSession.title === nextTitle) return currentSessions;

        const nextSessions = [...currentSessions];
        nextSessions[sessionIndex] = {
          ...currentSession,
          title: nextTitle,
          updatedAt: new Date().toISOString(),
          messages,
          ...(taskCheckpoint
            ? { taskCheckpoint, activeTaskContext: taskCheckpoint.activeTask }
            : { taskCheckpoint: undefined, activeTaskContext: undefined }),
        };
        return nextSessions;
      });
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [activeChatSessionId, loadedAgentChatProjectId, messages, projectId, taskCheckpoint]);

  useEffect(() => {
    if (!projectId || loadedAgentChatProjectId !== projectId || !activeChatSessionId || chatSessions.length === 0) return;
    const chatSignature = createAgentChatSignature(activeChatSessionId, chatSessions);
    if (agentChatLastSavedSignatureRef.current === chatSignature) return;

    const timeoutId = window.setTimeout(() => {
      void saveProjectAgentChatToServer(projectId, {
        activeSessionId: activeChatSessionId,
        sessions: chatSessions,
      }).then(
        () => {
          agentChatLastSavedSignatureRef.current = chatSignature;
          agentChatSaveNoticeShownRef.current = false;
        },
        (error) => {
          console.warn("[workflow-agent] failed to save project agent chat", error);
          if (!agentChatSaveNoticeShownRef.current) {
            addNotice("Agent 对话保存失败，本次刷新前仍可查看。");
          }
          agentChatSaveNoticeShownRef.current = true;
        }
      );
    }, 800);

    return () => window.clearTimeout(timeoutId);
  }, [activeChatSessionId, addNotice, chatSessions, loadedAgentChatProjectId, projectId]);

  useEffect(() => {
    latestNodesRef.current = config.nodes;
  }, [config.nodes]);

  useEffect(() => {
    latestEdgesRef.current = config.edges;
  }, [config.edges]);

  useEffect(() => {
    runHistoryRef.current = agentRunHistory;
  }, [agentRunHistory]);

  useEffect(() => {
    if (loadedRunHistoryScopeKey === runHistoryScopeKey) return;

    const timeoutId = window.setTimeout(() => {
      setRuns([]);
      setActiveRun(null);
      setAgentRunHistory([]);
      setLocalRunHistoryEntries(loadAgentRunHistory(config.workflowName));
      setHiddenRunHistoryIds([]);
      setUndoneRunIds([]);
      setLoadedRunHistoryScopeKey(runHistoryScopeKey);
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [config.workflowName, loadedRunHistoryScopeKey, runHistoryScopeKey]);

  useEffect(() => {
    undoneRunIdsRef.current = undoneRunIds;
  }, [undoneRunIds]);

  const viewportCenter = useMemo(
    () => ({
      x: config.viewport.x + 220,
      y: config.viewport.y + 160,
    }),
    [config.viewport.x, config.viewport.y]
  );

  const selectionSummary = useMemo(() => {
    const selectedNodes = config.nodes.filter((node) => config.selectedNodeIds.includes(node.id));
    if (selectedNodes.length === 0 && config.selectedEdgeIds.length === 0) {
      return "当前未选中节点或连线";
    }

    const nodeSummary = selectedNodes.map((node) => `${node.data.title}(${node.data.kind})`).join("、");
    const edgeSummary = config.selectedEdgeIds.length > 0 ? `${config.selectedEdgeIds.length} 条连线` : "";
    return [nodeSummary, edgeSummary].filter(Boolean).join("，");
  }, [config.nodes, config.selectedEdgeIds, config.selectedNodeIds]);

  const canvasAnalysis = useMemo(() => {
    try {
      return analyzeWorkflowAgentCanvas({
        workflowName: config.workflowName,
        nodes: config.nodes,
        edges: config.edges,
        selectedNodeIds: config.selectedNodeIds,
        selectedEdgeIds: config.selectedEdgeIds,
        focusedNodeId: config.focusedNodeId,
      });
    } catch {
      return null;
    }
  }, [
    config.edges,
    config.focusedNodeId,
    config.nodes,
    config.selectedEdgeIds,
    config.selectedNodeIds,
    config.workflowName,
  ]);

  const runHistoryEntries = useMemo(() => {
    if (loadedRunHistoryScopeKey !== runHistoryScopeKey) {
      return loadAgentRunHistory(config.workflowName).slice(0, MAX_AGENT_RUN_HISTORY);
    }

    const snapshotsByRunId = new Map(agentRunHistory.map((snapshot) => [snapshot.runId, snapshot]));
    const hiddenRunIds = new Set(hiddenRunHistoryIds);
    const combined = [
      ...runs.map((run) => createRunHistoryEntry(run, snapshotsByRunId.get(run.id))),
      ...localRunHistoryEntries,
    ].filter((entry) => !hiddenRunIds.has(entry.runId));

    return combined
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
      .slice(0, MAX_AGENT_RUN_HISTORY);
  }, [
    agentRunHistory,
    config.workflowName,
    hiddenRunHistoryIds,
    loadedRunHistoryScopeKey,
    localRunHistoryEntries,
    runHistoryScopeKey,
    runs,
  ]);

  const activeSkillSession = useMemo(
    () => createUniversalDetailSessionView(universalDetailPageSession),
    [universalDetailPageSession]
  );

  useEffect(() => {
    if (loadedRunHistoryScopeKey !== runHistoryScopeKey) return;
    saveAgentRunHistory(runHistoryEntries, config.workflowName);
  }, [config.workflowName, loadedRunHistoryScopeKey, runHistoryEntries, runHistoryScopeKey]);

  const updateRunState = useCallback((runId: string, updater: (run: AgentRun) => AgentRun) => {
    const changedAt = new Date().toISOString();
    const updateRun = (run: AgentRun) => {
      const nextRun = updater(run);
      return {
        ...nextRun,
        turnLifecycle: syncAgentTurnLifecycle(
          nextRun.turnLifecycle ?? run.turnLifecycle,
          nextRun.status,
          nextRun.completedAt ?? changedAt
        ),
      };
    };

    setActiveRun((current) => (current?.id === runId ? updateRun(current) : current));
    setRuns((current) => current.map((run) => (run.id === runId ? updateRun(run) : run)));
  }, []);

  const updateRunStep = useCallback(
    (runId: string, stepId: string, updater: (step: AgentRunStep) => AgentRunStep) => {
      updateRunState(runId, (run) => ({
        ...run,
        steps: run.steps.map((step) => (step.stepId === stepId || step.id === stepId ? updater(step) : step)),
      }));
    },
    [updateRunState]
  );

  const updateRunSnapshot = useCallback((runId: string, updater: (snapshot: AgentRunSnapshot) => AgentRunSnapshot) => {
    setAgentRunHistory((current) => {
      const existing = current.find((snapshot) => snapshot.runId === runId);
      if (!existing) return current;
      return upsertRunSnapshot(
        current.filter((snapshot) => snapshot.runId !== runId),
        updater(existing)
      );
    });
  }, []);

  const captureBeforeRunSnapshot = useCallback((): BeforeRunSnapshot => {
    return {
      nodes: cloneSnapshotNodes(latestNodesRef.current),
      edges: cloneSnapshotEdges(latestEdgesRef.current),
      selectedNodeIds: [...config.selectedNodeIds],
      selectedEdgeIds: [...config.selectedEdgeIds],
      focusedNodeId: config.focusedNodeId,
      viewport: cloneViewport(config.viewport),
    };
  }, [config.focusedNodeId, config.selectedEdgeIds, config.selectedNodeIds, config.viewport]);

  const recordInitialRunSnapshot = useCallback(
    (args: {
      runId: string;
      before: BeforeRunSnapshot;
      patches: AgentPatch[];
      toolCalls: AgentToolCall[];
      summary?: string;
      status: AgentRunSnapshotStatus;
    }) => {
      const beforeHash = computeCanvasHash(args.before.nodes, args.before.edges);
      const snapshot: AgentRunSnapshot = {
        runId: args.runId,
        createdAt: new Date().toISOString(),
        before: args.before,
        after: {
          nodes: cloneSnapshotNodes(args.before.nodes),
          edges: cloneSnapshotEdges(args.before.edges),
        },
        beforeHash,
        afterHash: beforeHash,
        patches: args.patches,
        toolCalls: args.toolCalls,
        summary: args.summary,
        status: args.status,
      };

      setAgentRunHistory((current) => upsertRunSnapshot(current, snapshot));
    },
    []
  );

  const finalizeRunSnapshot = useCallback(
    (runId: string, args: { status: AgentRunSnapshotStatus; summary?: string }) => {
      updateRunSnapshot(runId, (snapshot) => {
        const afterNodes = cloneSnapshotNodes(latestNodesRef.current);
        const afterEdges = cloneSnapshotEdges(latestEdgesRef.current);
        const afterHash = computeCanvasHash(afterNodes, afterEdges);
        const status =
          args.status === "failed" && snapshot.beforeHash && snapshot.beforeHash !== afterHash
            ? "partially_failed"
            : args.status;

        return {
          ...snapshot,
          after: {
            nodes: afterNodes,
            edges: afterEdges,
          },
          afterHash,
          summary: args.summary ?? snapshot.summary,
          status,
        };
      });
      if (args.status === "failed") {
        const currentHash = computeCanvasHash(latestNodesRef.current, latestEdgesRef.current);
        const existingSnapshot = runHistoryRef.current.find((snapshot) => snapshot.runId === runId);
        const nextStatus =
          existingSnapshot?.beforeHash && existingSnapshot.beforeHash !== currentHash
            ? "partially_failed"
            : "failed";

        updateRunState(runId, (run) => ({
          ...run,
          status: nextStatus,
        }));
      }
    },
    [updateRunSnapshot, updateRunState]
  );

  const commitCanvasState = useCallback(
    async (
      nodes: WorkflowCanvasNode[],
      edges: WorkflowCanvasEdge[],
      selection?: CanvasSelectionState,
      viewport?: Viewport
    ) => {
      const synced = syncSelectionState(nodes, edges, selection);
      latestNodesRef.current = synced.nodes;
      latestEdgesRef.current = synced.edges;
      config.setNodes(synced.nodes);
      config.setEdges(synced.edges);
      if (selection?.selectedNodeIds && config.setSelectedNodeIds) {
        config.setSelectedNodeIds(selection.selectedNodeIds);
      }
      if (selection?.selectedEdgeIds && config.setSelectedEdgeIds) {
        config.setSelectedEdgeIds(selection.selectedEdgeIds);
      }
      if (selection && "focusedNodeId" in selection && config.setFocusedNodeId) {
        config.setFocusedNodeId(selection.focusedNodeId ?? null);
      }
      if (viewport && config.restoreViewport) {
        await Promise.resolve(config.restoreViewport(viewport));
      }
    },
    [config]
  );

  const settleAgentTaskFromGeneration = useCallback(
    (
      status: AgentFrontendToolRunOutcome["status"],
      generatedNodeIds: string[],
      failedNodeIds: string[] = []
    ) => {
      if (generatedNodeIds.length === 0 && failedNodeIds.length === 0) return;
      setTaskCheckpoint((current) => {
        if (!current?.activeTask) return current;
        const activeTask =
          status === "completed"
            ? markAgentTaskOutputCompleted({ task: current.activeTask, generatedNodeIds })
            : markAgentTaskOutputFailed({
                task: current.activeTask,
                generatedNodeIds: [...generatedNodeIds, ...failedNodeIds],
              });
        return {
          ...current,
          activeTask,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    []
  );

  const updateVisualBriefTaskRefsForToolOutcome = useCallback(
    (runId: string | undefined, outcome: AgentFrontendToolRunOutcome) => {
      if (!runId || (outcome.toolResults.length === 0 && outcome.failedNodeIds.length === 0)) return;

      const generatedNodeIds = outcome.toolResults.flatMap((result) => result.generatedNodeIds ?? [result.nodeId]);
      settleAgentTaskFromGeneration(outcome.status, generatedNodeIds, outcome.failedNodeIds);

      setMessages((current) =>
        current.map((message) => {
          if (message.runId !== runId || !message.visualBriefTaskRefs?.length) return message;

          let changed = false;
          const nextTaskRefs = message.visualBriefTaskRefs.map((taskRef) => {
            const matchingResult = outcome.toolResults.find(
              (result) =>
                result.nodeId === taskRef.primaryGeneratedNodeId ||
                taskRef.generatedNodeIds.includes(result.nodeId)
            );
            if (matchingResult) {
              const generatedNodeIds = Array.from(
                new Set([
                  ...taskRef.generatedNodeIds,
                  ...(matchingResult.generatedNodeIds?.length ? matchingResult.generatedNodeIds : [matchingResult.nodeId]),
                ])
              );
              changed = true;
              return {
                ...taskRef,
                status: "completed" as const,
                generatedNodeIds,
                primaryGeneratedNodeId: taskRef.primaryGeneratedNodeId ?? matchingResult.nodeId,
                updatedAt: new Date().toISOString(),
              };
            }

            const failed = outcome.failedNodeIds.some(
              (nodeId) => nodeId === taskRef.primaryGeneratedNodeId || taskRef.generatedNodeIds.includes(nodeId)
            );
            if (!failed) return taskRef;

            changed = true;
            return {
              ...taskRef,
              status: "failed" as const,
              updatedAt: new Date().toISOString(),
            };
          });

          return changed ? { ...message, visualBriefTaskRefs: nextTaskRefs } : message;
        })
      );
    },
    [settleAgentTaskFromGeneration]
  );

  const executeSingleToolCall = useCallback(
    async (
      toolCall: AgentToolCall,
      availableNodes = latestNodesRef.current,
      availableEdges = latestEdgesRef.current,
      shouldCancel?: () => boolean
    ): Promise<AgentToolExecutionResult> => {
      if (shouldCancel?.()) throw buildNativeAgentTurnCancelledError();
      const node = availableNodes.find((item) => item.id === toolCall.arguments.nodeId);
      if (!node) {
        throw new Error(`找不到节点 ${toolCall.arguments.nodeId}`);
      }

      const result =
        toolCall.name === "run_image_generation"
          ? await config.runImageGeneration(node, { nodes: availableNodes })
          : await config.runVisualReverse(node, { nodes: availableNodes, edges: availableEdges });

      if (result) {
        if (shouldCancel?.()) throw buildNativeAgentTurnCancelledError();
        return result;
      }

      const deadline = Date.now() + 5000;
      let lastError: Error | null = null;

      while (Date.now() < deadline) {
        if (shouldCancel?.()) throw buildNativeAgentTurnCancelledError();
        const resolvedNode = latestNodesRef.current.find((item) => item.id === toolCall.arguments.nodeId);
        try {
          return deriveToolResult(toolCall, resolvedNode);
        } catch (deriveError) {
          lastError = deriveError instanceof Error ? deriveError : new Error("工具调用没有返回可用结果");
        }

        await new Promise((resolve) => window.setTimeout(resolve, 120));
      }

      throw lastError ?? new Error("工具调用没有返回可用结果");
    },
    [config]
  );

  const runFrontendToolCalls = useCallback(
    async (
      toolCalls: AgentToolCall[],
      snapshot?: { nodes: WorkflowCanvasNode[]; edges: WorkflowCanvasEdge[] },
      runId?: string
    ) => {
      if (toolCalls.length === 0) {
        return {
          hasFailure: false,
          status: "completed",
          wasCancelled: false,
          toolResults: [],
          failedNodeIds: [],
        } satisfies AgentFrontendToolRunOutcome;
      }

      if (runId) {
        updateRunState(runId, (run) => ({
          ...run,
          status: "running",
          completedAt: undefined,
          steps: toolCalls.reduce(
            (steps, toolCall) =>
              upsertToolCallStep(steps, toolCall, "pending", {
                detail: "等待调用现有工作流能力。",
                availableNodes: snapshot?.nodes ?? latestNodesRef.current,
              }),
            run.steps
          ),
        }));
      }

      let hasFailure = false;
      const toolResults: AgentToolExecutionResult[] = [];
      const failedNodeIds: string[] = [];
      const initialNodes = snapshot?.nodes ?? latestNodesRef.current;
      const initialEdges = snapshot?.edges ?? latestEdgesRef.current;

      const runSequentialImageGenerationToolCalls = async () => {
        const matchingTurn =
          runId && activeNativeAgentTurnRef.current?.runId === runId
            ? activeNativeAgentTurnRef.current
            : undefined;
        const batchState: ActiveNativeImageBatch = {
          runId,
          cancelled: matchingTurn?.cancelled === true,
          activeNodeId: null,
          pendingNodeIds: new Set(toolCalls.map((toolCall) => toolCall.arguments.nodeId)),
        };
        activeNativeImageBatchRef.current = batchState;

        try {
          const settledResults = await runAgentToolCallsSequentially(
            toolCalls,
            async (toolCall) => {
              const startedAt = new Date().toISOString();
              const nodeId = toolCall.arguments.nodeId;

              try {
                if (batchState.cancelled) {
                  if (runId) {
                    updateRunState(runId, (run) => ({
                      ...run,
                      steps: upsertToolCallStep(run.steps, toolCall, "skipped", {
                        detail: "用户已停止当前生成任务。",
                        completedAt: new Date().toISOString(),
                        availableNodes: latestNodesRef.current,
                      }),
                    }));
                  }
                  return { toolCall, toolResult: null, error: null, cancelled: true };
                }

                batchState.activeNodeId = nodeId;
                if (runId) {
                  updateRunState(runId, (run) => ({
                    ...run,
                    turnLifecycle: transitionAgentTurnLifecycle(
                      run.turnLifecycle,
                      "waiting_for_generation",
                      startedAt
                    ),
                    steps: upsertToolCallStep(run.steps, toolCall, "running", {
                      detail: `Running ${formatToolCallDisplayName(toolCall)}.`,
                      startedAt,
                      availableNodes: initialNodes,
                    }),
                  }));
                }

                const toolResult = await executeSingleToolCall(
                  toolCall,
                  initialNodes,
                  initialEdges,
                  () => batchState.cancelled
                );
                if (runId) {
                  const completedAt = new Date().toISOString();
                  updateRunState(runId, (run) => ({
                    ...run,
                    steps: upsertToolCallStep(run.steps, toolCall, "completed", {
                      detail: toolResult.prompt ? "Image prompt result was written." : "Tool result was written back to the target node.",
                      startedAt,
                      completedAt,
                      availableNodes: latestNodesRef.current,
                    }),
                  }));
                }
                return { toolCall, toolResult, error: null, cancelled: false };
              } catch (toolError) {
                if (batchState.cancelled || isNativeAgentTurnCancelledError(toolError)) {
                  if (runId) {
                    updateRunState(runId, (run) => ({
                      ...run,
                      steps: upsertToolCallStep(run.steps, toolCall, "skipped", {
                        detail: "用户已停止当前生成任务。",
                        startedAt,
                        completedAt: new Date().toISOString(),
                        availableNodes: latestNodesRef.current,
                      }),
                    }));
                  }
                  return { toolCall, toolResult: null, error: null, cancelled: true };
                }

                const failedNode = latestNodesRef.current.find((item) => item.id === nodeId);
                const formattedError = formatAgentToolError(toolError, failedNode?.data.error);
                const message = formattedError.message;
                config.addNotice(`${formatToolCallDisplayName(toolCall)} failed: ${message}`);
                if (runId) {
                  const completedAt = new Date().toISOString();
                  updateRunState(runId, (run) => {
                    const failedSteps = upsertToolCallStep(run.steps, toolCall, "failed", {
                      detail: message,
                      error: formattedError,
                      startedAt,
                      completedAt,
                      availableNodes: latestNodesRef.current,
                    });
                    return {
                      ...run,
                      steps: failedSteps,
                      summary: buildAgentRunFailureSummary({
                        ...run,
                        status: "failed",
                        steps: failedSteps,
                      }),
                    };
                  });
                }
                return { toolCall, toolResult: null, error: formattedError, cancelled: false };
              } finally {
                batchState.pendingNodeIds.delete(nodeId);
                if (batchState.activeNodeId === nodeId) batchState.activeNodeId = null;
              }
            }
          );

          let cancelledCount = 0;
          for (const item of settledResults) {
            if (item.toolResult) {
              toolResults.push(item.toolResult);
              if (runId && item.toolCall.name === "run_image_generation") {
                setMessages((current) => markNativeImageGenerationCompleted(current, runId, item.toolResult));
              }
            }
            if (item.error) {
              failedNodeIds.push(item.toolCall.arguments.nodeId);
              if (runId && item.toolCall.name === "run_image_generation") {
                setMessages((current) => markNativeImageGenerationFailed(current, runId, item.toolCall.arguments.nodeId));
              }
            }
            if (item.cancelled) {
              cancelledCount += 1;
              failedNodeIds.push(item.toolCall.arguments.nodeId);
              if (runId && item.toolCall.name === "run_image_generation") {
                setMessages((current) => markNativeImageGenerationCancelled(current, runId, item.toolCall.arguments.nodeId));
              }
            }
          }

          const failedCount = settledResults.filter((item) => Boolean(item.error)).length;
          if (cancelledCount > 0) {
            const cancelledNodeIds = new Set(
              settledResults.filter((item) => item.cancelled).map((item) => item.toolCall.arguments.nodeId)
            );
            const cancelledAt = new Date().toISOString();
            config.setNodes((current) =>
              current.map((node) =>
                cancelledNodeIds.has(node.id) && node.data.status !== "success"
                  ? {
                      ...node,
                      data: {
                        ...node.data,
                        status: "cancelled",
                        runningStartedAt: undefined,
                        canCancelGeneration: false,
                        error: {
                          message: "用户已停止当前图片生成任务。",
                          code: "image_generation_cancelled",
                          at: cancelledAt,
                        },
                      },
                    }
                  : node
              )
            );
          }
          const status = resolveAgentToolBatchTerminalStatus({
            succeededCount: toolResults.length,
            failedCount,
            cancelledCount,
          });
          hasFailure = status !== "completed";
          if (runId) {
            updateRunState(runId, (run) => ({
              ...run,
              status,
              completedAt: new Date().toISOString(),
              ...(cancelledCount > 0 ? { summary: "用户已停止当前图片生成任务，已保留完成的结果和画布节点。" } : {}),
            }));
          }

          const outcome = {
            hasFailure,
            status,
            wasCancelled: cancelledCount > 0,
            toolResults,
            failedNodeIds,
          } satisfies AgentFrontendToolRunOutcome;
          updateVisualBriefTaskRefsForToolOutcome(runId, outcome);
          return outcome;
        } finally {
          if (activeNativeImageBatchRef.current === batchState) activeNativeImageBatchRef.current = null;
        }
      };

      if (toolCalls.length > 1 && toolCalls.every((toolCall) => toolCall.name === "run_image_generation")) {
        return runSequentialImageGenerationToolCalls();
      }

      for (const [index, toolCall] of toolCalls.entries()) {
        const availableNodes = index === 0 ? initialNodes : latestNodesRef.current;
        const availableEdges = index === 0 ? initialEdges : latestEdgesRef.current;
        const startedAt = new Date().toISOString();

        if (runId) {
          updateRunState(runId, (run) => ({
            ...run,
            ...(toolCall.name === "run_image_generation"
              ? {
                  turnLifecycle: transitionAgentTurnLifecycle(
                    run.turnLifecycle,
                    "waiting_for_generation",
                    startedAt
                  ),
                }
              : {}),
            steps: upsertToolCallStep(run.steps, toolCall, "running", {
              detail: `正在调用${formatToolCallDisplayName(toolCall)}。`,
              startedAt,
              availableNodes,
            }),
          }));
        }

        try {
          const toolResult = await executeSingleToolCall(toolCall, availableNodes, availableEdges);
          toolResults.push(toolResult);
          if (runId && toolCall.name === "run_image_generation") {
            setMessages((current) => markNativeImageGenerationCompleted(current, runId, toolResult));
          }
          if (runId) {
            const completedAt = new Date().toISOString();
            updateRunState(runId, (run) => ({
              ...run,
              steps: upsertToolCallStep(
                run.steps,
                toolCall,
                "completed",
                {
                  detail: toolResult.prompt ? "已写回 prompt 结果。" : "已将工具结果写回对应节点。",
                  startedAt,
                  completedAt,
                  availableNodes: latestNodesRef.current,
                }
              ),
            }));
          }
        } catch (toolError) {
          const failedNode = latestNodesRef.current.find((item) => item.id === toolCall.arguments.nodeId);
          const formattedError = formatAgentToolError(toolError, failedNode?.data.error);
          const message = formattedError.message;
          config.addNotice(`${formatToolCallDisplayName(toolCall)}失败：${message}`);
          hasFailure = true;
          failedNodeIds.push(toolCall.arguments.nodeId);
          if (runId && toolCall.name === "run_image_generation") {
            setMessages((current) => markNativeImageGenerationFailed(current, runId, toolCall.arguments.nodeId));
          }
          if (runId) {
            const completedAt = new Date().toISOString();
            updateRunState(runId, (run) => ({
              ...run,
              status: "failed",
              completedAt: new Date().toISOString(),
              steps: upsertToolCallStep(run.steps, toolCall, "failed", {
                detail: message,
                error: formattedError,
                startedAt,
                completedAt,
                availableNodes: latestNodesRef.current,
              }),
              summary: buildAgentRunFailureSummary({
                ...run,
                status: "failed",
                steps: upsertToolCallStep(run.steps, toolCall, "failed", {
                  detail: message,
                  error: formattedError,
                  startedAt,
                  completedAt,
                  availableNodes: latestNodesRef.current,
                }),
              }),
            }));
          }
        }
      }

      const status = resolveAgentToolBatchTerminalStatus({
        succeededCount: toolResults.length,
        failedCount: failedNodeIds.length,
        cancelledCount: 0,
      });
      hasFailure = status !== "completed";
      if (runId) {
        updateRunState(runId, (run) => ({
          ...run,
          status,
          completedAt: new Date().toISOString(),
        }));
      }

      const outcome = {
        hasFailure,
        status,
        wasCancelled: false,
        toolResults,
        failedNodeIds,
      } satisfies AgentFrontendToolRunOutcome;
      updateVisualBriefTaskRefsForToolOutcome(runId, outcome);
      return outcome;
    },
    [config, executeSingleToolCall, updateRunState, updateVisualBriefTaskRefsForToolOutcome]
  );

  const executeFrontendToolCalls = useCallback<
    WorkflowAgentController["executeFrontendToolCalls"]
  >(
    async (toolCalls, snapshot, runId) => {
      await runFrontendToolCalls(toolCalls, snapshot, runId);
    },
    [runFrontendToolCalls]
  );

  const generateUniversalDetailPageWorkflow = useCallback(
    async (session: UniversalDetailPageSession) => {
      const currentNodes = latestNodesRef.current;
      const currentEdges = latestEdgesRef.current;
      const referencedNodeIds = new Set(session.imageReferences.map((reference) => reference.id));
      const productNodes = currentNodes.filter((node) => referencedNodeIds.has(node.id) && node.data.kind === "image");
      const productImageReferences = session.imageReferences.map((reference) => ({
        nodeId: productNodes.some((node) => node.id === reference.id) ? reference.id : undefined,
        title: reference.label || "产品白底图",
        imageUrl: reference.imageUrl,
        imageName: reference.label,
      }));
      const anchorNode = productNodes[0] ?? null;
      const basePosition = anchorNode
        ? { x: anchorNode.position.x, y: anchorNode.position.y + 420 }
        : viewportCenter;
      const template = createUniversalDetailPageWorkflowTemplate({
        basePosition,
        existingNodeCount: currentNodes.length,
        productNodes,
        productImageReferences,
        analysisSummary: "",
        sellingPoints: session.sellingPoints,
        designStyle: session.designStyle,
        aspectRatio: session.aspectRatio,
        resolution: session.resolution,
        imageCount: session.imageCount,
      });
      const createdNodeIdSet = new Set(template.createdNodeIds);
      const mergedEdges = [
        ...currentEdges.map((edge) => ({ ...edge, selected: false })),
        ...template.edges,
      ];
      let workingNodes: WorkflowCanvasNode[] = syncNodeReferencesWithEdges(
        [
          ...currentNodes.map((node) => ({ ...node, selected: false })),
          ...template.nodes.map((node) => ({ ...node, selected: true })),
        ],
        mergedEdges
      ).map((node) => ({ ...node, selected: createdNodeIdSet.has(node.id) }));
      const workingEdges: WorkflowCanvasEdge[] = mergedEdges;

      await commitCanvasState(workingNodes, workingEdges, {
        selectedNodeIds: template.createdNodeIds,
        selectedEdgeIds: [],
        focusedNodeId: template.screenImageNodeIds[0] ?? template.stitchNodeId,
      });

      config.addNotice("已创建通用一键详情页工作流，开始自动生成。");
      let successCount = 0;
      let failedCount = 0;

      for (const screenImageNodeId of template.screenImageNodeIds) {
        const screenNode = workingNodes.find((node) => node.id === screenImageNodeId);
        if (!screenNode) continue;

        try {
          const result = await config.runImageGeneration(screenNode, { nodes: workingNodes });
          workingNodes = updateGeneratedNodeSnapshot(workingNodes, screenImageNodeId, result);
          latestNodesRef.current = workingNodes;
          successCount += result?.generatedImageUrl ? 1 : 0;
        } catch {
          failedCount += 1;
        }
      }

      if (successCount > 0 && config.runLongImageStitch) {
        const stitchNode = workingNodes.find((node) => node.id === template.stitchNodeId);
        if (stitchNode) {
          try {
            const stitchResult = await config.runLongImageStitch(stitchNode, {
              nodes: workingNodes,
              edges: workingEdges,
            });
            workingNodes = updateGeneratedNodeSnapshot(workingNodes, stitchNode.id, stitchResult);
            latestNodesRef.current = workingNodes;
          } catch {
            failedCount += 1;
          }
        }
      }

      return {
        createdNodeCount: template.createdNodeIds.length,
        successCount,
        failedCount,
      };
    },
    [commitCanvasState, config, viewportCenter]
  );

  const startUniversalDetailPageSession = useCallback(
    async (input: {
      nextConversation: AgentMessage[];
      requestMessage: string;
      attachments?: AgentMessageAttachment[];
    }) => {
      const imageReferences = getImageAttachments(input.attachments);
      if (imageReferences.length === 0) {
        setMessages([
          ...input.nextConversation,
          createAssistantMessage(
            "要做「通用一键详情页」，请先在画布里单击产品白底图，让它出现在 Agent 输入框的图片引用里，然后再发送这个 Skill。"
          ),
        ]);
        return;
      }

      const userBrief = input.requestMessage
        .replace(/通用一键详情页/g, "")
        .replace(/用户补充：/g, "")
        .trim();
      const session: UniversalDetailPageSession = {
        id: `detail_skill_${Date.now()}_${crypto.randomUUID()}`,
        step: "selling_points_choice",
        imageReferences,
        userBrief,
        sellingPoints: "",
        designStyle: "",
        aspectRatio: UNIVERSAL_DETAIL_PAGE_DEFAULT_RATIO,
        imageCount: UNIVERSAL_DETAIL_PAGE_DEFAULT_COUNT,
        resolution: UNIVERSAL_DETAIL_PAGE_DEFAULT_RESOLUTION,
      };

      setUniversalDetailPageSession(session);
      setMessages([
        ...input.nextConversation,
        createAssistantMessage("已收到引用图片。商品卖点是否已经有明确内容？"),
      ]);
    },
    []
  );

  const processUniversalDetailPageSessionMessage = useCallback(
    async (input: {
      nextConversation: AgentMessage[];
      requestMessage: string;
    }) => {
      const session = universalDetailPageSession;
      if (!session) return false;

      const value = input.requestMessage.trim();
      if (!value) {
        setMessages([...input.nextConversation, createAssistantMessage("请先输入或选择一个选项。")]);
        return true;
      }

      if (value === "取消") {
        setUniversalDetailPageSession(null);
        setMessages([...input.nextConversation, createAssistantMessage("已取消通用一键详情页流程。")]);
        return true;
      }

      let nextSession: UniversalDetailPageSession = session;
      let assistantContent = "";

      switch (session.step) {
        case "selling_points_choice": {
          if (value.includes("有")) {
            nextSession = { ...session, step: "selling_points_input", sellingPointsMode: "user" };
            assistantContent = "请直接输入商品卖点，可以是短句或分行内容。";
          } else {
            nextSession = {
              ...session,
              step: "style_choice",
              sellingPointsMode: "auto",
              sellingPoints: "",
            };
            assistantContent = "好，这一步会交给内置一键详情提示词自动处理。\n\n是否有设计风格要求？";
          }
          break;
        }
        case "selling_points_input": {
          nextSession = {
            ...session,
            step: "style_choice",
            sellingPointsMode: "user",
            sellingPoints: value,
          };
          assistantContent = "已记录商品卖点。\n\n是否有设计风格要求？";
          break;
        }
        case "style_choice": {
          if (value.includes("有")) {
            nextSession = { ...session, step: "style_input", designStyleMode: "user" };
            assistantContent = "请直接输入设计风格要求。";
          } else {
            nextSession = {
              ...session,
              step: "ratio_choice",
              designStyleMode: "auto",
              designStyle: "",
            };
            assistantContent = `好，这一步会交给内置一键详情提示词自动适配。\n\n请选择图片比例，默认是 ${UNIVERSAL_DETAIL_PAGE_DEFAULT_RATIO}。`;
          }
          break;
        }
        case "style_input": {
          nextSession = {
            ...session,
            step: "ratio_choice",
            designStyleMode: "user",
            designStyle: value,
          };
          assistantContent = `已记录设计风格。\n\n请选择图片比例，默认是 ${UNIVERSAL_DETAIL_PAGE_DEFAULT_RATIO}。`;
          break;
        }
        case "ratio_choice": {
          const ratio = parseUniversalDetailRatio(value) || UNIVERSAL_DETAIL_PAGE_DEFAULT_RATIO;
          nextSession = { ...session, step: "count_choice", aspectRatio: ratio };
          assistantContent = `已选择比例：${ratio}。\n\n请选择生成图片数量，默认 ${UNIVERSAL_DETAIL_PAGE_DEFAULT_COUNT} 张，最多 ${UNIVERSAL_DETAIL_PAGE_MAX_COUNT} 张。`;
          break;
        }
        case "count_choice": {
          const count = clampUniversalDetailImageCount(value);
          nextSession = { ...session, step: "resolution_choice", imageCount: count };
          assistantContent = `已选择数量：${count} 张。\n\n请选择图片分辨率。`;
          break;
        }
        case "resolution_choice": {
          const resolution = normalizeUniversalDetailResolution(value) ?? UNIVERSAL_DETAIL_PAGE_DEFAULT_RESOLUTION;
          nextSession = { ...session, step: "final_confirm", resolution };
          assistantContent = formatUniversalDetailSummary(nextSession);
          break;
        }
        case "final_confirm": {
          if (!value.includes("确认")) {
            setMessages([...input.nextConversation, createAssistantMessage("如果需要继续生成，请点击或输入「确认生成」。")]);
            return true;
          }

          setUniversalDetailPageSession(null);
          setMessages([...input.nextConversation, createAssistantMessage("已确认。我现在会在画布中创建通用一键详情页工作流，并自动开始生成。")]);
          const result = await generateUniversalDetailPageWorkflow(session);
          setMessages((current) => [
            ...current,
            createAssistantMessage(
              [
                "通用一键详情页已执行完成。",
                `已创建节点：${result.createdNodeCount} 个。`,
                `成功出图：${result.successCount} 张。`,
                result.failedCount > 0 ? `失败或跳过：${result.failedCount} 个节点，请查看画布中红色错误节点。` : "长图拼接已尝试执行完成。",
              ].join("\n")
            ),
          ]);
          return true;
        }
        default:
          return true;
      }

      setUniversalDetailPageSession(nextSession);
      setMessages([...input.nextConversation, createAssistantMessage(assistantContent)]);
      return true;
    },
    [generateUniversalDetailPageWorkflow, universalDetailPageSession]
  );

  const applyPatchesToCanvas = useCallback(
    async (
      patches: AgentPatch[],
      toolCalls: AgentToolCall[],
      runId?: string,
      executionGuard?: "brain"
    ) => {
      if (runId) {
        updateRunState(runId, (run) => ({
          ...run,
          status: run.status === "requires_confirmation" ? "running" : "running",
          completedAt: undefined,
        }));
      }

      if (patches.length === 0 && toolCalls.length === 0) {
        if (runId) {
          updateRunState(runId, (run) => ({
            ...run,
            status: "completed",
            completedAt: new Date().toISOString(),
          }));
          finalizeRunSnapshot(runId, { status: "completed" });
        }
        return;
      }

      if (patches.length === 0) {
        const toolOutcome = await runFrontendToolCalls(toolCalls, undefined, runId);
        if (runId) {
          finalizeRunSnapshot(runId, { status: toolOutcome.status });
        }
        return;
      }

      const snapshot = {
        nodes: latestNodesRef.current,
        edges: latestEdgesRef.current,
      };

      try {
        const result = applyAgentPatches({
          nodes: latestNodesRef.current,
          edges: latestEdgesRef.current,
          patches,
          viewportCenter,
        });

        await commitCanvasState(result.nodes, result.edges, {
          selectedNodeIds: result.selectedNodeIds.length > 0 ? result.selectedNodeIds : [],
          selectedEdgeIds: [],
          focusedNodeId: result.focusedNodeId,
        });
        if (executionGuard === "brain") {
          assertAgentGenerationPreflight({
            nodes: result.nodes,
            edges: result.edges,
            toolCalls,
          });
        }
        result.notices.forEach(config.addNotice);
        const toolOutcome = await runFrontendToolCalls(toolCalls, { nodes: result.nodes, edges: result.edges }, runId);

        if (runId) {
          if (toolCalls.length === 0) {
            updateRunState(runId, (run) => ({
              ...run,
              status: "completed",
              completedAt: new Date().toISOString(),
            }));
          }
          finalizeRunSnapshot(runId, { status: toolOutcome.status });
        }
      } catch (applyError) {
        await commitCanvasState(snapshot.nodes, snapshot.edges);
        const message = applyError instanceof Error ? applyError.message : "Agent patch apply failed";
        setError(message);
        config.addNotice(`Agent 修改已回滚：${message}`);
        if (runId) {
          updateRunState(runId, (run) => ({
            ...run,
            status: "failed",
            completedAt: new Date().toISOString(),
          }));
          finalizeRunSnapshot(runId, { status: "failed" });
        }
        throw applyError;
      }
    },
    [commitCanvasState, config, finalizeRunSnapshot, runFrontendToolCalls, updateRunState, viewportCenter]
  );

  const executeSequentialPlan = useCallback(
    async (plan: WorkflowAgentPlan, runId: string) => {
      const executionSteps = plan.executionSteps ?? [];
      if (executionSteps.length === 0) {
        finalizeRunSnapshot(runId, { status: "completed" });
        return;
      }

      const stepStatuses = new Map<string, AgentRunStep["status"]>();
      updateRunState(runId, (run) => ({
        ...run,
        status: "running",
        completedAt: undefined,
      }));

      for (const step of executionSteps) {
        const blockedBy = (step.dependsOn ?? []).find((dependencyId) => {
          const dependencyStatus = stepStatuses.get(dependencyId);
          return dependencyStatus === "failed" || dependencyStatus === "skipped";
        });

        if (blockedBy) {
          const skippedMessage = `因前置步骤「${blockedBy}」失败，已跳过这个步骤。`;
          const displayFields = resolveStepDisplayFields(step, latestNodesRef.current);
          updateRunStep(runId, step.stepId, (currentStep) => ({
            ...currentStep,
            status: "skipped",
            completedAt: new Date().toISOString(),
            error: skippedMessage,
            detail: skippedMessage,
            errorMessage: skippedMessage,
            retryable: false,
            ...displayFields,
          }));
          stepStatuses.set(step.stepId, "skipped");
          continue;
        }

        const startedAt = new Date().toISOString();
        const displayFields = resolveStepDisplayFields(step, latestNodesRef.current);
        updateRunStep(runId, step.stepId, (currentStep) => ({
          ...currentStep,
          status: "running",
          startedAt,
          completedAt: undefined,
          error: undefined,
          errorCode: undefined,
          errorMessage: undefined,
          retryable: undefined,
          ...displayFields,
        }));

        let activeStepToolCall: AgentToolCall | undefined;
        try {
          const output: Record<string, unknown> = {};

          if (step.patches?.length) {
            const result = applyAgentPatches({
              nodes: latestNodesRef.current,
              edges: latestEdgesRef.current,
              patches: step.patches,
              viewportCenter,
            });
            await commitCanvasState(result.nodes, result.edges, {
              selectedNodeIds: result.selectedNodeIds.length > 0 ? result.selectedNodeIds : [],
              selectedEdgeIds: [],
              focusedNodeId: result.focusedNodeId,
            });
            result.notices.forEach(config.addNotice);
            const createdNodeIds = step.patches
              .filter((patch): patch is Extract<AgentPatch, { op: "create_node" }> => patch.op === "create_node")
              .map((patch) => patch.nodeId);
            if (createdNodeIds.length > 0) {
              output.createdNodeIds = createdNodeIds;
            }
          }

          if (step.toolCalls?.length) {
            const toolResults: AgentToolExecutionResult[] = [];
            for (const toolCall of step.toolCalls) {
              activeStepToolCall = toolCall;
              if (toolCall.name === "run_image_generation") {
                updateRunState(runId, (run) => ({
                  ...run,
                  turnLifecycle: transitionAgentTurnLifecycle(
                    run.turnLifecycle,
                    "waiting_for_generation",
                    new Date().toISOString()
                  ),
                }));
              }
              const toolResult = await executeSingleToolCall(toolCall, latestNodesRef.current, latestEdgesRef.current);
              toolResults.push(toolResult);
              if (toolCall.name === "run_image_generation") {
                setMessages((current) => markNativeImageGenerationCompleted(current, runId, toolResult));
                settleAgentTaskFromGeneration("completed", toolResult.generatedNodeIds ?? [toolResult.nodeId]);
              }
              activeStepToolCall = undefined;
            }
            if (toolResults.length === 1) {
              Object.assign(output, toolResults[0]);
            } else if (toolResults.length > 1) {
              output.toolResults = toolResults;
            }
          }

          const completedAt = new Date().toISOString();
          updateRunStep(runId, step.stepId, (currentStep) => ({
            ...currentStep,
            status: "completed",
            completedAt,
            durationMs: calculateDurationMs(currentStep.startedAt ?? startedAt, completedAt),
            output,
          }));
          stepStatuses.set(step.stepId, "completed");
        } catch (stepError) {
          const primaryToolCall = activeStepToolCall ?? step.toolCalls?.[0];
          if (primaryToolCall?.name === "run_image_generation") {
            setMessages((current) => markNativeImageGenerationFailed(current, runId, primaryToolCall.arguments.nodeId));
            settleAgentTaskFromGeneration("failed", [], [primaryToolCall.arguments.nodeId]);
          }
          const failedNode = primaryToolCall
            ? latestNodesRef.current.find((item) => item.id === primaryToolCall.arguments.nodeId)
            : undefined;
          const formattedError = formatAgentToolError(stepError, failedNode?.data.error);
          const message = formattedError.message;
          setError(message);
          config.addNotice(`${displayFields.displayName ?? step.title}失败：${message}`);
          const completedAt = new Date().toISOString();
          updateRunStep(runId, step.stepId, (currentStep) => ({
            ...currentStep,
            status: "failed",
            completedAt,
            durationMs: calculateDurationMs(currentStep.startedAt ?? startedAt, completedAt),
            error: message,
            errorCode: formattedError.code,
            errorMessage: formattedError.message,
            retryable: formattedError.retryable,
          }));
          stepStatuses.set(step.stepId, "failed");
        }
      }

      const hasFailure = Array.from(stepStatuses.values()).some((status) => status === "failed");
      updateRunState(runId, (run) => ({
        ...run,
        status: hasFailure ? "failed" : "completed",
        completedAt: new Date().toISOString(),
        summary: hasFailure ? buildAgentRunFailureSummary(run) : run.summary,
      }));
      finalizeRunSnapshot(runId, { status: hasFailure ? "failed" : "completed" });
    },
    [
      commitCanvasState,
      config,
      executeSingleToolCall,
      finalizeRunSnapshot,
      settleAgentTaskFromGeneration,
      updateRunState,
      updateRunStep,
      viewportCenter,
    ]
  );

  const hasCanvasChangedSinceRun = useCallback((runId: string) => {
    const snapshot = runHistoryRef.current.find((item) => item.runId === runId);
    if (!snapshot || snapshot.status === "undone" || !snapshot.afterHash) {
      return false;
    }

    const currentHash = computeCanvasHash(latestNodesRef.current, latestEdgesRef.current);
    return currentHash !== snapshot.afterHash;
  }, []);

  const restoreRunBefore = useCallback(
    async (runId: string) => {
      const snapshot = runHistoryRef.current.find((item) => item.runId === runId);
      if (!snapshot) {
        const message = "找不到可用于恢复的 Agent run snapshot。";
        setError(message);
        config.addNotice(message);
        return;
      }

      if (undoneRunIdsRef.current.includes(runId) || snapshot.status === "undone") {
        config.addNotice("这个 Agent run 已经撤销过了。");
        setMessages((current) => [
          ...current,
          createAssistantMessage("这次 Agent run 已经撤销过了，不会重复应用撤销。", runId),
        ]);
        return;
      }

      if (!snapshot.before) {
        const message = "这个 Agent run 没有可恢复的执行前快照。";
        setError(message);
        config.addNotice(message);
        return;
      }

      if (hasCanvasChangedSinceRun(runId)) {
        const confirmed = window.confirm("检测到 Agent 执行后画布又发生了变化，撤销可能覆盖这些改动，是否继续？");
        if (!confirmed) {
          config.addNotice("已取消撤销操作。");
          return;
        }
      }

      try {
        await commitCanvasState(
          cloneSnapshotNodes(snapshot.before.nodes),
          cloneSnapshotEdges(snapshot.before.edges),
          {
            selectedNodeIds: [...snapshot.before.selectedNodeIds],
            selectedEdgeIds: [...snapshot.before.selectedEdgeIds],
            focusedNodeId: snapshot.before.focusedNodeId,
          },
          snapshot.before.viewport
        );

        setUndoneRunIds((current) => (current.includes(runId) ? current : [...current, runId].slice(-MAX_AGENT_RUN_HISTORY)));
        updateRunSnapshot(runId, (currentSnapshot) => ({
          ...currentSnapshot,
          status: "undone",
        }));
        updateRunState(runId, (run) => ({
          ...run,
          status: "undone",
          completedAt: run.completedAt ?? new Date().toISOString(),
          summary: run.summary ? `${run.summary} 已撤销本次 Agent 操作。` : "已撤销本次 Agent 操作。",
        }));
        setMessages((current) => [
          ...current,
          createAssistantMessage("已撤销本次 Agent 操作，画布已恢复到执行前状态。", runId),
        ]);
        config.addNotice("已恢复到本次 Agent run 执行前的画布状态。");
      } catch (restoreError) {
        const message = restoreError instanceof Error ? restoreError.message : "撤销 Agent run 失败";
        setError(message);
        config.addNotice(message);
      }
    },
    [commitCanvasState, config, hasCanvasChangedSinceRun, updateRunSnapshot, updateRunState]
  );

  const undoLastRun = useCallback(async () => {
    const latestSnapshot = runHistoryRef.current[0];
    if (!latestSnapshot) {
      const message = "当前没有可撤销的 Agent run。";
      setError(message);
      config.addNotice(message);
      return;
    }

    await restoreRunBefore(latestSnapshot.runId);
  }, [config, restoreRunBefore]);

  const submitAgentMessage = useCallback(
    async (args: {
      displayMessage: string;
      requestMessage?: string;
      selectionOverride?: CanvasSelectionState;
      attachments?: AgentMessageAttachment[];
      imageGenerationSettings?: AgentImageGenerationSettings;
      webSearchEnabled?: boolean;
      plannerModel?: string;
      plannerModelConfigId?: string;
      plannerProviderId?: string;
    }) => {
      const displayMessage = args.displayMessage.trim();
      const requestMessage = (args.requestMessage ?? args.displayMessage).trim();
      if (!displayMessage || !requestMessage || isSending) return;
      const plannerModelSelection = args.plannerModel || args.plannerModelConfigId || args.plannerProviderId
        ? { model: args.plannerModel, modelConfigId: args.plannerModelConfigId, providerId: args.plannerProviderId }
        : plannerModelSelectionRef.current;
      const activeTurn: ActiveNativeAgentTurn = {
        id: `native_agent_turn_${Date.now()}_${crypto.randomUUID()}`,
        cancelled: false,
      };
      activeNativeAgentTurnRef.current = activeTurn;
      const finishActiveTurn = () => {
        if (activeNativeAgentTurnRef.current !== activeTurn) return;
        activeNativeAgentTurnRef.current = null;
        setIsSending(false);
      };
      const selectedNodeIdsForRun = args.selectionOverride?.selectedNodeIds ?? config.selectedNodeIds;
      const selectedEdgeIdsForRun = args.selectionOverride?.selectedEdgeIds ?? config.selectedEdgeIds;
      const focusedNodeIdForRun =
        args.selectionOverride && "focusedNodeId" in args.selectionOverride
          ? args.selectionOverride.focusedNodeId ?? null
          : config.focusedNodeId;

      setIsSending(true);
      setError(null);
      const userMessage = createUserMessage(displayMessage, args.attachments);
      const nextConversation = [...messages, userMessage];
      const conversationForRequest = nextConversation.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
        createdAt: message.createdAt,
        ...(message.runId ? { runId: message.runId } : {}),
        ...(message.visualBriefTaskRefs?.length ? { visualBriefTaskRefs: message.visualBriefTaskRefs } : {}),
        ...(message.imageQuestionContext ? { imageQuestionContext: message.imageQuestionContext } : {}),
        ...(message.visualAgentGenerationPlan
          ? { visualAgentGenerationPlan: message.visualAgentGenerationPlan }
          : {}),
        ...(message.brainTurn ? { brainTurn: message.brainTurn } : {}),
        ...(message.contextDecision ? { contextDecision: message.contextDecision } : {}),
        ...(message.taskCheckpoint ? { taskCheckpoint: message.taskCheckpoint } : {}),
      }));
      const turnEnvelope = createAgentTurnEnvelope({
        turnId: activeTurn.id,
        userMessage: requestMessage,
        ...(taskCheckpoint?.activeTask?.taskId ? { activeTaskId: taskCheckpoint.activeTask.taskId } : {}),
        explicitAttachmentIds: (args.attachments ?? []).map((attachment) => attachment.id),
        explicitNodeReferenceIds: (args.attachments ?? [])
          .map((attachment) => attachment.nodeId)
          .filter((nodeId): nodeId is string => Boolean(nodeId)),
        selectedNodeIds: selectedNodeIdsForRun,
      });

      if (universalDetailPageSession) {
        setMessages(nextConversation);
        try {
          await processUniversalDetailPageSessionMessage({
            nextConversation,
            requestMessage,
          });
        } catch (skillError) {
          const messageText = sanitizeAgentUiErrorMessage(skillError);
          setError(messageText);
          setMessages((current) => [...current, createAssistantErrorMessage(`通用一键详情页流程出错：${messageText}`)]);
        } finally {
          finishActiveTurn();
        }
        return;
      }

      if (isUniversalDetailPageSkillRequest({ requestMessage, attachments: args.attachments })) {
        setMessages(nextConversation);
        try {
          await startUniversalDetailPageSession({
            nextConversation,
            requestMessage,
            attachments: args.attachments,
          });
        } catch (skillError) {
          const messageText = sanitizeAgentUiErrorMessage(skillError);
          setError(messageText);
          setMessages((current) => [...current, createAssistantErrorMessage(`通用一键详情页启动失败：${messageText}`)]);
        } finally {
          finishActiveTurn();
        }
        return;
      }

      if (isWorkflowExplainRequest(requestMessage)) {
        try {
          const explanation = buildWorkflowExplanation({
            workflowName: config.workflowName,
            nodes: config.nodes,
            edges: config.edges,
            selectedNodeIds: selectedNodeIdsForRun,
            selectedEdgeIds: selectedEdgeIdsForRun,
            focusedNodeId: focusedNodeIdForRun,
            analysis: canvasAnalysis,
          });
          setLocalRunHistoryEntries((current) =>
            upsertRunHistoryEntry(current, {
              runId: `agent_explain_${Date.now()}_${crypto.randomUUID()}`,
              historyKind: "explain",
              createdAt: new Date().toISOString(),
              userMessage: displayMessage,
              originalUserMessage: requestMessage,
              status: "completed",
              summary: explanation.summary || "解释当前工作流",
              stepCount: 0,
              completedStepCount: 0,
              failedStepCount: 0,
              createdNodeCount: 0,
              updatedNodeCount: 0,
              toolCallCount: 0,
              canUndo: false,
              isUndone: false,
              failedStepIds: [],
              failedToolCalls: [],
              retryable: false,
              toolSummaries: [],
              toolStats: [],
              steps: [],
            })
          );
          setMessages([...nextConversation, createAssistantMessage(formatWorkflowExplanation(explanation))]);
        } catch {
          setLocalRunHistoryEntries((current) =>
            upsertRunHistoryEntry(current, {
              runId: `agent_explain_${Date.now()}_${crypto.randomUUID()}`,
              historyKind: "explain",
              createdAt: new Date().toISOString(),
              userMessage: displayMessage,
              originalUserMessage: requestMessage,
              status: "failed",
              summary: "解释当前工作流失败",
              stepCount: 0,
              completedStepCount: 0,
              failedStepCount: 1,
              createdNodeCount: 0,
              updatedNodeCount: 0,
              toolCallCount: 0,
              canUndo: false,
              isUndone: false,
              failedStepIds: [],
              failedToolCalls: [],
              failedReasonSummary: "暂时无法分析当前画布。",
              retryable: false,
              retryHint: "解释当前工作流使用本地分析，不提供直接重试。",
              toolSummaries: [],
              toolStats: [],
              steps: [],
            })
          );
          setMessages([
            ...nextConversation,
            createAssistantErrorMessage("暂时无法分析当前画布。请稍后再试，或先检查节点数据是否完整。"),
          ]);
        } finally {
          finishActiveTurn();
        }
        return;
      }

      setMessages(nextConversation);

      let beforeSnapshot: BeforeRunSnapshot | null = null;
      let nativeImageGenerationForRun: { runId: string; nodeIds: string[] } | null = null;
      try {
        beforeSnapshot = captureBeforeRunSnapshot();
      } catch (snapshotError) {
        const snapshotMessage =
          snapshotError instanceof Error ? snapshotError.message : "Unable to create undo snapshot for this Agent run.";
        config.addNotice(`无法为这次 Agent run 创建撤销快照：${snapshotMessage}`);
      }

      try {
        let nodesForRequest = config.nodes;
        const visualStableSourceNodeIds = getAgentVisualStableSourceNodeIds({
          attachments: args.attachments,
          selectedNodeIds: selectedNodeIdsForRun,
          focusedNodeId: focusedNodeIdForRun,
        });
        const visualStableSourcePreflight = await prepareAgentVisualStableSourceNodes({
          nodes: nodesForRequest,
          nodeIds: visualStableSourceNodeIds,
        });
        throwIfNativeAgentTurnCancelled(activeTurn);
        if (visualStableSourcePreflight.nodes !== nodesForRequest) {
          nodesForRequest = visualStableSourcePreflight.nodes;
          config.setNodes(visualStableSourcePreflight.nodes);
        }
        let rawVisualTaskContextPack = await buildVisualTaskContextPack({
          userMessage: requestMessage,
          attachments: args.attachments,
          selectedNodeIds: selectedNodeIdsForRun,
          focusedNodeId: focusedNodeIdForRun,
          nodes: nodesForRequest,
          messages,
          resolveModelImageUrl: config.resolveModelImageUrl,
        });
        throwIfNativeAgentTurnCancelled(activeTurn);
        const hasImageQuestionContext = hasRecentSuccessfulImageQuestionContext(messages);
        let taskSwitchingDecision = decideTaskContextPolicy({
          userMessage: requestMessage,
          messageImageCount: rawVisualTaskContextPack.messageImages.length,
          selectedImageCount: rawVisualTaskContextPack.selectedImages.length,
          currentImageCandidateCount: rawVisualTaskContextPack.currentImageCandidates.length,
          recentVisualBriefTaskCount: rawVisualTaskContextPack.recentVisualBriefTasks.length,
          hasSourceReferenceNodeIds: hasVisualTaskContextPackSourceReferences(rawVisualTaskContextPack),
          hasImageGenerationSettings: Boolean(args.imageGenerationSettings),
          hasImageQuestionContext,
        });
        let visualTaskContextPack = pruneVisualTaskContextPackForSwitching(
          rawVisualTaskContextPack,
          taskSwitchingDecision
        );
        let visualTaskGatewayPreview = decideVisualTaskRoute({
          userMessage: requestMessage,
          visualBriefReferenceImages: [],
          hasImageQuestionContext,
          visualTaskContextPack,
        });
        if (shouldPrepareImageQuestionStableSource({ decision: visualTaskGatewayPreview, taskSwitchingDecision })) {
          const stableSourcePreparation = await prepareImageQuestionStableSourceContext({
            nodes: nodesForRequest,
            contextPack: visualTaskContextPack,
            selectedNodeIds: selectedNodeIdsForRun,
            focusedNodeId: focusedNodeIdForRun,
          });
          nodesForRequest = stableSourcePreparation.nodes;
          if (stableSourcePreparation.nodes !== config.nodes) {
            config.setNodes(stableSourcePreparation.nodes);
          }
          rawVisualTaskContextPack = await buildVisualTaskContextPack({
            userMessage: requestMessage,
            attachments: args.attachments,
            selectedNodeIds: selectedNodeIdsForRun,
            focusedNodeId: focusedNodeIdForRun,
            nodes: nodesForRequest,
            messages,
            resolveModelImageUrl: config.resolveModelImageUrl,
          });
          throwIfNativeAgentTurnCancelled(activeTurn);
          taskSwitchingDecision = decideTaskContextPolicy({
            userMessage: requestMessage,
            messageImageCount: rawVisualTaskContextPack.messageImages.length,
            selectedImageCount: rawVisualTaskContextPack.selectedImages.length,
            currentImageCandidateCount: rawVisualTaskContextPack.currentImageCandidates.length,
            recentVisualBriefTaskCount: rawVisualTaskContextPack.recentVisualBriefTasks.length,
            hasSourceReferenceNodeIds: hasVisualTaskContextPackSourceReferences(rawVisualTaskContextPack),
            hasImageGenerationSettings: Boolean(args.imageGenerationSettings),
            hasImageQuestionContext,
          });
          visualTaskContextPack = withImageQuestionStableSourceDiagnostics(
            pruneVisualTaskContextPackForSwitching(rawVisualTaskContextPack, taskSwitchingDecision),
            stableSourcePreparation.preparation
          );
          visualTaskGatewayPreview = decideVisualTaskRoute({
            userMessage: requestMessage,
            visualBriefReferenceImages: [],
            hasImageQuestionContext,
            visualTaskContextPack,
          });
        }
        const canvasContext = collectAgentCanvasContext({
          nodes: nodesForRequest,
          edges: config.edges,
          selectedNodeIds: selectedNodeIdsForRun,
          selectedEdgeIds: selectedEdgeIdsForRun,
          focusedNodeId: focusedNodeIdForRun,
          viewport: config.viewport,
        });
        const contextCandidates = buildAgentContextCandidates({
          activeTaskContext: taskCheckpoint?.activeTask,
          turnEnvelope,
          // Keep ambient candidates available to Brain even when the legacy gateway prunes them.
          visualTaskContextPack: rawVisualTaskContextPack,
        });
        const visualBriefInput: VisualBriefReferenceImageBuildResult =
          shouldSkipVisualBriefReferenceResolutionForRoute(visualTaskGatewayPreview, taskSwitchingDecision)
            ? { referenceImages: [] }
            : await buildVisualBriefReferenceImages({
                userMessage: requestMessage,
                userMessageId: userMessage.id,
                attachments: args.attachments,
                selectedNodeIds: selectedNodeIdsForRun,
                focusedNodeId: focusedNodeIdForRun,
                nodes: nodesForRequest,
                messages,
                resolveModelImageUrl: config.resolveModelImageUrl,
              });
        throwIfNativeAgentTurnCancelled(activeTurn);
        if (visualBriefInput.clarifyingQuestion) {
          setMessages([...nextConversation, createAssistantMessage(visualBriefInput.clarifyingQuestion)]);
          return;
        }
        const shouldSendVisualExecutionOptions = shouldSendVisualExecutionOptionsForRoute(
          visualTaskGatewayPreview,
          taskSwitchingDecision
        );
        const visualBriefTaskForRequest =
          shouldSendVisualExecutionOptions
            ? visualBriefInput.visualBriefTask ??
              (visualTaskContextPack.currentImageCandidates.length > 0
                ? {
                    taskId: `visual_brief_task_${Date.now()}_${crypto.randomUUID()}`,
                    intent: "visual_brief_continuation" as const,
                  }
                : undefined)
            : undefined;
        const visualBriefTaskBaseId =
          shouldSendVisualExecutionOptions
            ? visualBriefInput.visualBriefTaskBaseId ??
              visualTaskContextPack.currentImageCandidates.find((candidate) => candidate.visualBriefTaskId)?.visualBriefTaskId
            : undefined;
        const imageGenerationSettings =
          shouldSendVisualExecutionOptions
            ? mergeAgentImageGenerationSettings({
                composerSettings: args.imageGenerationSettings,
                contextSettings: visualBriefInput.imageGenerationSettings,
              })
            : undefined;
        const requestOptions = {
          webSearchEnabled: args.webSearchEnabled === true,
          ...(plannerModelSelection?.model ? { plannerModel: plannerModelSelection.model } : {}),
          ...(plannerModelSelection?.modelConfigId ? { plannerModelConfigId: plannerModelSelection.modelConfigId } : {}),
          ...(plannerModelSelection?.providerId ? { plannerProviderId: plannerModelSelection.providerId } : {}),
          ...(visualBriefInput.referenceImages.length > 0
            ? { visualBriefReferenceImages: visualBriefInput.referenceImages }
            : {}),
          ...(visualBriefInput.plannerMessage ? { visualBriefPlannerMessage: visualBriefInput.plannerMessage } : {}),
          ...(visualBriefInput.visualBriefCorrection
            ? { visualBriefCorrection: visualBriefInput.visualBriefCorrection }
            : {}),
          ...(visualBriefTaskForRequest ? { visualBriefTask: visualBriefTaskForRequest } : {}),
          ...(imageGenerationSettings ? { imageGenerationSettings } : {}),
          ...(hasVisualTaskContextPackImages(visualTaskContextPack)
            ? { visualTaskContextPack }
            : {}),
        };

        throwIfNativeAgentTurnCancelled(activeTurn);
        const response = await requestWorkflowAgentRun({
          message: requestMessage,
          canvasContext,
          conversation: conversationForRequest,
          options: {
            ...requestOptions,
            turnEnvelope,
            ...(taskCheckpoint?.activeTask ? { activeTaskContext: taskCheckpoint.activeTask } : {}),
            ...(contextCandidates.length > 0 ? { contextCandidates } : {}),
          },
        });
        throwIfNativeAgentTurnCancelled(activeTurn);
        const parsed = parseResponse(response);
        activeTurn.runId = parsed.run.id;
        const visualBriefTaskRefs = buildAssistantVisualBriefTaskRefs({
          assistantMessageId: parsed.assistantMessage.id,
          runId: parsed.run.id,
          userMessageId: userMessage.id,
          requestMessage,
          patches: parsed.patches,
          toolCalls: parsed.toolCalls,
          visualBriefTask: visualBriefTaskForRequest,
          visualBriefTaskBaseId,
          visualBriefTaskCorrectionOfNodeId: visualBriefInput.visualBriefTaskCorrectionOfNodeId,
          imageGenerationSettings,
        });
        const nativeImageGenerationNodeIds = parsed.requiresConfirmation
          ? []
          : collectNativeImageGenerationNodeIds(parsed.toolCalls, parsed.plan);
        nativeImageGenerationForRun = {
          runId: parsed.run.id,
          nodeIds: nativeImageGenerationNodeIds,
        };
        const assistantMessage = withNativeImageGenerationPlaceholders(
          withVisualBriefTaskRefs(parsed.assistantMessage, visualBriefTaskRefs),
          parsed.run.id,
          nativeImageGenerationNodeIds
        );
        const nextCheckpoint = buildTaskCheckpointFromResponse({
          response: parsed,
          envelope: turnEnvelope,
          previous: taskCheckpoint,
          generatedNodeIds: nativeImageGenerationNodeIds,
        });
        const assistantMessageWithTaskContext = nextCheckpoint
          ? { ...assistantMessage, taskCheckpoint: nextCheckpoint, contextDecision: nextCheckpoint.lastContextDecision }
          : assistantMessage;
        if (nextCheckpoint) setTaskCheckpoint(nextCheckpoint);
        setRuns((current) => [...current, parsed.run]);
        setActiveRun(parsed.run);
        setMessages((current) => [...current, assistantMessageWithTaskContext]);

        if (beforeSnapshot) {
          try {
            const initialStatus: AgentRunSnapshotStatus = parsed.requiresConfirmation
              ? "requires_confirmation"
              : parsed.plan.executionSteps?.length || parsed.patches.length > 0 || parsed.toolCalls.length > 0
                ? "running"
                : parsed.run.status;

            recordInitialRunSnapshot({
              runId: parsed.run.id,
              before: beforeSnapshot,
              patches: parsed.patches,
              toolCalls: parsed.toolCalls,
              summary: parsed.run.summary ?? parsed.plan.summary,
              status: initialStatus,
            });
          } catch (snapshotError) {
            const snapshotMessage =
              snapshotError instanceof Error ? snapshotError.message : "Unable to save undo snapshot for this Agent run.";
            config.addNotice(`这次 Agent run 无法保存撤销快照：${snapshotMessage}`);
          }
        }

        if ((parsed.plan.executionSteps?.length ?? 0) > 0) {
          setPendingPatches([]);
          setPendingToolCalls([]);
          setPendingRunId(null);
          await executeSequentialPlan(parsed.plan, parsed.run.id);
        } else if (parsed.requiresConfirmation && parsed.patches.length > 0) {
          setPendingPatches(parsed.patches);
          setPendingToolCalls(parsed.toolCalls);
          setPendingRunId(parsed.run.id);
          config.addNotice("Agent 生成了待确认的修改。");
        } else if (parsed.run.turnLifecycle?.phase === "proposed") {
          setPendingPatches([]);
          setPendingToolCalls([]);
          setPendingRunId(null);
        } else {
          setPendingPatches([]);
          setPendingToolCalls([]);
          setPendingRunId(null);
          await applyPatchesToCanvas(
            parsed.patches,
            parsed.toolCalls,
            parsed.run.id,
            parsed.plan.source === "brain" ? "brain" : undefined
          );
        }
      } catch (nextError) {
        if (isNativeAgentTurnCancelledError(nextError)) {
          setError(null);
          return;
        }
        const messageText = sanitizeAgentUiErrorMessage(nextError);
        setError(messageText);
        const failedNativeImageGenerationForRun = nativeImageGenerationForRun;
        if (failedNativeImageGenerationForRun?.nodeIds.length) {
          setMessages((current) =>
            failedNativeImageGenerationForRun
              ? failedNativeImageGenerationForRun.nodeIds.reduce(
                  (messages, nodeId) => markNativeImageGenerationFailed(messages, failedNativeImageGenerationForRun.runId, nodeId),
                  current
                )
              : current
          );
        }
        setMessages((current) => [...current, createAssistantErrorMessage(`出错了：${messageText}`)]);
      } finally {
        finishActiveTurn();
      }
    },
    [
      applyPatchesToCanvas,
      canvasAnalysis,
      captureBeforeRunSnapshot,
      config,
      executeSequentialPlan,
      isSending,
      messages,
      processUniversalDetailPageSessionMessage,
      recordInitialRunSnapshot,
      startUniversalDetailPageSession,
      taskCheckpoint,
      universalDetailPageSession,
    ]
  );

  const sendMessage = useCallback(
    async (
      message: string,
      options?: {
        requestMessage?: string;
        attachments?: AgentMessageAttachment[];
        imageGenerationSettings?: AgentImageGenerationSettings;
        webSearchEnabled?: boolean;
        plannerModel?: string;
        plannerModelConfigId?: string;
        plannerProviderId?: string;
      }
    ) => {
      await submitAgentMessage({
        displayMessage: message,
        requestMessage: options?.requestMessage ?? message,
        attachments: options?.attachments,
        imageGenerationSettings: options?.imageGenerationSettings,
        webSearchEnabled: options?.webSearchEnabled,
        plannerModel: options?.plannerModel,
        plannerModelConfigId: options?.plannerModelConfigId,
        plannerProviderId: options?.plannerProviderId,
      });
    },
    [submitAgentMessage]
  );

  const interrupt = useCallback(async () => {
    const activeTurn = activeNativeAgentTurnRef.current;
    const activeBatch = activeNativeImageBatchRef.current;
    if (!activeTurn && !activeBatch) return;

    if (activeTurn) activeTurn.cancelled = true;
    if (activeBatch) {
      activeBatch.cancelled = true;
      const pendingNodeIds = new Set(activeBatch.pendingNodeIds);
      const cancelledAt = new Date().toISOString();
      config.setNodes((current) =>
        current.map((node) =>
          pendingNodeIds.has(node.id) && node.data.status !== "success"
            ? {
                ...node,
                data: {
                  ...node.data,
                  status: "cancelled",
                  runningStartedAt: undefined,
                  canCancelGeneration: false,
                  error: {
                    message: "用户已停止当前图片生成任务。",
                    code: "image_generation_cancelled",
                    at: cancelledAt,
                  },
                },
              }
            : node
        )
      );
      const batchRunId = activeBatch.runId;
      if (batchRunId) {
        setMessages((current) =>
          Array.from(pendingNodeIds).reduce(
            (messages, nodeId) => markNativeImageGenerationCancelled(messages, batchRunId, nodeId),
            current
          )
        );
      }
      if (activeBatch.activeNodeId) config.cancelImageGeneration?.(activeBatch.activeNodeId);
    }

    setIsSending(false);
    setError(null);
    setMessages((current) => [...current, createAssistantMessage("已停止当前任务，已完成的图片和画布节点会保留。")]);
    config.addNotice("已停止当前 Agent 任务。");
  }, [config]);

  const chooseSkillSessionOption = useCallback(
    async (value: string) => {
      await sendMessage(value, { requestMessage: value });
    },
    [sendMessage]
  );

  const retryRun = useCallback(
    async (runId: string) => {
      const entry = runHistoryEntries.find((item) => item.runId === runId);
      if (!entry || entry.historyKind !== "run") {
        const message = "找不到可重试的 Agent run 记录。";
        setError(message);
        config.addNotice(message);
        return;
      }

      if (!entry.retryable) {
        const message = entry.retryHint || "这次失败不适合直接重试，请先修正输入或当前画布上下文。";
        config.addNotice(message);
        setMessages((current) => [...current, createAssistantMessage(message, runId)]);
        return;
      }

      if (entry.relatedNodeIds?.length) {
        const currentNodeIds = new Set(latestNodesRef.current.map((node) => node.id));
        const missingNodeIds = entry.relatedNodeIds.filter((nodeId) => !currentNodeIds.has(nodeId));
        if (missingNodeIds.length > 0) {
          const message = "无法重试，因为原始节点已经不存在。请重新选择节点后再试。";
          setError(message);
          config.addNotice(message);
          setMessages((current) => [...current, createAssistantMessage(message, runId)]);
          return;
        }
      }

      let selectionOverride: CanvasSelectionState | undefined;
      if (entry.relatedNodeIds?.length) {
        const currentNodes = latestNodesRef.current;
        const retryNodeId =
          entry.relatedNodeIds.find((nodeId) => currentNodes.find((node) => node.id === nodeId)?.data.kind === "image") ??
          entry.relatedNodeIds.find((nodeId) => currentNodes.some((node) => node.id === nodeId));

        if (retryNodeId) {
          selectionOverride = {
            selectedNodeIds: [retryNodeId],
            selectedEdgeIds: [],
            focusedNodeId: retryNodeId,
          };
          config.setSelectedNodeIds?.([retryNodeId]);
          config.setSelectedEdgeIds?.([]);
          config.setFocusedNodeId?.(retryNodeId);
        }
      }

      if (!selectionOverride && entry.templateId === "image_variant_exploration_flow") {
        const currentNodes = latestNodesRef.current;
        const fallbackImageNode = currentNodes.find((node) => node.data.kind === "image");
        if (fallbackImageNode) {
          selectionOverride = {
            selectedNodeIds: [fallbackImageNode.id],
            selectedEdgeIds: [],
            focusedNodeId: fallbackImageNode.id,
          };
          config.setSelectedNodeIds?.([fallbackImageNode.id]);
          config.setSelectedEdgeIds?.([]);
          config.setFocusedNodeId?.(fallbackImageNode.id);
        }
      }

      const displayMessage = entry.isUndone
        ? `重新发起：${entry.originalUserMessage}`
        : entry.retryPrompt || `重试：${entry.originalUserMessage}`;
      await submitAgentMessage({
        displayMessage,
        requestMessage: entry.originalUserMessage,
        selectionOverride,
      });
    },
    [config, runHistoryEntries, submitAgentMessage]
  );

  const clearRunHistory = useCallback(() => {
    setHiddenRunHistoryIds(runHistoryEntries.map((entry) => entry.runId));
    setLocalRunHistoryEntries([]);
    clearAgentRunHistory(config.workflowName);
    config.addNotice("已清空最近执行记录。");
  }, [config, runHistoryEntries]);

  const confirmPendingPatches = useCallback(async () => {
    if (pendingPatches.length === 0) return;

    const patches = [...pendingPatches];
    const toolCalls = [...pendingToolCalls];
    const runId = pendingRunId;
    setPendingPatches([]);
    setPendingToolCalls([]);
    setPendingRunId(null);

    try {
      await applyPatchesToCanvas(patches, toolCalls, runId ?? undefined);
    } catch (nextError) {
      const messageText = nextError instanceof Error ? nextError.message : "Agent patch apply failed";
      setMessages((current) => [
        ...current,
        createAssistantErrorMessage(`确认应用失败，已回滚改动：${messageText}`),
      ]);
    }
  }, [applyPatchesToCanvas, pendingPatches, pendingRunId, pendingToolCalls]);

  const rejectPendingPatches = useCallback(() => {
    if (pendingPatches.length === 0) return;

    setPendingPatches([]);
    setPendingToolCalls([]);
    setPendingRunId(null);
    config.addNotice("已取消待确认的 Agent 画布修改。");
    setMessages((current) => [
      ...current,
      createAssistantMessage("已取消这次 Agent run 的待确认画布修改。", pendingRunId ?? undefined),
    ]);
    if (pendingRunId) {
      updateRunState(pendingRunId, (run) => ({
        ...run,
        status: "failed",
        completedAt: new Date().toISOString(),
        summary: run.summary ?? "已取消这次 Agent run 的待确认画布修改。",
      }));
      finalizeRunSnapshot(pendingRunId, { status: "failed" });
    }
  }, [config, finalizeRunSnapshot, pendingPatches.length, pendingRunId, updateRunState]);

  const lastAgentRunSnapshot = agentRunHistory[0] ?? null;
  const activeRunSnapshot = useMemo(() => {
    if (!activeRun) return lastAgentRunSnapshot;
    return agentRunHistory.find((snapshot) => snapshot.runId === activeRun.id) ?? null;
  }, [activeRun, agentRunHistory, lastAgentRunSnapshot]);

  const hasCanvasChangedSinceActiveRun = useMemo(() => {
    if (!activeRunSnapshot || activeRunSnapshot.status === "undone" || !activeRunSnapshot.afterHash) {
      return false;
    }

    return computeCanvasHash(config.nodes, config.edges) !== activeRunSnapshot.afterHash;
  }, [activeRunSnapshot, config.edges, config.nodes]);

  const clearCurrentAgentRuntimeState = useCallback(() => {
    setRuns([]);
    setActiveRun(null);
    setPendingPatches([]);
    setPendingToolCalls([]);
    setPendingRunId(null);
    setError(null);
    setUniversalDetailPageSession(null);
  }, []);

  const createChatSession = useCallback(() => {
    if (!projectId || loadedAgentChatProjectId !== projectId) {
      addNotice("Agent 会话还在加载，请稍后再新建。");
      return;
    }
    if (isSending) {
      addNotice("Agent 正在回复，完成后再新建会话。");
      return;
    }
    if (pendingPatches.length > 0) {
      addNotice("请先确认或放弃待应用的 Agent 修改，再新建会话。");
      return;
    }
    if (messages.length === 0 && activeChatSessionId) {
      addNotice("当前已经是新会话。");
      return;
    }

    const nextSession = createEmptyAgentChatSession();
    setChatSessions((currentSessions) => {
      const syncedSessions = currentSessions.map((session) =>
        session.id === activeChatSessionId
          ? {
              ...session,
              title: deriveAgentChatSessionTitle(messages, session.title || "新会话"),
              updatedAt: new Date().toISOString(),
              messages,
              ...(taskCheckpoint
                ? { taskCheckpoint, activeTaskContext: taskCheckpoint.activeTask }
                : { taskCheckpoint: undefined, activeTaskContext: undefined }),
            }
          : session
      );
      return [nextSession, ...syncedSessions];
    });
    setActiveChatSessionId(nextSession.id);
    setMessages([]);
    setTaskCheckpoint(undefined);
    clearCurrentAgentRuntimeState();
  }, [
    activeChatSessionId,
    addNotice,
    clearCurrentAgentRuntimeState,
    isSending,
    loadedAgentChatProjectId,
    messages,
    pendingPatches.length,
    projectId,
    taskCheckpoint,
  ]);

  const switchChatSession = useCallback(
    (sessionId: string) => {
      if (!projectId || loadedAgentChatProjectId !== projectId) {
        addNotice("Agent 会话还在加载，请稍后再切换。");
        return;
      }
      if (isSending) {
        addNotice("Agent 正在回复，完成后再切换会话。");
        return;
      }
      if (pendingPatches.length > 0) {
        addNotice("请先确认或放弃待应用的 Agent 修改，再切换会话。");
        return;
      }

      const targetSession = chatSessions.find((session) => session.id === sessionId);
      if (!targetSession || targetSession.id === activeChatSessionId) return;

      setChatSessions((currentSessions) =>
        currentSessions.map((session) =>
          session.id === activeChatSessionId
            ? {
                ...session,
                title: deriveAgentChatSessionTitle(messages, session.title || "新会话"),
                updatedAt: new Date().toISOString(),
                messages,
                ...(taskCheckpoint
                  ? { taskCheckpoint, activeTaskContext: taskCheckpoint.activeTask }
                  : { taskCheckpoint: undefined, activeTaskContext: undefined }),
              }
            : session
        )
      );
      setActiveChatSessionId(targetSession.id);
      setMessages(targetSession.messages);
      setTaskCheckpoint(resolveSessionTaskCheckpoint(targetSession));
      clearCurrentAgentRuntimeState();
    },
    [
      activeChatSessionId,
      addNotice,
      chatSessions,
      clearCurrentAgentRuntimeState,
      isSending,
      loadedAgentChatProjectId,
      messages,
      pendingPatches.length,
      projectId,
      taskCheckpoint,
    ]
  );

  const deleteChatSession = useCallback(
    (sessionId: string) => {
      if (!projectId || loadedAgentChatProjectId !== projectId) {
        addNotice("Agent 会话还在加载，请稍后再删除。");
        return;
      }
      if (isSending) {
        addNotice("Agent 正在回复，完成后再删除会话。");
        return;
      }
      if (pendingPatches.length > 0) {
        addNotice("请先确认或放弃待应用的 Agent 修改，再删除会话。");
        return;
      }

      const targetSession = chatSessions.find((session) => session.id === sessionId);
      if (!targetSession) return;

      const syncedSessions = chatSessions.map((session) =>
        session.id === activeChatSessionId
          ? {
              ...session,
              title: deriveAgentChatSessionTitle(messages, session.title || "新会话"),
              updatedAt: new Date().toISOString(),
              messages,
              ...(taskCheckpoint
                ? { taskCheckpoint, activeTaskContext: taskCheckpoint.activeTask }
                : { taskCheckpoint: undefined, activeTaskContext: undefined }),
            }
          : session
      );
      const remainingSessions = syncedSessions.filter((session) => session.id !== sessionId);
      const nextActiveSession =
        sessionId === activeChatSessionId
          ? remainingSessions[0] ?? createEmptyAgentChatSession()
          : syncedSessions.find((session) => session.id === activeChatSessionId) ?? remainingSessions[0] ?? createEmptyAgentChatSession();
      const nextSessions = remainingSessions.length > 0 ? remainingSessions : [nextActiveSession];

      setChatSessions(nextSessions);
      setActiveChatSessionId(nextActiveSession.id);
      if (nextActiveSession.id !== activeChatSessionId) {
        setMessages(nextActiveSession.messages);
        setTaskCheckpoint(resolveSessionTaskCheckpoint(nextActiveSession));
        clearCurrentAgentRuntimeState();
      }
      addNotice("Agent 历史会话已删除。");
    },
    [
      activeChatSessionId,
      addNotice,
      chatSessions,
      clearCurrentAgentRuntimeState,
      isSending,
      loadedAgentChatProjectId,
      messages,
      pendingPatches.length,
      projectId,
      taskCheckpoint,
    ]
  );

  const refreshChatSessions = useCallback(async () => {
    if (!projectId) {
      addNotice("当前项目还没有可刷新的 Agent 历史。");
      return;
    }
    if (isSending) {
      addNotice("Agent 正在回复，完成后再刷新历史会话。");
      return;
    }
    if (pendingPatches.length > 0) {
      addNotice("请先确认或放弃待应用的 Agent 修改，再刷新历史会话。");
      return;
    }

    try {
      const projectAgentChat = await readProjectAgentChatFromServer(projectId);
      setChatSessions(projectAgentChat.sessions);
      setActiveChatSessionId(projectAgentChat.activeSessionId);
      setTaskCheckpoint(
        resolveSessionTaskCheckpoint(
          projectAgentChat.sessions.find((session) => session.id === projectAgentChat.activeSessionId)
        )
      );
      setMessages(projectAgentChat.messages);
      setLoadedAgentChatProjectId(projectId);
      agentChatLastSavedSignatureRef.current = createAgentChatSignature(
        projectAgentChat.activeSessionId,
        projectAgentChat.sessions
      );
      addNotice("Agent 历史会话已刷新。");
    } catch (error) {
      console.warn("[workflow-agent] failed to refresh project agent chat", error);
      addNotice("Agent 历史会话刷新失败。");
    }
  }, [addNotice, isSending, pendingPatches.length, projectId]);

  return {
    messages,
    chatSessions,
    activeChatSessionId,
    runs,
    activeRun,
    activeRunSnapshot,
    lastAgentRunSnapshot,
    agentRunHistory,
    runHistoryEntries,
    undoneRunIds,
    pendingPatches,
    isSending,
    error,
    selectionSummary,
    canvasAnalysis,
    hasCanvasChangedSinceActiveRun,
    activeSkillSession,
    setPlannerModelSelection,
    chooseSkillSessionOption,
    createChatSession,
    switchChatSession,
    deleteChatSession,
    refreshChatSessions,
    sendMessage,
    interrupt,
    retryRun,
    clearRunHistory,
    confirmPendingPatches,
    rejectPendingPatches,
    undoLastRun,
    restoreRunBefore,
    executeFrontendToolCalls,
  };
}
