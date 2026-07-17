import { DEFAULT_MULTI_ANGLE_CAMERA_STATE } from "./multi-angle-camera";
import type { MultiAngleCameraState, MultiAnglePresetId } from "./multi-angle-types";

export type MultiAngleEditorValue = {
  camera: MultiAngleCameraState;
  presetId: MultiAnglePresetId;
  userPrompt: string;
};

export function createDefaultMultiAngleEditorValue(): MultiAngleEditorValue {
  return {
    camera: { ...DEFAULT_MULTI_ANGLE_CAMERA_STATE },
    presetId: "custom",
    userPrompt: "",
  };
}
