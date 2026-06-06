import type { WorkflowNodeParams } from "../workflow-types";

export const IMAGE_PROMPT_BOX_MIN_HEIGHT = 48;
export const IMAGE_PROMPT_BOX_MAX_HEIGHT = 280;

export function shouldTrackNodeParamsHistory(params: Partial<WorkflowNodeParams>): boolean {
  return Object.keys(params).some((key) => key !== "prompt" && key !== "promptBoxHeight");
}

export function clampImagePromptBoxHeight(height: number) {
  if (!Number.isFinite(height)) return IMAGE_PROMPT_BOX_MIN_HEIGHT;
  return Math.min(IMAGE_PROMPT_BOX_MAX_HEIGHT, Math.max(IMAGE_PROMPT_BOX_MIN_HEIGHT, Math.round(height)));
}
