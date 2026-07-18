import type { ImageGenerationApiRequestBody } from "../generation/image-generation-command-executor";
import type { WorkflowImageParams } from "../workflow-types";
import type { MultiAngleEditorValue } from "./multi-angle-editor-state";
import {
  normalizeMultiAngleOutputResolution,
  resolveMultiAngleOutputSize,
} from "./multi-angle-output-size";
import { buildMultiAngleGenerationPrompt } from "./multi-angle-prompt";
import { normalizeMultiAngleGenerationCount, type MultiAngleOutputSizeDecision } from "./multi-angle-types";

export type MultiAngleGenerationRequestInput = {
  editorValue: MultiAngleEditorValue;
  sourceImageUrl: string;
  sourceWidth?: unknown;
  sourceHeight?: unknown;
  fallbackAspectRatio?: unknown;
  fallbackResolution?: unknown;
  quality?: unknown;
  modelConfigId?: string;
};

export type MultiAngleGenerationRequestDecision = {
  prompt: string;
  outputSize: MultiAngleOutputSizeDecision;
  request: ImageGenerationApiRequestBody;
};

function normalizeRequiredString(value: unknown, errorMessage: string) {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (!normalized) throw new Error(errorMessage);
  return normalized;
}

function normalizeOptionalString(value: unknown) {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || undefined;
}

function normalizeQuality(value: unknown): WorkflowImageParams["quality"] {
  return value === "low" || value === "medium" || value === "high" ? value : "high";
}

export function buildMultiAngleGenerationRequest(
  input: MultiAngleGenerationRequestInput
): MultiAngleGenerationRequestDecision {
  const sourceImageUrl = normalizeRequiredString(input.sourceImageUrl, "多角度生成缺少源图片。");
  const model = normalizeRequiredString(input.editorValue.model, "请选择可用的图片生成模型。");
  const providerId = normalizeOptionalString(input.editorValue.providerId);
  const modelConfigId = normalizeOptionalString(input.modelConfigId);
  const automaticOutputSize = resolveMultiAngleOutputSize({
    sourceWidth: input.sourceWidth,
    sourceHeight: input.sourceHeight,
    fallbackAspectRatio: input.fallbackAspectRatio,
    fallbackResolution: input.fallbackResolution,
  });
  const selectedResolution = normalizeMultiAngleOutputResolution(input.editorValue.resolution);
  const outputSize = selectedResolution
    ? { ...automaticOutputSize, resolution: selectedResolution }
    : automaticOutputSize;
  const prompt = buildMultiAngleGenerationPrompt({
    camera: input.editorValue.camera,
    presetId: input.editorValue.presetId,
    userPrompt: input.editorValue.userPrompt,
  });

  return {
    prompt,
    outputSize,
    request: {
      prompt,
      ratio: outputSize.aspectRatio,
      resolution: outputSize.resolution,
      quality: normalizeQuality(input.quality),
      count: normalizeMultiAngleGenerationCount(input.editorValue.count),
      imageUrls: [sourceImageUrl],
      model,
      ...(providerId ? { providerId } : {}),
      ...(modelConfigId ? { modelConfigId } : {}),
    },
  };
}
