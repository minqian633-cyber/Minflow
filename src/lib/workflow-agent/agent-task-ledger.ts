import type { AgentBrainTurnMemory } from "./agent-brain-turn-memory";
import {
  agentActiveTaskContextSchema,
  agentContextDecisionSchema,
  agentTaskCheckpointSchema,
  type AgentActiveTaskContext,
  type AgentContextDecision,
  type AgentTaskCheckpoint,
  type AgentTaskKind,
  type AgentTaskStage,
  type AgentTurnEnvelope,
} from "./agent-task-context";

type BrainTaskLedgerInput = {
  turnId: string;
  brainTurn: AgentBrainTurnMemory;
  activeTaskId?: string;
  createdAt?: string;
};

type TaskDecisionUpdateInput = {
  previous?: AgentActiveTaskContext;
  envelope: AgentTurnEnvelope;
  decision: AgentContextDecision;
  originalReferenceNodeIds?: string[];
  latestGeneratedNodeIds?: string[];
  pendingPlanId?: string;
  goalSummary?: string;
  semanticTarget?: string;
  now?: string;
};

type TaskOutputUpdateInput = {
  task: AgentActiveTaskContext;
  generatedNodeIds: string[];
  now?: string;
};

function uniqueIds(values: string[], max = 16) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).slice(0, max);
}

function createTaskId(turnId: string) {
  return `agent_task_${turnId}`;
}

function resolveBrainTaskRelation(memory: AgentBrainTurnMemory): AgentContextDecision["taskRelation"] {
  if (memory.decision === "reply") return "answer_only";
  if (memory.decision === "clarify") return "unclear";

  switch (memory.contextUsage.lineageMode) {
    case "refine_latest":
      return "refine_latest";
    case "reuse_original_references":
      return "regenerate_from_original";
    case "explicit_references":
      return memory.contextUsage.usePendingPlan ? "reference_composition" : "new_task";
    default:
      return memory.contextUsage.usePendingPlan ? "continue_active_task" : "new_task";
  }
}

function resolveBrainTaskKind(memory: AgentBrainTurnMemory): AgentTaskKind {
  switch (memory.contextUsage.lineageMode) {
    case "refine_latest":
      return "refine_latest";
    case "reuse_original_references":
      return "regenerate_from_original";
    case "explicit_references":
      return "reference_image_generation";
    default:
      return memory.decision === "reply" ? "normal_chat" : "text_to_image";
  }
}

function resolveBrainNextStage(memory: AgentBrainTurnMemory): AgentTaskStage {
  if (memory.decision === "propose") return "awaiting_confirmation";
  if (memory.decision === "execute") return "waiting_for_generation";
  if (memory.decision === "clarify") return "understanding";
  return "completed";
}

/**
 * Bridges the current Brain memory contract into the durable task contract.
 * The Brain remains the source of semantic intent; this function only records it.
 */
export function createAgentContextDecisionFromBrainTurn(input: BrainTaskLedgerInput): AgentContextDecision {
  const taskRelation = resolveBrainTaskRelation(input.brainTurn);
  const taskKind = resolveBrainTaskKind(input.brainTurn);
  const nextStage = resolveBrainNextStage(input.brainTurn);
  const orderedReferenceCandidateIds = uniqueIds(input.brainTurn.contextUsage.orderedReferenceNodeIds);
  const primaryCandidateId = input.brainTurn.contextUsage.targetNodeId ?? orderedReferenceCandidateIds[0];

  return agentContextDecisionSchema.parse({
    version: 1,
    turnId: input.turnId,
    taskRelation,
    ...(input.activeTaskId && taskRelation !== "new_task"
      ? { activeTaskId: input.activeTaskId }
      : {}),
    taskKind,
    nextStage,
    ...(primaryCandidateId ? { primaryCandidateId } : {}),
    orderedReferenceCandidateIds,
    useActiveTask: input.brainTurn.contextUsage.usePendingPlan,
    useMessageImages: input.brainTurn.contextUsage.useMessageImages,
    useSelectedImage: input.brainTurn.contextUsage.useSelectedImage,
    usePreviousGeneratedImage: input.brainTurn.contextUsage.usePreviousGeneratedImage,
    useHistoricalTask: input.brainTurn.contextUsage.lineageMode === "reuse_original_references",
    lineageMode: input.brainTurn.contextUsage.lineageMode,
    reason: input.brainTurn.contextUsage.reason,
    confidence: 0.7,
    createdAt: input.createdAt ?? new Date().toISOString(),
  });
}

function resolveTaskId(input: TaskDecisionUpdateInput) {
  if (input.decision.taskRelation === "new_task") {
    return input.decision.activeTaskId ?? createTaskId(input.envelope.turnId);
  }
  return input.decision.activeTaskId ?? input.previous?.taskId ?? createTaskId(input.envelope.turnId);
}

function resolveOriginalReferences(input: TaskDecisionUpdateInput) {
  const explicitReferences = uniqueIds(input.originalReferenceNodeIds ?? []);
  if (input.decision.taskRelation === "reference_composition" && explicitReferences.length > 0) {
    return explicitReferences;
  }
  if (input.decision.taskRelation === "new_task") {
    return explicitReferences;
  }
  return uniqueIds(input.previous?.originalReferenceNodeIds ?? []);
}

