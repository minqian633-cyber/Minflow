import type { AgentActiveTaskContext, AgentContextCandidate, AgentTurnEnvelope } from "./agent-task-context";
import type { VisualTaskContextImage, VisualTaskContextPack } from "./visual-task-context-pack";

type CandidateBuildInput = {
  activeTaskContext?: AgentActiveTaskContext;
  turnEnvelope?: AgentTurnEnvelope;
  visualTaskContextPack?: VisualTaskContextPack;
};

function normalizeReferenceId(value: string) {
  const trimmed = value.trim();
  return trimmed.startsWith("node:") ? trimmed.slice(5) : trimmed;
}

function isReadableImage(image: VisualTaskContextImage) {
  return Boolean(image.imageUrl?.trim() && !image.imageUrl.trim().toLowerCase().startsWith("blob:"));
}

function candidateFromImage(
  image: VisualTaskContextImage,
  source: AgentContextCandidate["source"],
  authority: AgentContextCandidate["authority"],
  order?: number
): AgentContextCandidate {
  const candidateId = normalizeReferenceId(image.nodeId ?? image.imageId);
  const readable = isReadableImage(image);
  return {
    candidateId,
    source,
    authority,
    ...(image.nodeId ? { nodeId: image.nodeId } : {}),
    ...(image.label || image.title ? { label: image.label ?? image.title } : {}),
    ...(image.visualBriefSummary?.finalImagePromptSummary
      ? { summary: image.visualBriefSummary.finalImagePromptSummary }
      : {}),
    ...(order !== undefined ? { order } : {}),
    readable,
    status: readable ? (image.isGenerated ? "completed" : "available") : "unreadable",
    ...(image.reason ? { reason: image.reason } : {}),
  };
}

export function buildAgentContextCandidates(input: CandidateBuildInput): AgentContextCandidate[] {
  const candidates: AgentContextCandidate[] = [];
  const seen = new Set<string>();

  const append = (candidate: AgentContextCandidate) => {
    if (!candidate.candidateId) return;
    const existingIndex = candidates.findIndex((item) => item.candidateId === candidate.candidateId);
    if (existingIndex >= 0) {
      const existing = candidates[existingIndex];
      candidates[existingIndex] = {
        ...existing,
        ...candidate,
        authority: existing.authority === "explicit" ? existing.authority : candidate.authority,
        source: existing.authority === "explicit" ? existing.source : candidate.source,
        readable: existing.readable || candidate.readable,
        status: existing.readable || !candidate.readable ? existing.status : candidate.status,
        ...(existing.label || !candidate.label ? {} : { label: candidate.label }),
        ...(existing.summary || !candidate.summary ? {} : { summary: candidate.summary }),
      };
      return;
    }
    if (candidates.length >= 32) return;
    seen.add(candidate.candidateId);
    candidates.push(candidate);
  };

  const task = input.activeTaskContext;
  if (task) {
    append({
      candidateId: `task:${task.taskId}`,
      source: "active_task_baseline",
      authority: "task",
      taskId: task.taskId,
      label: "当前任务基线",
      summary: task.goalSummary ?? task.originalUserGoal,
      readable: true,
      status: task.status === "failed" ? "failed" : "available",
      reason: "活动任务基线只用于理解当前目标，不会自动变成图片参考。",
    });

    for (const [order, nodeId] of task.originalReferenceNodeIds.entries()) {
      append({
        candidateId: normalizeReferenceId(nodeId),
        source: "original_reference",
        authority: "task",
        taskId: task.taskId,
        nodeId,
        order,
        readable: false,
        status: "available",
        reason: "原始参考图；只有 Brain 明确选择时才进入新节点的输入。",
      });
    }
    for (const nodeId of task.latestGeneratedNodeIds) {
      append({
        candidateId: normalizeReferenceId(nodeId),
        source: "previous_generated_result",
        authority: "task",
        taskId: task.taskId,
        nodeId,
        readable: false,
        status: "completed",
        reason: "当前任务上一轮生成结果。",
      });
    }
  }

  const pack = input.visualTaskContextPack;
  for (const [order, image] of (pack?.messageImages ?? []).entries()) {
    append(candidateFromImage(image, "explicit_message_image", "explicit", order));
  }
  for (const [order, image] of (pack?.selectedImages ?? []).entries()) {
    append(candidateFromImage(image, "selected_canvas_image", "selected", order));
  }
  for (const image of pack?.currentImageCandidates ?? []) {
    append(
      candidateFromImage(
        image,
        image.isGenerated ? "previous_generated_result" : "ambient_canvas_image",
        image.isGenerated ? "task" : "ambient",
        image.priority !== undefined ? Math.max(0, Math.floor(image.priority)) : undefined
      )
    );
  }

  for (const nodeId of input.turnEnvelope?.explicitNodeReferenceIds ?? []) {
    const candidate = candidates.find((item) => item.candidateId === normalizeReferenceId(nodeId));
    if (candidate) {
      candidate.authority = "explicit";
      candidate.source = "explicit_node_reference";
    } else {
      append({
        candidateId: normalizeReferenceId(nodeId),
        source: "explicit_node_reference",
        authority: "explicit",
        nodeId,
        readable: false,
        status: "available",
        reason: "用户在本轮明确引用的画布节点。",
      });
    }
  }

  return candidates;
}
