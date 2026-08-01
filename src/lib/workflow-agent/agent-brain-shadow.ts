import {
  planAgentBrainTurn,
  type AgentBrainTurnPlannerInput,
  type AgentBrainTurnPlannerResult,
} from "./agent-brain-turn-planner";

export type AgentBrainShadowDiagnostic = {
  attempted: boolean;
  applied: false;
  succeeded: boolean;
  skippedReason?: "disabled";
  decision?: AgentBrainTurnPlannerResult["plan"]["decision"];
  confidence?: number;
  requiresCanvasExecution?: boolean;
  referenceCount?: number;
  requestedCount?: number;
  hasPendingPlan?: boolean;
  hasAction?: boolean;
  failureReason?: string;
  schemaIssueCodes?: string[];
};

export type AgentBrainShadowResult = {
  diagnostic: AgentBrainShadowDiagnostic;
  result?: AgentBrainTurnPlannerResult;
};

export async function runAgentBrainTurnPrimary(
  plannerInput: AgentBrainTurnPlannerInput
): Promise<AgentBrainTurnPlannerResult> {
  return planAgentBrainTurn(plannerInput);
}

export async function runAgentBrainTurnShadow(input: {
  enabled: boolean;
  plannerInput: AgentBrainTurnPlannerInput;
}): Promise<AgentBrainShadowResult> {
  if (!input.enabled) {
    return {
      diagnostic: {
        attempted: false,
        applied: false,
        succeeded: false,
        skippedReason: "disabled",
      },
    };
  }

  const result = await planAgentBrainTurn(input.plannerInput);
  return {
    result,
    diagnostic: {
      attempted: true,
      applied: false,
      succeeded: !result.failureReason,
      decision: result.plan.decision,
      confidence: result.plan.confidence,
      requiresCanvasExecution: result.plan.requiresCanvasExecution,
      referenceCount: result.plan.contextUsage.orderedReferenceNodeIds.length,
      requestedCount: result.plan.action?.requestedCount,
      hasPendingPlan: Boolean(result.plan.pendingPlan),
      hasAction: Boolean(result.plan.action),
      failureReason: result.failureReason,
      schemaIssueCodes: result.schemaIssueCodes.length ? result.schemaIssueCodes : undefined,
    },
  };
}
