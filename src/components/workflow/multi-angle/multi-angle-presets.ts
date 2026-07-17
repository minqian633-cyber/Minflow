import {
  areMultiAngleCameraStatesEqual,
  DEFAULT_MULTI_ANGLE_CAMERA_STATE,
  normalizeMultiAngleCameraState,
} from "./multi-angle-camera";
import type {
  MultiAngleCameraState,
  MultiAngleCameraStateInput,
  MultiAnglePreset,
  MultiAnglePresetId,
} from "./multi-angle-types";
import { MULTI_ANGLE_PRESET_IDS } from "./multi-angle-types";

export const MULTI_ANGLE_PRESETS: ReadonlyArray<MultiAnglePreset> = [
  {
    id: "custom",
    label: "自定义",
    description: "从标准正面机位开始自由调整相机。",
    camera: DEFAULT_MULTI_ANGLE_CAMERA_STATE,
  },
  {
    id: "fisheye",
    label: "鱼眼",
    description: "近距离超广角，形成明显但可控的鱼眼透视。",
    camera: { yaw: 0, pitch: 0, distance: 2.8, fov: 110, roll: 0 },
  },
  {
    id: "tilted",
    label: "倾斜视角",
    description: "右前方轻俯视并加入荷兰角构图。",
    camera: { yaw: 25, pitch: 10, distance: 4, fov: 55, roll: 15 },
  },
  {
    id: "front-overhead",
    label: "正面俯拍",
    description: "保持正面方向，从高机位向下观察主体。",
    camera: { yaw: 0, pitch: 50, distance: 4.6, fov: 55, roll: 0 },
  },
  {
    id: "front-low-angle",
    label: "正面仰拍",
    description: "保持正面方向，从低机位向上观察主体。",
    camera: { yaw: 0, pitch: -35, distance: 4, fov: 55, roll: 0 },
  },
  {
    id: "panoramic-overhead",
    label: "全景俯拍",
    description: "右前方高机位广角视图，保留更多环境范围。",
    camera: { yaw: 35, pitch: 50, distance: 5.5, fov: 90, roll: 0 },
  },
  {
    id: "back-view",
    label: "背面视角",
    description: "相机环绕到主体背后，由模型合理补全不可见结构。",
    camera: { yaw: 180, pitch: 0, distance: 4, fov: 50, roll: 0 },
  },
];

const presetById = new Map(MULTI_ANGLE_PRESETS.map((preset) => [preset.id, preset]));

export function normalizeMultiAnglePresetId(value: unknown): MultiAnglePresetId {
  return MULTI_ANGLE_PRESET_IDS.includes(value as MultiAnglePresetId)
    ? (value as MultiAnglePresetId)
    : "custom";
}

export function getMultiAnglePreset(value: unknown): MultiAnglePreset {
  const presetId = normalizeMultiAnglePresetId(value);
  return presetById.get(presetId) ?? MULTI_ANGLE_PRESETS[0];
}

export function getMultiAnglePresetCamera(value: unknown): MultiAngleCameraState {
  return normalizeMultiAngleCameraState(getMultiAnglePreset(value).camera);
}

export function findMatchingMultiAnglePresetId(
  value: MultiAngleCameraStateInput,
  tolerance = 0.001
): MultiAnglePresetId {
  return (
    MULTI_ANGLE_PRESETS.find(
      (preset) =>
        preset.id !== "custom" &&
        areMultiAngleCameraStatesEqual(value, preset.camera, tolerance)
    )?.id ?? "custom"
  );
}
