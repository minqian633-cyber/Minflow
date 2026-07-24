import { normalizeMultiAngleCameraState } from "./multi-angle-camera";
import { normalizeMultiAnglePresetId } from "./multi-angle-presets";
import {
  buildMultiAngleAutoPrompt,
  buildMultiAngleGenerationPrompt,
} from "./multi-angle-prompt";
import type {
  MultiAngleCameraState,
  MultiAngleCameraStateInput,
  MultiAnglePresetId,
} from "./multi-angle-types";

export const MULTI_ANGLE_AI_PROMPT_TASK = "multi_angle_prompt" as const;

export type MultiAngleAiPromptBasisInput = {
  camera: MultiAngleCameraStateInput;
  presetId?: MultiAnglePresetId;
};

export type MultiAngleAiPromptTask = {
  task: typeof MULTI_ANGLE_AI_PROMPT_TASK;
  sourceImageUrl: string;
  basisKey: string;
  camera: MultiAngleCameraState;
  presetId: MultiAnglePresetId;
  basePrompt: string;
  prompt: string;
};

type MultiAnglePromptSelectionInput = MultiAngleAiPromptBasisInput & {
  userPrompt?: string;
  aiPrompt?: string;
  aiPromptBasisKey?: string;
};

function normalizeOptionalString(value: unknown) {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || undefined;
}

function readFinalPrompt(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return normalizeOptionalString((value as { finalPrompt?: unknown }).finalPrompt);
}

export function buildMultiAngleAiPromptBasisKey(input: MultiAngleAiPromptBasisInput) {
  const camera = normalizeMultiAngleCameraState(input.camera);
  const presetId = normalizeMultiAnglePresetId(input.presetId);

  return `multi-angle-ai-prompt:v1:${JSON.stringify({ presetId, camera })}`;
}

export function isMultiAngleAiPromptCurrent(input: MultiAnglePromptSelectionInput) {
  const aiPrompt = normalizeOptionalString(input.aiPrompt);
  const aiPromptBasisKey = normalizeOptionalString(input.aiPromptBasisKey);

  return Boolean(
    aiPrompt &&
      aiPromptBasisKey &&
      aiPromptBasisKey === buildMultiAngleAiPromptBasisKey(input)
  );
}

export function resolveMultiAngleGenerationPrompt(input: MultiAnglePromptSelectionInput) {
  if (isMultiAngleAiPromptCurrent(input)) {
    return input.aiPrompt?.trim() ?? "";
  }

  return buildMultiAngleGenerationPrompt({
    camera: input.camera,
    presetId: input.presetId,
    userPrompt: input.userPrompt,
  });
}

export function buildMultiAngleAiPromptTask(input: {
  sourceImageUrl: string;
  camera: MultiAngleCameraStateInput;
  presetId?: MultiAnglePresetId;
  userPrompt?: string;
}): MultiAngleAiPromptTask {
  const sourceImageUrl = normalizeOptionalString(input.sourceImageUrl);
  if (!sourceImageUrl) throw new Error("Multi-angle AI prompt generation requires a source image.");

  const camera = normalizeMultiAngleCameraState(input.camera);
  const presetId = normalizeMultiAnglePresetId(input.presetId);
  const basisKey = buildMultiAngleAiPromptBasisKey({ camera, presetId });
  const userPrompt = normalizeOptionalString(input.userPrompt);
  const autoPrompt = buildMultiAngleAutoPrompt({ camera, presetId });
  const basePrompt = buildMultiAngleGenerationPrompt({
    camera,
    presetId,
    userPrompt,
  });
  const prompt = [
    "Analyze the original reference image and rewrite the supplied camera instruction into one complete final image-generation prompt.",
    "Treat the reference as one coherent 3D scene and the camera values as a physical viewpoint change, not as a 2D rotation, mirror, crop, or warp.",
    "Identify the orientation and spatial relationship of any visible people, products, objects, architecture, and environment. The image may contain clear subjects or no distinct subject at all, so do not assume a person or product exists.",
    "Keep scene identity, object identity, world-space positions, facing directions, materials, lighting continuity, and structural relationships consistent. Determine which previously hidden surfaces and background areas become visible from the requested camera position, and infer only the missing geometry needed for a coherent result.",
    "Use the supplied automatic camera prompt as camera and preservation constraints. When user additional requirements are supplied, treat them as explicit semantic priorities and incorporate them into the final prompt without weakening the requested physical viewpoint change.",
    "Rewrite these inputs into a concise, image-specific final prompt. For a large viewpoint change, describe concrete visible evidence from this image, including newly visible surfaces or environment, changed subject appearance, parallax, overlap, occlusion order, and perspective. Avoid vague instructions that merely say to change the angle.",
    "Write the finalPrompt value entirely in Simplified Chinese, even though the supplied automatic camera prompt is in English. Do not return an English prompt or a bilingual prompt. Keep only unavoidable proper names, model names, and numeric camera values in their original form.",
    "Do not explain your reasoning and do not append the automatic camera prompt verbatim after the rewritten prompt.",
    'Return only valid JSON in this shape: {"finalPrompt":"the complete final image-generation prompt"}.',
    `Camera preset: ${presetId}`,
    `Normalized camera parameters: ${JSON.stringify(camera)}`,
    `Automatic camera prompt:\n${autoPrompt}`,
    ...(userPrompt ? [`User additional requirements:\n${userPrompt}`] : []),
  ].join("\n\n");

  return {
    task: MULTI_ANGLE_AI_PROMPT_TASK,
    sourceImageUrl,
    basisKey,
    camera,
    presetId,
    basePrompt,
    prompt,
  };
}

export function parseMultiAngleAiPromptResponse(value: unknown) {
  const directPrompt = readFinalPrompt(value);
  if (directPrompt) return directPrompt;
  if (typeof value !== "string") return "";

  const normalized = value.trim();
  if (!normalized) return "";

  const fencedMatch = normalized.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const content = fencedMatch?.[1]?.trim() ?? normalized;
  if (!content) return "";

  try {
    const parsed = JSON.parse(content) as unknown;
    return readFinalPrompt(parsed) ?? "";
  } catch {
    return content;
  }
}
