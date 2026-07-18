import { normalizeMultiAngleCameraState } from "./multi-angle-camera";
import { normalizeMultiAnglePresetId } from "./multi-angle-presets";
import type {
  MultiAngleCameraStateInput,
  MultiAnglePresetId,
} from "./multi-angle-types";

function formatSignedAngle(value: number) {
  if (value === 0) return "0°";
  return `${value > 0 ? "+" : ""}${Number(value.toFixed(1))}°`;
}

function describeHorizontalCameraPosition(yaw: number) {
  const magnitude = Math.abs(yaw);
  const side = yaw >= 0 ? "right" : "left";

  if (magnitude < 8) return "directly in front of the original scene center";
  if (magnitude >= 172) return "behind the original scene center";
  if (magnitude < 45) return `at a ${side}-front three-quarter position`;
  if (magnitude <= 115) return `at a ${side}-side position`;
  return `at a ${side}-rear three-quarter position`;
}

function describeVerticalCameraPosition(pitch: number) {
  if (pitch >= 40) return "at a high overhead position looking downward";
  if (pitch > 10) return "at an elevated position with a gentle downward view";
  if (pitch <= -40) return "near floor level looking sharply upward";
  if (pitch < -10) return "at a low camera position looking upward";
  return "at eye level";
}

function describeDistance(distance: number) {
  if (distance <= 2.8) return "a close camera-to-scene distance";
  if (distance >= 6) return "a far camera-to-scene distance with environmental framing";
  return "a balanced medium camera-to-scene distance";
}

function describeLens(fov: number) {
  if (fov >= 95) return "an ultra-wide lens with controlled optical edge expansion";
  if (fov >= 70) return "a wide-angle lens";
  if (fov <= 40) return "a narrow field of view with mild telephoto compression";
  return "a natural standard lens";
}

function describeRoll(roll: number) {
  if (Math.abs(roll) < 3) return "a level horizon";
  return `a ${roll > 0 ? "clockwise" : "counterclockwise"} Dutch angle while the scene remains physically upright`;
}

function describeHorizontalEvidence(yaw: number) {
  const magnitude = Math.abs(yaw);

  if (magnitude < 8) {
    return "Keep a frontal camera relationship while the selected pitch, distance, lens and roll control the framing.";
  }
  if (magnitude < 45) {
    return "Show clear three-quarter parallax, changed foreground-to-background alignment and newly visible side surfaces.";
  }
  if (magnitude <= 115) {
    return "Show a strong side-camera result with substantial lateral parallax, new side surfaces and clearly changed object overlaps.";
  }
  if (magnitude < 172) {
    return "Reveal coherent rear and side geometry while foreground, subject and environment form a new rear three-quarter occlusion order.";
  }
  return "Confirm that the camera reached the back of the scene through changed environment parallax, rear geometry and occlusion order while subject orientation stays fixed.";
}

function describeVerticalEvidence(pitch: number) {
  if (pitch >= 40) {
    return "Make top surfaces and floor layout substantially more visible, foreshorten vertical fronts and shift ceiling or hanging elements toward the frame edges.";
  }
  if (pitch > 10) {
    return "Increase visible top surfaces and floor area with natural downward foreshortening.";
  }
  if (pitch <= -40) {
    return "Reveal lower and underside surfaces, reduce visible top surfaces and create a pronounced upward perspective from a low horizon.";
  }
  if (pitch < -10) {
    return "Increase visible lower and underside surfaces with a natural low-angle perspective.";
  }
  return "Maintain natural eye-level vertical perspective.";
}

function describeDistanceEvidence(distance: number) {
  if (distance <= 2.8) {
    return "Near foreground elements should appear larger with stronger depth separation.";
  }
  if (distance >= 6) {
    return "Include more surrounding environment while keeping the scene center visually clear.";
  }
  return "Keep a balanced subject-to-environment scale.";
}