function buildTaskContext(input: TaskDecisionUpdateInput): AgentActiveTaskContext {
  const previous = input.previous;
  const relation = input.decision.taskRelation;
  const isNewTask = relation === "new_task" || !previous || previous.taskId !== resolveTaskId(input);
  const originalReferenceNodeIds = resolveOriginalReferences(input);
  const latestGeneratedNodeIds = uniqueIds(
    input.latestGeneratedNodeIds ??
      (isNewTask || relation === "regenerate_from_original" ? [] : previous?.latestGeneratedNodeIds ?? [])
  );
  const rejectedGeneratedNodeIds = uniqueIds([
    ...(isNewTask ? [] : previous?.rejectedGeneratedNodeIds ?? []),
    ...(relation === "regenerate_from_original" ? previous?.latestGeneratedNodeIds ?? [] : []),
  ]);
  const acceptedGeneratedNodeIds = uniqueIds(isNewTask ? [] : previous?.acceptedGeneratedNodeIds ?? []);
  const nextStage = input.decision.nextStage ?? (relation === "answer_only" ? "completed" : "understanding");
  const status = nextStage === "failed" ? "failed" : nextStage === "completed" && relation === "answer_only" ? "completed" : "active";

  return agentActiveTaskContextSchema.parse({
    version: 1,
    taskId: resolveTaskId(input),
    kind: input.decision.taskKind ?? (isNewTask ? "normal_chat" : previous?.kind ?? "normal_chat"),
    status,
    stage: nextStage,
    originalUserGoal: isNewTask ? input.envelope.userMessage : previous?.originalUserGoal ?? input.envelope.userMessage,
    ...(input.goalSummary || previous?.goalSummary
      ? { goalSummary: input.goalSummary ?? previous?.goalSummary }
      : {}),
    ...(input.semanticTarget || previous?.semanticTarget
      ? { semanticTarget: input.semanticTarget ?? previous?.semanticTarget }
      : {}),
    sourceTurnId: isNewTask ? input.envelope.turnId : previous?.sourceTurnId ?? input.envelope.turnId,
    originalReferenceNodeIds,
    latestGeneratedNodeIds,
    acceptedGeneratedNodeIds,
    rejectedGeneratedNodeIds,
    ...(
      input.pendingPlanId
        ? { pendingPlanId: input.pendingPlanId }
        : !isNewTask && relation !== "continue_active_task"
          ? { pendingPlanId: previous?.pendingPlanId }
          : {}
    ),
    updatedAt: input.now ?? new Date().toISOString(),
  });
}

export function applyAgentContextDecision(input: TaskDecisionUpdateInput): AgentTaskCheckpoint {
  const taskRelation = input.decision.taskRelation;
  const activeTask =
    taskRelation === "answer_only" || taskRelation === "unclear"
      ? input.previous
      : buildTaskContext(input);

  return agentTaskCheckpointSchema.parse({
    version: 1,
    lastTurnId: input.envelope.turnId,
    ...(activeTask ? { activeTask } : {}),
    lastContextDecision: input.decision,
    updatedAt: input.now ?? new Date().toISOString(),
  });
}

export function markAgentTaskOutputCompleted(input: TaskOutputUpdateInput): AgentActiveTaskContext {
  const generatedNodeIds = uniqueIds(input.generatedNodeIds);
  return agentActiveTaskContextSchema.parse({
    ...input.task,
    status: "completed",
    stage: "completed",
    latestGeneratedNodeIds: generatedNodeIds.length > 0 ? generatedNodeIds : input.task.latestGeneratedNodeIds,
    updatedAt: input.now ?? new Date().toISOString(),
  });
}

export function markAgentTaskOutputFailed(input: TaskOutputUpdateInput): AgentActiveTaskContext {
  return agentActiveTaskContextSchema.parse({
    ...input.task,
    status: "failed",
    stage: "failed",
    updatedAt: input.now ?? new Date().toISOString(),
  });
}

export function markAgentTaskOutputAccepted(input: TaskOutputUpdateInput): AgentActiveTaskContext {
  return agentActiveTaskContextSchema.parse({
    ...input.task,
    status: "active",
    stage: "completed",
    acceptedGeneratedNodeIds: uniqueIds([
      ...input.task.acceptedGeneratedNodeIds,
      ...input.generatedNodeIds,
    ]),
    rejectedGeneratedNodeIds: input.task.rejectedGeneratedNodeIds.filter(
      (nodeId) => !input.generatedNodeIds.includes(nodeId)
    ),
    updatedAt: input.now ?? new Date().toISOString(),
  });
}

export function markAgentTaskOutputRejected(input: TaskOutputUpdateInput): AgentActiveTaskContext {
  const rejectedNodeIds = uniqueIds(input.generatedNodeIds);
  return agentActiveTaskContextSchema.parse({
    ...input.task,
    status: "active",
    stage: "rejected",
    acceptedGeneratedNodeIds: input.task.acceptedGeneratedNodeIds.filter(
      (nodeId) => !rejectedNodeIds.includes(nodeId)
    ),
    rejectedGeneratedNodeIds: uniqueIds([
      ...input.task.rejectedGeneratedNodeIds,
      ...rejectedNodeIds,
    ]),
    updatedAt: input.now ?? new Date().toISOString(),
  });
}
