export const MULTI_ANGLE_GENERATION_COUNTS = [1, 2, 4, 8] as const;

export type MultiAngleGenerationCount = (typeof MULTI_ANGLE_GENERATION_COUNTS)[number];

export const MULTI_ANGLE_PRESET_IDS = [
  "custom",
  "fisheye",
  "tilted",
  "front-overhead",
  "front-low-angle",
  "panoramic-overhead",
  "back-view",
] as const;

export type MultiAnglePresetId = (typeof MULTI_ANGLE_PRESET_IDS)[number];

export type MultiAngleCameraState = {
  yaw: number;
  pitch: number;
  distance: number;
  fov: number;
  roll: number;
};

export type MultiAngleCameraStateInput = Partial<
  Record<keyof MultiAngleCameraState, unknown>
>;

export type MultiAngleCameraPosition = {
  x: number;
  y: number;
  z: number;
};

export type MultiAnglePreset = {
  id: MultiAnglePresetId;
  label: string;
  description: string;
  camera: Readonly<MultiAngleCameraState>;
};

export const MULTI_ANGLE_ASPECT_RATIOS = [
  "1:1",
  "3:4",
  "4:3",
  "2:3",
  "3:2",
  "4:5",
  "5:4",
  "16:9",
  "9:16",
  "21:9",
  "9:21",
] as const;

export type MultiAngleAspectRatio = (typeof MULTI_ANGLE_ASPECT_RATIOS)[number];

export const MULTI_ANGLE_OUTPUT_RESOLUTIONS = ["1k", "2k", "4k"] as const;

export type MultiAngleOutputResolution = (typeof MULTI_ANGLE_OUTPUT_RESOLUTIONS)[number];

export type MultiAngleOutputSizeSource = "natural-size" | "node-settings" | "default";

export type MultiAngleOutputSizeDecision = {
  aspectRatio: MultiAngleAspectRatio;
  resolution: MultiAngleOutputResolution;
  source: MultiAngleOutputSizeSource;
  sourceWidth?: number;
  sourceHeight?: number;
  sourceLongEdge?: number;
};

export function normalizeMultiAngleGenerationCount(
  value: unknown,
  fallback: MultiAngleGenerationCount = 1
): MultiAngleGenerationCount {
  const normalized = typeof value === "string" ? value.trim().toLowerCase().replace(/x$/, "") : value;
  const numeric = typeof normalized === "number" ? normalized : Number(normalized);

  return MULTI_ANGLE_GENERATION_COUNTS.includes(numeric as MultiAngleGenerationCount)
    ? (numeric as MultiAngleGenerationCount)
    : fallback;
}
