import { DEFAULT_MULTI_ANGLE_CAMERA_STATE } from "./multi-angle-camera";
import {
  normalizeMultiAngleGenerationCount,
  type MultiAngleCameraState,
  type MultiAngleGenerationCount,
  type MultiAngleOutputResolution,
  type MultiAnglePresetId,
} from "./multi-angle-types";
import { normalizeMultiAngleOutputResolution } from "./multi-angle-output-size";

const DEFAULT_MULTI_ANGLE_MODEL = "gpt-image-2";

export type MultiAngleEditorValue = {
  camera: MultiAngleCameraState;
  presetId: MultiAnglePresetId;
  userPrompt: string;
  reasoningModel?: string;
  reasoningProviderId?: string;
  aiPrompt: string;
  aiPromptBasisKey?: string;
  model: string;
  providerId?: string;
  count: MultiAngleGenerationCount;
  resolution?: MultiAngleOutputResolution;
};

export type MultiAngleEditorDefaults = {
  reasoningModel?: unknown;
  reasoningProviderId?: unknown;
  model?: unknown;
  providerId?: unknown;
  count?: unknown;
  resolution?: unknown;
};

function normalizeOptionalString(value: unknown) {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || undefined;
}

export function createDefaultMultiAngleEditorValue(
  defaults: MultiAngleEditorDefaults = {}
): MultiAngleEditorValue {
  const reasoningModel = normalizeOptionalString(defaults.reasoningModel);
  const reasoningProviderId = normalizeOptionalString(defaults.reasoningProviderId);
  const providerId = normalizeOptionalString(defaults.providerId);
  const resolution = normalizeMultiAngleOutputResolution(defaults.resolution);

  return {
    camera: { ...DEFAULT_MULTI_ANGLE_CAMERA_STATE },
    presetId: "custom",
    userPrompt: "",
    ...(reasoningModel ? { reasoningModel } : {}),
    ...(reasoningProviderId ? { reasoningProviderId } : {}),
    aiPrompt: "",
    model: normalizeOptionalString(defaults.model) ?? DEFAULT_MULTI_ANGLE_MODEL,
    ...(providerId ? { providerId } : {}),
    count: normalizeMultiAngleGenerationCount(defaults.count),
    ...(resolution ? { resolution } : {}),
  };
}
