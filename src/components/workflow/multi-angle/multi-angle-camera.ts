import type {
  MultiAngleCameraPosition,
  MultiAngleCameraState,
  MultiAngleCameraStateInput,
} from "./multi-angle-types";

export const MULTI_ANGLE_CAMERA_LIMITS = {
  yaw: { min: -180, max: 180 },
  pitch: { min: -60, max: 60 },
  distance: { min: 2, max: 8 },
  fov: { min: 35, max: 110 },
  roll: { min: -20, max: 20 },
} as const;

export const DEFAULT_MULTI_ANGLE_CAMERA_STATE: Readonly<MultiAngleCameraState> = {
  yaw: 0,
  pitch: 0,
  distance: 4,
  fov: 50,
  roll: 0,
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function normalizeFiniteNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function degreesToRadians(value: number) {
  return (value * Math.PI) / 180;
}

export function normalizeMultiAngleCameraState(
  value: MultiAngleCameraStateInput = {},
  fallback: Readonly<MultiAngleCameraState> = DEFAULT_MULTI_ANGLE_CAMERA_STATE
): MultiAngleCameraState {
  return {
    yaw: clamp(
      normalizeFiniteNumber(value.yaw, fallback.yaw),
      MULTI_ANGLE_CAMERA_LIMITS.yaw.min,
      MULTI_ANGLE_CAMERA_LIMITS.yaw.max
    ),
    pitch: clamp(
      normalizeFiniteNumber(value.pitch, fallback.pitch),
      MULTI_ANGLE_CAMERA_LIMITS.pitch.min,
      MULTI_ANGLE_CAMERA_LIMITS.pitch.max
    ),
    distance: clamp(
      normalizeFiniteNumber(value.distance, fallback.distance),
      MULTI_ANGLE_CAMERA_LIMITS.distance.min,
      MULTI_ANGLE_CAMERA_LIMITS.distance.max
    ),
    fov: clamp(
      normalizeFiniteNumber(value.fov, fallback.fov),
      MULTI_ANGLE_CAMERA_LIMITS.fov.min,
      MULTI_ANGLE_CAMERA_LIMITS.fov.max
    ),
    roll: clamp(
      normalizeFiniteNumber(value.roll, fallback.roll),
      MULTI_ANGLE_CAMERA_LIMITS.roll.min,
      MULTI_ANGLE_CAMERA_LIMITS.roll.max
    ),
  };
}

export function getMultiAngleCameraPosition(
  value: MultiAngleCameraStateInput
): MultiAngleCameraPosition {
  const camera = normalizeMultiAngleCameraState(value);
  const yaw = degreesToRadians(camera.yaw);
  const pitch = degreesToRadians(camera.pitch);
  const horizontalDistance = camera.distance * Math.cos(pitch);

  return {
    x: horizontalDistance * Math.sin(yaw),
    y: camera.distance * Math.sin(pitch),
    z: horizontalDistance * Math.cos(yaw),
  };
}

export function areMultiAngleCameraStatesEqual(
  first: MultiAngleCameraStateInput,
  second: MultiAngleCameraStateInput,
  tolerance = 0.001
) {
  const normalizedFirst = normalizeMultiAngleCameraState(first);
  const normalizedSecond = normalizeMultiAngleCameraState(second);
  const safeTolerance = Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 0.001;

  return (Object.keys(normalizedFirst) as Array<keyof MultiAngleCameraState>).every(
    (key) => Math.abs(normalizedFirst[key] - normalizedSecond[key]) <= safeTolerance
  );
}
