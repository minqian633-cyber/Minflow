import type { AgentImageGenerationSettings } from "./agent-types";

export type AgentImageBatchCountSource = "brain" | "default";

export type AgentImageBatchSpec = {
  batchCount: number;
  countSource: AgentImageBatchCountSource;
  nodeImageGenerationSettings: AgentImageGenerationSettings;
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
  // `multiplier` is retained only as a legacy image-node field. Agent batch
  // cardinality comes from the Brain action (natural-language interpretation)
  // and must never be inferred from panel/node settings.
  const batchCount = requestedCount ?? 1;

  return {
    batchCount,
    countSource: requestedCount ? "brain" : "default",
    nodeImageGenerationSettings: {
      ...(input.imageGenerationSettings ?? {}),
      multiplier: "1x",
    },
  };
}