function describeLensEvidence(fov: number) {
  if (fov >= 95) {
    return "Use pronounced but coherent wide-angle depth and controlled optical edge curvature.";
  }
  if (fov >= 70) {
    return "Use visible wide-angle depth expansion without flattening the scene into a 2D warp.";
  }
  if (fov <= 40) {
    return "Use natural telephoto depth compression and narrower environmental coverage.";
  }
  return "Use natural standard-lens perspective.";
}

function buildAngleSpecificVisualEvidence(camera: ReturnType<typeof normalizeMultiAngleCameraState>) {
  return [
    describeHorizontalEvidence(camera.yaw),
    describeVerticalEvidence(camera.pitch),
    describeDistanceEvidence(camera.distance),
    describeLensEvidence(camera.fov),
  ].join(" ");
}

function getPresetPrompt(presetId: MultiAnglePresetId) {
  switch (presetId) {
    case "fisheye":
      return "Use a deliberate fisheye optical character with controlled edge curvature and coherent center geometry.";
    case "tilted":
      return "Use a deliberate Dutch-angle composition while every subject and object remains physically upright in world space.";
    case "panoramic-overhead":
      return "Compose a wide environmental overhead shot that reveals more of the surrounding scene while preserving a clear visual center.";
    case "back-view":
      return "The camera must reach the rear of the scene and reveal coherent previously hidden rear geometry through the new camera position.";
    default:
      return "";
  }
}

export function buildMultiAngleAutoPrompt(input: {
  camera: MultiAngleCameraStateInput;
  presetId?: MultiAnglePresetId;
}) {
  const camera = normalizeMultiAngleCameraState(input.camera);
  const presetId = normalizeMultiAnglePresetId(input.presetId);
  const presetPrompt = getPresetPrompt(presetId);
  const angleSpecificVisualEvidence = buildAngleSpecificVisualEvidence(camera);

  return [
    "Create a photorealistic new-camera view of the provided reference image in four steps.",
    "First, interpret the reference as one coherent 3D scene. Preserve the identity, geometry, proportions, materials, textures, colors and lighting continuity of the subjects, objects and environment.",
    "Second, keep every subject and object fixed in its original world-space position and facing direction. The scene remains fixed; the viewpoint change is created by moving the camera.",
    `Third, physically move the camera ${describeHorizontalCameraPosition(camera.yaw)}, ${describeVerticalCameraPosition(camera.pitch)}, from ${describeDistance(camera.distance)}, using ${describeLens(camera.fov)}, with ${describeRoll(camera.roll)}. The camera looks toward the original scene center.`,
    `Approximate camera parameters: horizontal orbit ${formatSignedAngle(camera.yaw)}, pitch ${formatSignedAngle(camera.pitch)}, distance ${Number(camera.distance.toFixed(2))}, field of view ${Number(camera.fov.toFixed(1))}°, roll ${formatSignedAngle(camera.roll)}.`,
    presetPrompt,
    `Finally, render the scene from this camera position with physically consistent perspective and parallax. Recalculate visible side surfaces, foreground and background displacement, object screen positions, occlusion order, overlap areas and vanishing directions. ${angleSpecificVisualEvidence}`,
    "Infer previously hidden geometry coherently from the reference design language and material continuity.",
    "The final result is one coherent, photorealistic photograph of the exact same fixed scene from the selected camera position.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function combineMultiAnglePrompt(autoPrompt: string, userPrompt: string) {
  const normalizedAutoPrompt = autoPrompt.trim();
  const normalizedUserPrompt = userPrompt.trim();

  if (!normalizedUserPrompt) return normalizedAutoPrompt;
  if (!normalizedAutoPrompt) return normalizedUserPrompt;

  return `${normalizedAutoPrompt}\nAdditional user requirements: ${normalizedUserPrompt}`;
}

export function buildMultiAngleGenerationPrompt(input: {
  camera: MultiAngleCameraStateInput;
  presetId?: MultiAnglePresetId;
  userPrompt?: string;
}) {
  return combineMultiAnglePrompt(
    buildMultiAngleAutoPrompt({ camera: input.camera, presetId: input.presetId }),
    input.userPrompt ?? ""
  );
}
