import type { AgentRunStatus, AgentTurnLifecycle, AgentTurnPhase } from "./agent-types";

const TERMINAL_AGENT_TURN_PHASES = new Set<AgentTurnPhase>([
  "completed",
  "partially_failed",
  "failed",
  "cancelled",
]);

export function isAgentTurnTerminalPhase(phase: AgentTurnPhase) {
  return TERMINAL_AGENT_TURN_PHASES.has(phase);
}

export function resolveAgentTurnPhaseForRunStatus(
  status: AgentRunStatus,
  currentPhase?: AgentTurnPhase
): AgentTurnPhase {
  switch (status) {
    case "queued":
      return "queued";
    case "running":
      return currentPhase === "waiting_for_generation" ? "waiting_for_generation" : "executing";
    case "requires_confirmation":
      return "proposed";
    case "completed":
      return "completed";
    case "partially_failed":
      return "partially_failed";
    case "failed":
      return "failed";
    case "undone":
      return currentPhase ?? "completed";
  }
}

export function transitionAgentTurnLifecycle(
  current: AgentTurnLifecycle | undefined,
  phase: AgentTurnPhase,
  changedAt = new Date().toISOString()
): AgentTurnLifecycle {
  if (current?.phase === phase) {
    if (!isAgentTurnTerminalPhase(phase) || current.completedAt) {
      return current;
    }
  }

  const isTerminal = isAgentTurnTerminalPhase(phase);
  return {
    version: 1,
    phase,
    startedAt: current?.startedAt ?? changedAt,
    updatedAt: changedAt,
    ...(isTerminal ? { completedAt: changedAt } : {}),
  };
}

export function createAgentTurnLifecycleForStatus(
  status: AgentRunStatus,
  createdAt = new Date().toISOString()
) {
  return transitionAgentTurnLifecycle(
    undefined,
    resolveAgentTurnPhaseForRunStatus(status),
    createdAt
  );
}

export function syncAgentTurnLifecycle(
  current: AgentTurnLifecycle | undefined,
  status: AgentRunStatus,
  changedAt = new Date().toISOString()
) {
  if (status === "undone" && current) {
    return current;
  }

  return transitionAgentTurnLifecycle(
    current,
    resolveAgentTurnPhaseForRunStatus(status, current?.phase),
    changedAt
  );
}
