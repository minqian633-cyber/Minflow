import type { AgentImageGenerationSettings } from "./agent-types";

export type AgentImageBatchCountSource = "brain" | "panel" | "default";

export type AgentImageBatchSpec = {
  batchCount: number;
  countSource: AgentImageBatchCountSource;
  nodeImageGenerationSettings: AgentImageGenerationSettings;
};

const panelBatchCounts: Record<NonNullable<AgentImageGenerationSettings["multiplier"]>, number> = {
  "1x": 1,
  "2x": 2,
  "4x": 4,
  "8x": 8,
};

function normalizeRequestedCount(value: number | undefined) {
  if (!Number.isInteger(value) || value == null || value < 1 || value > 8) return undefined;
  return value;
}

export function resolveAgentImageBatchSpec(input: {
  requestedCount?: number;
  imageGenerationSettings?: AgentImageGenerationSettings;
}): AgentImageBatchSpec {
  const requestedCount = normalizeRequestedCount(input.requestedCount);
  const panelCount = input.imageGenerationSettings?.multiplier
    ? panelBatchCounts[input.imageGenerationSettings.multiplier]
    : undefined;
  const batchCount = requestedCount ?? panelCount ?? 1;

  return {
    batchCount,
    countSource: requestedCount ? "brain" : panelCount ? "panel" : "default",
    nodeImageGenerationSettings: {
      ...(input.imageGenerationSettings ?? {}),
      multiplier: "1x",
    },
  };
}
