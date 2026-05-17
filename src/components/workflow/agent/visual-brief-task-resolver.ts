import type { AgentMessage, VisualBriefTaskRef } from "./agent-types";
import type { WorkflowCanvasNode } from "../workflow-types";

export type VisualBriefTaskTargetMode =
  | "new_visual_brief"
  | "task_continuation"
  | "task_correction"
  | "fallback"
  | "ask_clarify";

export type VisualBriefTaskTargetResolution = {
  mode: VisualBriefTaskTargetMode;
  targetTask?: VisualBriefTaskRef;
  targetNodeId?: string;
  reason: string;
};

export type VisualBriefTaskTargetResolverInput = {
  userMessage: string;
  hasNewReferenceImages: boolean;
  selectedNodeIds?: string[];
  focusedNodeId?: string | null;
  nodes: WorkflowCanvasNode[];
  recentTaskRefs: VisualBriefTaskRef[];
};

function normalizeMessage(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

function includesAny(normalizedMessage: string, keywords: string[]) {
  return keywords.some((keyword) => normalizedMessage.includes(keyword.toLowerCase()));
}

export function mentionsPreviousVisualBriefTask(message: string) {
  const normalized = normalizeMessage(message);
  return includesAny(normalized, [
    "刚最后",
    "剛最後",
    "最后一次",
    "最後一次",
    "最后的要求",
    "最後的要求",
    "最后要求",
    "最後要求",
    "最后",
    "最後",
    "刚才",
    "剛才",
    "刚刚",
    "剛剛",
    "上次",
    "上一轮",
    "上一輪",
    "上一版",
    "上版",
    "之前",
    "前面",
    "previous",
    "last",
  ]);
}

export function explicitlyUsesCurrentReferenceImages(message: string) {
  const normalized = normalizeMessage(message);
  return includesAny(normalized, [
    "这组参考图",
    "這組參考圖",
    "这组图",
    "這組圖",
    "这组图片",
    "這組圖片",
    "这些参考图",
    "這些參考圖",
    "这些图",
    "這些圖",
    "这几张",
    "這幾張",
    "这几张图",
    "這幾張圖",
    "这几张图片",
    "這幾張圖片",
    "参考这几张",
    "參考這幾張",
    "参考这些",
    "參考這些",
    "currentreferences",
    "thesereferences",
  ]);
}

export function explicitlyTargetsSelectedVisualBrief(message: string) {
  const normalized = normalizeMessage(message);
  return includesAny(normalized, [
    "选中的这张",
    "選中的這張",
    "选中这张",
    "選中這張",
    "当前这张",
    "當前這張",
    "这张图",
    "這張圖",
    "这张不对",
    "這張不對",
    "这张",
    "這張",
    "这个结果",
    "這個結果",
    "这个图",
    "這個圖",
    "基于这个结果",
    "基於這個結果",
    "基于选中",
    "基於選中",
    "selected",
    "thisimage",
    "thisresult",
  ]);
}

export function hasVisualBriefCorrectionSignal(message: string) {
  const normalized = normalizeMessage(message);
  return includesAny(normalized, [
    "不对",
    "不對",
    "不行",
    "错了",
    "錯了",
    "没按",
    "沒按",
    "没有按",
    "沒有按",
    "不像",
    "变了",
    "變了",
    "偏了",
    "修正",
    "修改",
    "不是纯白",
    "不是純白",
    "不够白",
    "不夠白",
    "留白不够",
    "留白不夠",
    "角度不像",
    "摆放不像",
    "擺放不像",
    "构图不像",
    "構圖不像",
    "wrong",
    "fix",
    "correct",
  ]);
}

export function hasVisualBriefRegenerateSignal(message: string) {
  const normalized = normalizeMessage(message);
  return includesAny(normalized, [
    "重新生成",
    "重新生图",
    "重新出图",
    "重做",
    "再生成",
    "再出",
    "再来",
    "再來",
    "再做",
    "继续生成",
    "繼續生成",
    "多生成",
    "regenerate",
    "retry",
    "again",
    "moreimages",
  ]);
}

function getNodeVisualBriefTaskId(node: WorkflowCanvasNode | undefined) {
  if (!node || node.data.kind !== "image") return undefined;
  return node.data.visualBrief?.taskId;
}

function hasUsableVisualBrief(node: WorkflowCanvasNode | undefined) {
  if (!node || node.data.kind !== "image") return false;
  return Boolean(node.data.visualBrief?.finalImagePrompt?.trim() && node.data.visualBrief.sourceReferenceNodeIds.length > 0);
}

export function collectVisualBriefTaskRefs(messages: AgentMessage[]): VisualBriefTaskRef[] {
  return messages.flatMap((message) =>
    (message.visualBriefTaskRefs ?? []).map((taskRef) => ({
      ...taskRef,
      assistantMessageId: taskRef.assistantMessageId ?? message.id,
      runId: taskRef.runId ?? message.runId,
    }))
  );
}

function getLatestTaskRef(taskRefs: VisualBriefTaskRef[]) {
  return taskRefs
    .map((taskRef, index) => ({ taskRef, index }))
    .sort((left, right) => {
      const timeDelta =
        new Date(left.taskRef.createdAt).getTime() - new Date(right.taskRef.createdAt).getTime();
      return timeDelta || left.index - right.index;
    })
    .at(-1)?.taskRef;
}

function findTaskByTaskId(taskRefs: VisualBriefTaskRef[], taskId: string | undefined) {
  if (!taskId) return undefined;
  return taskRefs.find((taskRef) => taskRef.taskId === taskId);
}

function findTaskByNodeId(taskRefs: VisualBriefTaskRef[], nodeId: string | undefined) {
  if (!nodeId) return undefined;
  return taskRefs.find(
    (taskRef) =>
      taskRef.primaryGeneratedNodeId === nodeId ||
      taskRef.generatedNodeIds.includes(nodeId) ||
      taskRef.correctionOfNodeId === nodeId
  );
}

function findSelectedTask(input: VisualBriefTaskTargetResolverInput) {
  const nodesById = new Map(input.nodes.map((node) => [node.id, node]));
  const candidates = [...(input.selectedNodeIds ?? []), input.focusedNodeId]
    .filter((nodeId): nodeId is string => Boolean(nodeId))
    .filter((nodeId, index, list) => list.indexOf(nodeId) === index);

  for (const nodeId of candidates) {
    const node = nodesById.get(nodeId);
    const taskFromNode = findTaskByTaskId(input.recentTaskRefs, getNodeVisualBriefTaskId(node));
    if (taskFromNode) return { task: taskFromNode, nodeId };

    const taskFromGeneratedNode = findTaskByNodeId(input.recentTaskRefs, nodeId);
    if (taskFromGeneratedNode) return { task: taskFromGeneratedNode, nodeId };

    if (hasUsableVisualBrief(node)) return { nodeId };
  }

  return null;
}

function collectFallbackVisualBriefNodes(nodes: WorkflowCanvasNode[]) {
  return nodes.filter((node) => hasUsableVisualBrief(node));
}

export function resolveVisualBriefTaskTarget(
  input: VisualBriefTaskTargetResolverInput
): VisualBriefTaskTargetResolution {
  const selectedTarget = findSelectedTask(input);
  const latestTask = getLatestTaskRef(input.recentTaskRefs);
  const hasPreviousSignal = mentionsPreviousVisualBriefTask(input.userMessage);
  const hasCurrentReferenceSignal = explicitlyUsesCurrentReferenceImages(input.userMessage);
  const hasSelectedSignal = explicitlyTargetsSelectedVisualBrief(input.userMessage);
  const hasCorrectionSignal = hasVisualBriefCorrectionSignal(input.userMessage);
  const hasRegenerateSignal = hasVisualBriefRegenerateSignal(input.userMessage);

  if (input.hasNewReferenceImages && (!hasPreviousSignal || hasCurrentReferenceSignal)) {
    return {
      mode: "new_visual_brief",
      reason: hasCurrentReferenceSignal
        ? "current referenced images were explicitly named as the target group"
        : "new reference images were provided without an explicit previous-task request",
    };
  }

  if (hasSelectedSignal && selectedTarget) {
    return {
      mode: hasCorrectionSignal ? "task_correction" : "task_continuation",
      targetTask: selectedTarget.task,
      targetNodeId: selectedTarget.nodeId,
      reason: "user explicitly targeted the selected/current result",
    };
  }

  if ((hasPreviousSignal || hasRegenerateSignal) && latestTask) {
    return {
      mode: hasCorrectionSignal ? "task_correction" : "task_continuation",
      targetTask: latestTask,
      targetNodeId: latestTask.primaryGeneratedNodeId ?? latestTask.generatedNodeIds[0],
      reason: "resolved from the latest VisualBriefTaskRef in agent conversation order",
    };
  }

  if (selectedTarget) {
    return {
      mode: "fallback",
      targetTask: selectedTarget.task,
      targetNodeId: selectedTarget.nodeId,
      reason: "fallback to selected visual brief node because no taskRef matched",
    };
  }

  const fallbackVisualBriefNodes = collectFallbackVisualBriefNodes(input.nodes);
  if ((hasPreviousSignal || hasRegenerateSignal || hasCorrectionSignal) && fallbackVisualBriefNodes.length === 1) {
    return {
      mode: "fallback",
      targetNodeId: fallbackVisualBriefNodes[0].id,
      reason: "fallback to the only legacy visual brief node because no taskRef exists",
    };
  }

  if ((hasPreviousSignal || hasRegenerateSignal || hasCorrectionSignal) && fallbackVisualBriefNodes.length > 1) {
    return {
      mode: "ask_clarify",
      reason: "multiple legacy visual brief nodes exist and no persisted taskRef can identify the intended task",
    };
  }

  return {
    mode: "fallback",
    reason: "no visual brief task target could be resolved",
  };
}
