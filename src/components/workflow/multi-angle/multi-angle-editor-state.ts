import { DEFAULT_MULTI_ANGLE_CAMERA_STATE } from "./multi-angle-camera";
import {
  normalizeMultiAngleGenerationCount,
  type MultiAngleCameraState,
  type MultiAngleGenerationCount,
  type MultiAnglePresetId,
} from "./multi-angle-types";

const DEFAULT_MULTI_ANGLE_MODEL = "gpt-image-2";

export type MultiAngleEditorValue = {
  camera: MultiAngleCameraState;
  presetId: MultiAnglePresetId;
  userPrompt: string;
  model: string;
  providerId?: string;
  count: MultiAngleGenerationCount;
};

export type MultiAngleEditorDefaults = {
  model?: unknown;
  providerId?: unknown;
  count?: unknown;
};

function normalizeOptionalString(value: unknown) {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || undefined;
}

export function createDefaultMultiAngleEditorValue(
  defaults: MultiAngleEditorDefaults = {}
): MultiAngleEditorValue {
  const providerId = normalizeOptionalString(defaults.providerId);

  return {
    camera: { ...DEFAULT_MULTI_ANGLE_CAMERA_STATE },
    presetId: "custom",
    userPrompt: "",
    model: normalizeOptionalString(defaults.model) ?? DEFAULT_MULTI_ANGLE_MODEL,
    ...(providerId ? { providerId } : {}),
    count: normalizeMultiAngleGenerationCount(defaults.count),
  };
}
