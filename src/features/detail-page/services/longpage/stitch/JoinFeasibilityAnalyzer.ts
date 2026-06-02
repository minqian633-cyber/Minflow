import { readFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import sharp from "sharp";
import { assetMediaUrlToRef, resolveAssetMediaPath } from "@/lib/asset-media-store";
import { historyMediaUrlToRef, resolveHistoryMediaPath } from "@/lib/history-media-store";
import type { JoinDecision, JoinMetrics, JoinPlan, SectionBoundaryContract } from "../../../types/longpage";

const PUBLIC_ROOT = resolve(process.cwd(), "public");

export interface JoinFeasibilitySection {
  sectionId: number;
  imageUrl: string;
  boundaryContract?: SectionBoundaryContract;
}

interface ImageInput {
  buffer: Buffer;
  width: number;
  height: number;
}

interface RegionStats {
  meanR: number;
  meanG: number;
  meanB: number;
  meanLuma: number;
  lumaContrast: number;
}

interface MaskRiskStats {
  textRisk: number;
  subjectRisk: number;
  longLineRisk: number;
  lowEnergyAvailability: number;
}

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function roundMetric(value: number) {
  return Math.round(clamp(value) * 100) / 100;
}

function resolveStoredImagePath(imageUrl: string) {
  const cleanUrl = imageUrl.split(/[?#]/)[0];
  const assetRef = assetMediaUrlToRef(cleanUrl);
  if (assetRef) return resolveAssetMediaPath(assetRef, { imageOnly: true });

  const historyRef = historyMediaUrlToRef(cleanUrl);
  if (historyRef) return resolveHistoryMediaPath(historyRef, { imageOnly: true });

  return null;
}

function isPathInsideDirectory(root: string, targetPath: string) {
  const relativePath = relative(root, targetPath);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

async function bufferFromUrl(imageUrl: string) {
  if (imageUrl.startsWith("data:image/")) {
    const base64 = imageUrl.split(",")[1];
    if (!base64) throw new Error("Image data is empty");
    return Buffer.from(base64, "base64");
  }

  const storedImagePath = resolveStoredImagePath(imageUrl);
  if (storedImagePath) return readFile(storedImagePath);
  if (imageUrl.startsWith("/api/asset-media/") || imageUrl.startsWith("/api/history-media/")) {
    throw new Error("Stored image path is not readable for join analysis.");
  }

  if (imageUrl.startsWith("/")) {
    const publicPath = resolve(PUBLIC_ROOT, imageUrl.split(/[?#]/)[0].replace(/^\/+/, ""));
    if (!isPathInsideDirectory(PUBLIC_ROOT, publicPath)) throw new Error("Image path is not allowed");
    return readFile(publicPath);
  }

  const response = await fetch(imageUrl);
  if (!response.ok) throw new Error(`Failed to fetch image for join analysis: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function loadImage(imageUrl: string): Promise<ImageInput> {
  const buffer = await bufferFromUrl(imageUrl);
  const metadata = await sharp(buffer, { limitInputPixels: false }).metadata();
  if (!metadata.width || !metadata.height) throw new Error("Unable to read image size for join analysis");
  return { buffer, width: metadata.width, height: metadata.height };
}

function overlapFromContracts(previous: JoinFeasibilitySection, next: JoinFeasibilitySection, previousHeight: number, nextHeight: number) {
  const previousPx = previous.boundaryContract?.bottomBlendZonePx || 0;
  const nextPx = next.boundaryContract?.topBlendZonePx || 0;
  const ratioPx = Math.round(Math.min(previousHeight, nextHeight) * Math.max(
    previous.boundaryContract?.preferredOverlapRatio || 0,
    next.boundaryContract?.preferredOverlapRatio || 0,
    0.12
  ));
  const overlap = Math.max(previousPx, nextPx, ratioPx);
  return Math.max(48, Math.min(340, overlap, Math.floor(previousHeight * 0.28), Math.floor(nextHeight * 0.28)));
}

async function resizedRawRegion(input: ImageInput, region: sharp.Region, width = 72, height = 72) {
  return sharp(input.buffer, { limitInputPixels: false })
    .extract(region)
    .resize(width, height, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
}

function lumaAt(raw: Buffer, index: number) {
  const r = raw[index] || 0;
  const g = raw[index + 1] || 0;
  const b = raw[index + 2] || 0;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function saturationAt(raw: Buffer, index: number) {
  const r = raw[index] || 0;
  const g = raw[index + 1] || 0;
  const b = raw[index + 2] || 0;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max > 0 ? (max - min) / max : 0;
}

function statsForRaw(raw: Buffer): RegionStats {
  let r = 0;
  let g = 0;
  let b = 0;
  let luma = 0;
  const pixelCount = Math.max(1, raw.length / 3);

  for (let index = 0; index < raw.length; index += 3) {
    r += raw[index] || 0;
    g += raw[index + 1] || 0;
    b += raw[index + 2] || 0;
    luma += lumaAt(raw, index);
  }

  const meanLuma = luma / pixelCount;
  let variance = 0;
  for (let index = 0; index < raw.length; index += 3) {
    variance += (lumaAt(raw, index) - meanLuma) ** 2;
  }

  return {
    meanR: r / pixelCount,
    meanG: g / pixelCount,
    meanB: b / pixelCount,
    meanLuma,
    lumaContrast: Math.sqrt(variance / pixelCount),
  };
}

function meanAbsDiff(left: Buffer, right: Buffer) {
  const length = Math.min(left.length, right.length);
  if (length === 0) return 255;
  let total = 0;
  for (let index = 0; index < length; index += 3) {
    total += Math.abs((left[index] || 0) - (right[index] || 0));
    total += Math.abs((left[index + 1] || 0) - (right[index + 1] || 0));
    total += Math.abs((left[index + 2] || 0) - (right[index + 2] || 0));
  }
  return total / length;
}

function verticalProfile(raw: Buffer, width: number, height: number) {
  const profile: number[] = [];
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let y = 0; y < height; y += 1) {
      sum += lumaAt(raw, (y * width + x) * 3);
    }
    profile.push(sum / height);
  }
  return profile;
}

function profileContinuity(left: Buffer, right: Buffer, width: number, height: number) {
  const leftProfile = verticalProfile(left, width, height);
  const rightProfile = verticalProfile(right, width, height);
  let diff = 0;
  for (let index = 0; index < width; index += 1) {
    diff += Math.abs(leftProfile[index] - rightProfile[index]);
  }
  return clamp(1 - diff / Math.max(1, width * 96));
}

function localEdge(raw: Buffer, width: number, height: number, x: number, y: number) {
  const left = Math.max(0, x - 1);
  const right = Math.min(width - 1, x + 1);
  const up = Math.max(0, y - 1);
  const down = Math.min(height - 1, y + 1);
  return (
    Math.abs(lumaAt(raw, (y * width + right) * 3) - lumaAt(raw, (y * width + left) * 3)) +
    Math.abs(lumaAt(raw, (down * width + x) * 3) - lumaAt(raw, (up * width + x) * 3))
  );
}

function maskRiskStats(raw: Buffer, width: number, height: number): MaskRiskStats {
  let highContrastPixels = 0;
  let lowSaturationHighContrastPixels = 0;
  let saturatedEdgePixels = 0;
  let lowEnergyPixels = 0;
  const rowVerticalGradient = new Float32Array(height);
  const pixelCount = Math.max(1, width * height);

  for (let y = 0; y < height; y += 1) {
    let rowVertical = 0;
    for (let x = 0; x < width; x += 1) {
      const pixelOffset = (y * width + x) * 3;
      const edge = localEdge(raw, width, height, x, y);
      const saturation = saturationAt(raw, pixelOffset);

      if (edge > 96) highContrastPixels += 1;
      if (edge > 72 && saturation < 0.28) lowSaturationHighContrastPixels += 1;
      if (edge > 72 && saturation > 0.32) saturatedEdgePixels += 1;
      if (edge < 28 && saturation < 0.62) lowEnergyPixels += 1;

      const up = Math.max(0, y - 1);
      const down = Math.min(height - 1, y + 1);
      rowVertical += Math.abs(lumaAt(raw, (down * width + x) * 3) - lumaAt(raw, (up * width + x) * 3));
    }
    rowVerticalGradient[y] = rowVertical / Math.max(width, 1);
  }

  const longLineRows = Array.from(rowVerticalGradient).filter((value) => value > 38).length;
  const highContrastRatio = highContrastPixels / pixelCount;
  const textLikeRatio = lowSaturationHighContrastPixels / pixelCount;
  const saturatedEdgeRatio = saturatedEdgePixels / pixelCount;
  const lowEnergyRatio = lowEnergyPixels / pixelCount;
  const longLineRisk = clamp((longLineRows / Math.max(height, 1)) * 3.5);

  return {
    textRisk: clamp(textLikeRatio * 5.2 + highContrastRatio * 1.15 + longLineRisk * 0.28),
    subjectRisk: clamp(saturatedEdgeRatio * 4.4 + highContrastRatio * 0.55),
    longLineRisk,
    lowEnergyAvailability: clamp(lowEnergyRatio * 2.4 + (1 - longLineRisk) * 0.22),
  };
}

function decideJoin(metrics: JoinMetrics): { decision: JoinDecision; reason: string[] } {
  const reason: string[] = [];

  if (
    metrics.overlapSSIM >= 0.82 &&
    metrics.featureMatchCount >= 40 &&
    metrics.lineContinuityScore >= 0.78 &&
    metrics.textCrossingRisk <= 0.2 &&
    metrics.subjectCrossingRisk <= 0.2 &&
    metrics.brightnessDelta <= 0.08
  ) {
    return { decision: "direct_stitch", reason: ["High overlap similarity, stable lines, and low text/subject crossing risk."] };
  }

  if (
    metrics.overlapSSIM >= 0.72 &&
    metrics.featureMatchCount >= 25 &&
    metrics.canFindLowEnergySeam &&
    metrics.textCrossingRisk <= 0.35 &&
    metrics.subjectCrossingRisk <= 0.35
  ) {
    return { decision: "seam_search_blend", reason: ["Mostly continuous pair; use low-energy seam search and multi-band blend."] };
  }

  if (
    metrics.backgroundSmoothnessScore >= 0.6 &&
    metrics.objectOcclusionRisk <= 0.4 &&
    metrics.textCrossingRisk <= 0.4 &&
    metrics.subjectCrossingRisk <= 0.4
  ) {
    reason.push("Background is smooth enough for bridge regeneration, but MVP will record bridge fallback before using a model bridge.");
    return { decision: "bridge_regen", reason };
  }

  if (metrics.textCrossingRisk <= 0.6 && metrics.subjectCrossingRisk <= 0.6 && metrics.backgroundSmoothnessScore >= 0.35) {
    return { decision: "designed_separator", reason: ["Pair is not safely seamless; use a designed separator instead of fake seamless stitching."] };
  }

  return { decision: "reject_pair", reason: ["Pair is not stitchable: severe visual drift or high crossing risk near the boundary."] };
}

export async function analyzeJoinFeasibilityPair(
  previous: JoinFeasibilitySection,
  next: JoinFeasibilitySection
): Promise<JoinPlan> {
  const previousImage = await loadImage(previous.imageUrl);
  const nextImage = await loadImage(next.imageUrl);
  const targetWidth = Math.min(previousImage.width, nextImage.width);
  const normalizedPrevious: ImageInput = previousImage.width === targetWidth
    ? previousImage
    : {
        buffer: await sharp(previousImage.buffer, { limitInputPixels: false }).resize({ width: targetWidth }).png().toBuffer(),
        width: targetWidth,
        height: Math.round(previousImage.height * targetWidth / previousImage.width),
      };
  const normalizedNext: ImageInput = nextImage.width === targetWidth
    ? nextImage
    : {
        buffer: await sharp(nextImage.buffer, { limitInputPixels: false }).resize({ width: targetWidth }).png().toBuffer(),
        width: targetWidth,
        height: Math.round(nextImage.height * targetWidth / nextImage.width),
      };
  const overlapPx = overlapFromContracts(previous, next, normalizedPrevious.height, normalizedNext.height);
  const sampleWidth = 72;
  const sampleHeight = 72;
  const previousRaw = await resizedRawRegion(
    normalizedPrevious,
    { left: 0, top: normalizedPrevious.height - overlapPx, width: targetWidth, height: overlapPx },
    sampleWidth,
    sampleHeight
  );
  const nextRaw = await resizedRawRegion(
    normalizedNext,
    { left: 0, top: 0, width: targetWidth, height: overlapPx },
    sampleWidth,
    sampleHeight
  );
  const previousStats = statsForRaw(previousRaw);
  const nextStats = statsForRaw(nextRaw);
  const diff = meanAbsDiff(previousRaw, nextRaw);
  const overlapSSIM = roundMetric(1 - diff / 96);
  const lineContinuityScore = roundMetric(profileContinuity(previousRaw, nextRaw, sampleWidth, sampleHeight));
  const brightnessDelta = roundMetric(Math.abs(previousStats.meanLuma - nextStats.meanLuma) / 255);
  const colorTemperatureDelta = roundMetric(Math.abs((previousStats.meanR - previousStats.meanB) - (nextStats.meanR - nextStats.meanB)) / 255);
  const averageContrast = (previousStats.lumaContrast + nextStats.lumaContrast) / 2;
  const previousMaskRisk = maskRiskStats(previousRaw, sampleWidth, sampleHeight);
  const nextMaskRisk = maskRiskStats(nextRaw, sampleWidth, sampleHeight);
  const longLineRisk = Math.max(previousMaskRisk.longLineRisk, nextMaskRisk.longLineRisk);
  const backgroundSmoothnessScore = roundMetric(1 - averageContrast / 88 - longLineRisk * 0.18);
  const textCrossingRisk = roundMetric(Math.max(
    clamp((averageContrast - 42) / 90),
    previousMaskRisk.textRisk,
    nextMaskRisk.textRisk
  ));
  const subjectCrossingRisk = roundMetric(Math.max(
    clamp((averageContrast - 54) / 95 + (1 - lineContinuityScore) * 0.2),
    previousMaskRisk.subjectRisk,
    nextMaskRisk.subjectRisk
  ));
  const lowEnergyAvailability = Math.max(previousMaskRisk.lowEnergyAvailability, nextMaskRisk.lowEnergyAvailability);
  const featureMatchCount = Math.max(0, Math.round(overlapSSIM * 38 + lineContinuityScore * 26 - textCrossingRisk * 16 - subjectCrossingRisk * 10));
  const objectOcclusionRisk = roundMetric(Math.max(subjectCrossingRisk, clamp((averageContrast - 68) / 100), longLineRisk * 0.65));

  const metrics: JoinMetrics = {
    overlapSSIM,
    featureMatchCount,
    lineContinuityScore,
    textCrossingRisk,
    subjectCrossingRisk,
    brightnessDelta,
    colorTemperatureDelta,
    backgroundSmoothnessScore,
    objectOcclusionRisk,
    canFindLowEnergySeam: lowEnergyAvailability >= 0.42 && textCrossingRisk <= 0.55 && subjectCrossingRisk <= 0.55,
  };
  const { decision, reason } = decideJoin(metrics);

  return {
    pair: [previous.sectionId, next.sectionId],
    metrics,
    decision,
    reason,
    overlapPx,
    fallback: decision === "bridge_regen"
      ? "bridge_regen_pending"
      : decision === "designed_separator"
        ? "designed_separator_applied"
        : decision === "reject_pair"
          ? "regenerate_section"
          : undefined,
  };
}

export async function analyzeJoinFeasibility(sections: JoinFeasibilitySection[]) {
  const ordered = sections.filter((section) => section.imageUrl).sort((left, right) => left.sectionId - right.sectionId);
  const plans: JoinPlan[] = [];
  for (let index = 0; index < ordered.length - 1; index += 1) {
    plans.push(await analyzeJoinFeasibilityPair(ordered[index], ordered[index + 1]));
  }
  return plans;
}
