import type { AgentActiveTaskContext, AgentContextCandidate, AgentTurnEnvelope } from "./agent-task-context";
import type { VisualTaskContextImage, VisualTaskContextPack } from "./visual-task-context-pack";

type CandidateBuildInput = {
  activeTaskContext?: AgentActiveTaskContext;
  turnEnvelope?: AgentTurnEnvelope;
  visualTaskContextPack?: VisualTaskContextPack;
};

const AUTHORITY_RANK: Record<AgentContextCandidate["authority"], number> = {
  explicit: 5,
  selected: 4,
  task: 3,
  ambient: 2,
  memory: 1,
};

const SOURCE_RANK: Record<AgentContextCandidate["source"], number> = {
  current_user_message: 100,
  explicit_message_image: 90,
  explicit_node_reference: 80,
  selected_canvas_image: 70,
  original_reference: 60,
  previous_generated_result: 50,
  active_task_baseline: 40,
  ambient_canvas_image: 20,
  long_term_preference: 10,
};

function normalizeReferenceId(value: string) {
  const trimmed = value.trim();
  return trimmed.startsWith("node:") ? trimmed.slice(5) : trimmed;
}

function isReadableImage(image: VisualTaskContextImage) {
  return Boolean(image.imageUrl?.trim() && !image.imageUrl.trim().toLowerCase().startsWith("blob:"));
}

function candidateFromImage(input: {
  image: VisualTaskContextImage;
  source: AgentContextCandidate["source"];
  authority: AgentContextCandidate["authority"];
  explicitReferenceOrder?: number;
}): AgentContextCandidate {
  const { image, source, authority, explicitReferenceOrder } = input;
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
    ...(explicitReferenceOrder !== undefined ? { explicitReferenceOrder } : {}),
    ...(image.priority !== undefined ? { priority: image.priority } : {}),
    readable,
    status: readable ? (image.isGenerated ? "completed" : "available") : "unreadable",
    ...(image.reason ? { reason: image.reason } : {}),
  };
}

function shouldIncomingEvidenceWin(existing: AgentContextCandidate, incoming: AgentContextCandidate) {
  const authorityDelta = AUTHORITY_RANK[incoming.authority] - AUTHORITY_RANK[existing.authority];
  if (authorityDelta !== 0) return authorityDelta > 0;
  return SOURCE_RANK[incoming.source] > SOURCE_RANK[existing.source];
}

function mergeCandidateEvidence(existing: AgentContextCandidate, incoming: AgentContextCandidate) {
  const incomingWins = shouldIncomingEvidenceWin(existing, incoming);
  const primary = incomingWins ? incoming : existing;
  const secondary = incomingWins ? existing : incoming;
  const priorities = [existing.priority, incoming.priority].filter(
    (value): value is number => value !== undefined
  );

  return {
    ...secondary,
    ...primary,
    taskId: primary.taskId ?? secondary.taskId,
    nodeId: primary.nodeId ?? secondary.nodeId,
    label: primary.label ?? secondary.label,
    summary: primary.summary ?? secondary.summary,
    explicitReferenceOrder: incoming.explicitReferenceOrder ?? existing.explicitReferenceOrder,
    lineageOrder: existing.lineageOrder ?? incoming.lineageOrder,
    ...(priorities.length > 0 ? { priority: Math.max(...priorities) } : {}),
    readable: existing.readable || incoming.readable,
    status:
      existing.readable || incoming.readable
        ? existing.status === "completed" || incoming.status === "completed"
          ? "completed"
          : "available"
        : primary.status,
  } satisfies AgentContextCandidate;
}

export function buildAgentContextCandidates(input: CandidateBuildInput): AgentContextCandidate[] {
  const candidates: AgentContextCandidate[] = [];

  const append = (candidate: AgentContextCandidate) => {
    if (!candidate.candidateId) return;
    const existingIndex = candidates.findIndex((item) => item.candidateId === candidate.candidateId);
    if (existingIndex >= 0) {
      candidates[existingIndex] = mergeCandidateEvidence(candidates[existingIndex], candidate);
      return;
    }
    if (candidates.length >= 32) return;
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

    for (const [index, nodeId] of task.originalReferenceNodeIds.entries()) {
      append({
        candidateId: normalizeReferenceId(nodeId),
        source: "original_reference",
        authority: "task",
        taskId: task.taskId,
        nodeId,
        lineageOrder: index + 1,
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
  for (const [index, image] of (pack?.messageImages ?? []).entries()) {
    append(
      candidateFromImage({
        image,
        source: "explicit_message_image",
        authority: "explicit",
        explicitReferenceOrder: index + 1,
      })
    );
  }
  for (const image of pack?.selectedImages ?? []) {
    append(candidateFromImage({ image, source: "selected_canvas_image", authority: "selected" }));
  }
  for (const image of pack?.currentImageCandidates ?? []) {
    append(
      candidateFromImage({
        image,
        source: image.isGenerated ? "previous_generated_result" : "ambient_canvas_image",
        authority: image.isGenerated ? "task" : "ambient",
      })
    );
  }

  for (const [index, nodeId] of (input.turnEnvelope?.explicitNodeReferenceIds ?? []).entries()) {
    append({
      candidateId: normalizeReferenceId(nodeId),
      source: "explicit_node_reference",
      authority: "explicit",
      nodeId,
      explicitReferenceOrder: index + 1,
      readable: false,
      status: "available",
      reason: "用户在本轮明确引用的画布节点。",
    });
  }

  return candidates;
}
