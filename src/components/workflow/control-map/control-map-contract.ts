import type { WorkflowControlMapParams, WorkflowControlMapProcessor } from "../workflow-types";

export const CONTROL_MAP_PROCESSORS = ["canny", "lineart", "depth", "pose"] as const satisfies readonly WorkflowControlMapProcessor[];

export const CONTROL_MAP_INPUT_ID = "source-image";
export const CONTROL_MAP_OUTPUT_ID = "control-image";

export const defaultControlMapParams: WorkflowControlMapParams = {
  processor: "canny",
};

export function isWorkflowControlMapProcessor(value: unknown): value is WorkflowControlMapProcessor {
  return typeof value === "string" && CONTROL_MAP_PROCESSORS.some((processor) => processor === value);
}

export function normalizeWorkflowControlMapParams(value: unknown): WorkflowControlMapParams {
  const candidate = value && typeof value === "object" ? (value as Partial<WorkflowControlMapParams>) : {};

  return {
    processor: isWorkflowControlMapProcessor(candidate.processor)
      ? candidate.processor
      : defaultControlMapParams.processor,
  };
}
