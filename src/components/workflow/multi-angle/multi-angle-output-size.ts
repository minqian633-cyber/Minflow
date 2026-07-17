import {
  MULTI_ANGLE_ASPECT_RATIOS,
  MULTI_ANGLE_OUTPUT_RESOLUTIONS,
} from "./multi-angle-types";
import type {
  MultiAngleAspectRatio,
  MultiAngleOutputResolution,
  MultiAngleOutputSizeDecision,
} from "./multi-angle-types";

const DEFAULT_ASPECT_RATIO: MultiAngleAspectRatio = "1:1";
const DEFAULT_RESOLUTION: MultiAngleOutputResolution = "1k";

const ratioCandidates = MULTI_ANGLE_ASPECT_RATIOS.map((aspectRatio) => {
  const [width, height] = aspectRatio.split(":").map(Number);
  return { aspectRatio, value: width / height };
});

function normalizePositiveDimension(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function normalizeMultiAngleAspectRatio(
  value: unknown
): MultiAngleAspectRatio | undefined {
  const normalized = typeof value === "string" ? value.trim() : "";
  return MULTI_ANGLE_ASPECT_RATIOS.includes(normalized as MultiAngleAspectRatio)
    ? (normalized as MultiAngleAspectRatio)
    : undefined;
}

export function normalizeMultiAngleOutputResolution(
  value: unknown
): MultiAngleOutputResolution | undefined {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  return MULTI_ANGLE_OUTPUT_RESOLUTIONS.includes(normalized as MultiAngleOutputResolution)
    ? (normalized as MultiAngleOutputResolution)
    : undefined;
}

export function findNearestMultiAngleAspectRatio(
  width: number,
  height: number
): MultiAngleAspectRatio {
  const sourceRatio = width / height;

  return ratioCandidates.reduce(
    (best, candidate) => {
      const score = Math.abs(Math.log(sourceRatio / candidate.value));
      return score < best.score ? { aspectRatio: candidate.aspectRatio, score } : best;
    },
    { aspectRatio: DEFAULT_ASPECT_RATIO, score: Number.POSITIVE_INFINITY }
  ).aspectRatio;
}

export function getMultiAngleResolutionForLongEdge(
  longEdge: number
): MultiAngleOutputResolution {
  if (!Number.isFinite(longEdge) || longEdge <= 0) return DEFAULT_RESOLUTION;
  if (longEdge <= 1536) return "1k";
  if (longEdge <= 3072) return "2k";
  return "4k";
}

export function resolveMultiAngleOutputSize(input: {
  sourceWidth?: unknown;
  sourceHeight?: unknown;
  fallbackAspectRatio?: unknown;
  fallbackResolution?: unknown;
}): MultiAngleOutputSizeDecision {
  const sourceWidth = normalizePositiveDimension(input.sourceWidth);
  const sourceHeight = normalizePositiveDimension(input.sourceHeight);

  if (sourceWidth !== undefined && sourceHeight !== undefined) {
    const sourceLongEdge = Math.max(sourceWidth, sourceHeight);
    return {
      aspectRatio: findNearestMultiAngleAspectRatio(sourceWidth, sourceHeight),
      resolution: getMultiAngleResolutionForLongEdge(sourceLongEdge),
      source: "natural-size",
      sourceWidth,
      sourceHeight,
      sourceLongEdge,
    };
  }

  const fallbackAspectRatio = normalizeMultiAngleAspectRatio(input.fallbackAspectRatio);
  const fallbackResolution = normalizeMultiAngleOutputResolution(input.fallbackResolution);

  if (fallbackAspectRatio && fallbackResolution) {
    return {
      aspectRatio: fallbackAspectRatio,
      resolution: fallbackResolution,
      source: "node-settings",
    };
  }

  return {
    aspectRatio: DEFAULT_ASPECT_RATIO,
    resolution: DEFAULT_RESOLUTION,
    source: "default",
  };
}
