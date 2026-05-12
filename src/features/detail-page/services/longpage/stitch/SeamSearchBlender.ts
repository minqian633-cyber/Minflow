import sharp from "sharp";
import type { JoinDecision, JoinPlan } from "../../../types/longpage";
import { createDesignedSeparator } from "./DesignedSeparatorService";

export interface StitchImageBuffer {
  buffer: Buffer;
  width: number;
  height: number;
}

function clampByte(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const x = Math.max(0, Math.min(1, (value - edge0) / Math.max(1, edge1 - edge0)));
  return x * x * (3 - 2 * x);
}

async function rawImage(input: StitchImageBuffer) {
  return sharp(input.buffer, { limitInputPixels: false })
    .removeAlpha()
    .raw()
    .toBuffer();
}

function luma(raw: Buffer, pixelIndex: number) {
  const offset = pixelIndex * 3;
  return 0.2126 * (raw[offset] || 0) + 0.7152 * (raw[offset + 1] || 0) + 0.0722 * (raw[offset + 2] || 0);
}

function saturationAt(raw: Buffer, pixelIndex: number) {
  const offset = pixelIndex * 3;
  const r = raw[offset] || 0;
  const g = raw[offset + 1] || 0;
  const b = raw[offset + 2] || 0;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max > 0 ? (max - min) / max : 0;
}

function meanColor(raw: Buffer, width: number, startY: number, height: number) {
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let y = startY; y < startY + height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      r += raw[offset] || 0;
      g += raw[offset + 1] || 0;
      b += raw[offset + 2] || 0;
      count += 1;
    }
  }
  return {
    r: r / Math.max(1, count),
    g: g / Math.max(1, count),
    b: b / Math.max(1, count),
  };
}

function applyColorOffset(raw: Buffer, offset: { r: number; g: number; b: number }, strength: number) {
  const output = Buffer.from(raw);
  for (let index = 0; index < output.length; index += 3) {
    output[index] = clampByte((output[index] || 0) + offset.r * strength);
    output[index + 1] = clampByte((output[index + 1] || 0) + offset.g * strength);
    output[index + 2] = clampByte((output[index + 2] || 0) + offset.b * strength);
  }
  return output;
}

interface EnergyContext {
  rowLongLinePenalty: Float32Array;
  columnLongLinePenalty: Float32Array;
}

function localEdgeStrength(raw: Buffer, width: number, height: number, x: number, y: number) {
  const left = Math.max(0, x - 1);
  const right = Math.min(width - 1, x + 1);
  const up = Math.max(0, y - 1);
  const down = Math.min(height - 1, y + 1);
  return (
    Math.abs(luma(raw, y * width + right) - luma(raw, y * width + left)) +
    Math.abs(luma(raw, down * width + x) - luma(raw, up * width + x))
  );
}

function buildEnergyContext(previousRaw: Buffer, nextRaw: Buffer, width: number, height: number): EnergyContext {
  const rowLongLinePenalty = new Float32Array(height);
  const columnLongLinePenalty = new Float32Array(width);

  for (let y = 0; y < height; y += 1) {
    let verticalGradient = 0;
    for (let x = 0; x < width; x += 1) {
      const up = Math.max(0, y - 1);
      const down = Math.min(height - 1, y + 1);
      verticalGradient += Math.abs(luma(previousRaw, down * width + x) - luma(previousRaw, up * width + x));
      verticalGradient += Math.abs(luma(nextRaw, down * width + x) - luma(nextRaw, up * width + x));
    }
    rowLongLinePenalty[y] = clamp01((verticalGradient / Math.max(width * 2, 1) - 26) / 58) * 130;
  }

  for (let x = 0; x < width; x += 1) {
    let horizontalGradient = 0;
    for (let y = 0; y < height; y += 1) {
      const left = Math.max(0, x - 1);
      const right = Math.min(width - 1, x + 1);
      horizontalGradient += Math.abs(luma(previousRaw, y * width + right) - luma(previousRaw, y * width + left));
      horizontalGradient += Math.abs(luma(nextRaw, y * width + right) - luma(nextRaw, y * width + left));
    }
    columnLongLinePenalty[x] = clamp01((horizontalGradient / Math.max(height * 2, 1) - 30) / 70) * 90;
  }

  return { rowLongLinePenalty, columnLongLinePenalty };
}

function textMaskPenaltyAt(previousRaw: Buffer, nextRaw: Buffer, width: number, height: number, x: number, y: number) {
  const pixelIndex = y * width + x;
  const edge = Math.max(
    localEdgeStrength(previousRaw, width, height, x, y),
    localEdgeStrength(nextRaw, width, height, x, y)
  );
  const saturation = (saturationAt(previousRaw, pixelIndex) + saturationAt(nextRaw, pixelIndex)) / 2;
  const lowSaturationHighContrast = smoothstep(60, 145, edge) * (1 - smoothstep(0.18, 0.42, saturation));
  return lowSaturationHighContrast * 180;
}

function salientObjectPenaltyAt(previousRaw: Buffer, nextRaw: Buffer, width: number, height: number, x: number, y: number) {
  const pixelIndex = y * width + x;
  const edge = (
    localEdgeStrength(previousRaw, width, height, x, y) +
    localEdgeStrength(nextRaw, width, height, x, y)
  ) / 2;
  const saturation = (saturationAt(previousRaw, pixelIndex) + saturationAt(nextRaw, pixelIndex)) / 2;
  return clamp01(edge / 180) * 85 + clamp01((saturation - 0.28) / 0.42) * 95;
}

function energyAt(
  previousRaw: Buffer,
  nextRaw: Buffer,
  width: number,
  height: number,
  x: number,
  y: number,
  context: EnergyContext
) {
  const pixelIndex = y * width + x;
  const offset = pixelIndex * 3;
  const gradientDiff =
    Math.abs((previousRaw[offset] || 0) - (nextRaw[offset] || 0)) +
    Math.abs((previousRaw[offset + 1] || 0) - (nextRaw[offset + 1] || 0)) +
    Math.abs((previousRaw[offset + 2] || 0) - (nextRaw[offset + 2] || 0));
  const edgeStrength =
    localEdgeStrength(previousRaw, width, height, x, y) +
    localEdgeStrength(nextRaw, width, height, x, y);
  const textMaskPenalty = textMaskPenaltyAt(previousRaw, nextRaw, width, height, x, y);
  const salientObjectPenalty = salientObjectPenaltyAt(previousRaw, nextRaw, width, height, x, y);
  const longLinePenalty = (context.rowLongLinePenalty[y] || 0) + (context.columnLongLinePenalty[x] || 0);

  return (
    gradientDiff * 1.0 +
    edgeStrength * 1.5 +
    textMaskPenalty * 3.0 +
    salientObjectPenalty * 2.5 +
    longLinePenalty * 2.0
  );
}

function findLowEnergySeam(previousOverlapRaw: Buffer, nextOverlapRaw: Buffer, width: number, height: number) {
  const costs = Array.from({ length: height }, () => 0);
  const backtrack = Array.from({ length: width }, () => new Int16Array(height));
  const context = buildEnergyContext(previousOverlapRaw, nextOverlapRaw, width, height);

  for (let y = 0; y < height; y += 1) {
    costs[y] = energyAt(previousOverlapRaw, nextOverlapRaw, width, height, 0, y, context);
  }

  for (let x = 1; x < width; x += 1) {
    const nextCosts = Array.from({ length: height }, () => Number.POSITIVE_INFINITY);
    for (let y = 0; y < height; y += 1) {
      let bestY = y;
      let bestCost = costs[y];
      for (const candidateY of [y - 1, y + 1]) {
        if (candidateY >= 0 && candidateY < height && costs[candidateY] < bestCost) {
          bestY = candidateY;
          bestCost = costs[candidateY];
        }
      }
      nextCosts[y] = bestCost + energyAt(previousOverlapRaw, nextOverlapRaw, width, height, x, y, context);
      backtrack[x][y] = bestY;
    }
    costs.splice(0, costs.length, ...nextCosts);
  }

  let seamY = 0;
  let bestCost = costs[0];
  for (let y = 1; y < height; y += 1) {
    if (costs[y] < bestCost) {
      bestCost = costs[y];
      seamY = y;
    }
  }

  const path = new Int16Array(width);
  path[width - 1] = seamY;
  for (let x = width - 1; x > 0; x -= 1) {
    path[x - 1] = backtrack[x][path[x]];
  }
  return path;
}

function smoothSeamPath(path: Int16Array, height: number, radius = 7) {
  const output = new Int16Array(path.length);
  for (let x = 0; x < path.length; x += 1) {
    let weighted = 0;
    let totalWeight = 0;
    for (let offset = -radius; offset <= radius; offset += 1) {
      const sampleX = Math.max(0, Math.min(path.length - 1, x + offset));
      const weight = radius + 1 - Math.abs(offset);
      weighted += path[sampleX] * weight;
      totalWeight += weight;
    }
    output[x] = Math.max(0, Math.min(height - 1, Math.round(weighted / Math.max(1, totalWeight))));
  }
  return output;
}

function blendFeatherForDecision(decision: JoinDecision) {
  if (decision === "direct_stitch") return 10;
  if (decision === "bridge_regen") return 72;
  return 44;
}

function effectiveOverlapHeight(previous: StitchImageBuffer, next: StitchImageBuffer, joinPlan: JoinPlan) {
  const requestedOverlap = Math.max(24, Math.min(joinPlan.overlapPx || 96, previous.height, next.height));
  if (joinPlan.decision === "direct_stitch") return requestedOverlap;

  const heightBasedCap = Math.round(Math.min(previous.height, next.height) * 0.07);
  const softCap = Math.max(72, Math.min(128, heightBasedCap));
  return Math.max(48, Math.min(requestedOverlap, softCap, previous.height, next.height));
}

function rowMeanColor(raw: Buffer, width: number, y: number) {
  let r = 0;
  let g = 0;
  let b = 0;
  for (let x = 0; x < width; x += 1) {
    const offset = (y * width + x) * 3;
    r += raw[offset] || 0;
    g += raw[offset + 1] || 0;
    b += raw[offset + 2] || 0;
  }
  return { r: r / width, g: g / width, b: b / width };
}

function applyLowFrequencyOverlapMatch(previousOverlap: Buffer, nextOverlap: Buffer, width: number, height: number, strength: number) {
  const output = Buffer.from(nextOverlap);
  for (let y = 0; y < height; y += 1) {
    const previousColor = rowMeanColor(previousOverlap, width, y);
    const nextColor = rowMeanColor(nextOverlap, width, y);
    const fade = 1 - smoothstep(0, height - 1, y);
    const rowStrength = strength * fade;
    const offset = {
      r: (previousColor.r - nextColor.r) * rowStrength,
      g: (previousColor.g - nextColor.g) * rowStrength,
      b: (previousColor.b - nextColor.b) * rowStrength,
    };
    for (let x = 0; x < width; x += 1) {
      const pixelOffset = (y * width + x) * 3;
      output[pixelOffset] = clampByte((output[pixelOffset] || 0) + offset.r);
      output[pixelOffset + 1] = clampByte((output[pixelOffset + 1] || 0) + offset.g);
      output[pixelOffset + 2] = clampByte((output[pixelOffset + 2] || 0) + offset.b);
    }
  }
  return output;
}

async function blurRawBuffer(raw: Buffer, width: number, height: number, radius: number) {
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .blur(radius)
    .raw()
    .toBuffer();
}

function blendAlphaForPixel(seamY: number, feather: number, y: number, overlapHeight: number, decision: JoinDecision) {
  const seamAlpha = smoothstep(seamY - feather, seamY + feather, y);
  if (decision === "direct_stitch") return seamAlpha;
  const verticalAlpha = smoothstep(0, overlapHeight - 1, y);
  return clamp01(seamAlpha * 0.78 + verticalAlpha * 0.22);
}

function detailAlphaForPixel(alpha: number, decision: JoinDecision) {
  if (decision === "direct_stitch") return alpha;
  return smoothstep(0.46, 0.54, alpha);
}

function lowFrequencyAlphaForPixel(alpha: number, decision: JoinDecision) {
  if (decision === "direct_stitch") return alpha;
  return smoothstep(0.24, 0.76, alpha);
}

function multibandBlendPixel(
  previousOverlap: Buffer,
  nextOverlap: Buffer,
  previousLow: Buffer,
  nextLow: Buffer,
  offset: number,
  alpha: number,
  detailAlpha: number
) {
  const output = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) {
    const channelOffset = offset + channel;
    const previousLowValue = previousLow[channelOffset] || 0;
    const nextLowValue = nextLow[channelOffset] || 0;
    const previousDetail = (previousOverlap[channelOffset] || 0) - previousLowValue;
    const nextDetail = (nextOverlap[channelOffset] || 0) - nextLowValue;
    const low = previousLowValue * (1 - alpha) + nextLowValue * alpha;
    const detail = previousDetail * (1 - detailAlpha) + nextDetail * detailAlpha;
    output[channel] = clampByte(low + detail);
  }
  return output;
}

async function blurredBand(input: StitchImageBuffer, regionTop: number, regionHeight: number, outputHeight: number) {
  return sharp(input.buffer, { limitInputPixels: false })
    .extract({ left: 0, top: regionTop, width: input.width, height: regionHeight })
    .resize(input.width, outputHeight, { fit: "fill" })
    .blur(Math.max(4, Math.round(outputHeight / 18)))
    .removeAlpha()
    .raw()
    .toBuffer();
}

async function mergeImagesWithLocalBridge(previous: StitchImageBuffer, next: StitchImageBuffer, joinPlan: JoinPlan): Promise<StitchImageBuffer> {
  const width = previous.width;
  const bridgeHeight = Math.max(64, Math.min(180, joinPlan.overlapPx || 96, Math.floor(previous.height * 0.18), Math.floor(next.height * 0.18)));
  const previousBandHeight = Math.min(bridgeHeight, previous.height);
  const nextBandHeight = Math.min(bridgeHeight, next.height);
  const previousBand = await blurredBand(previous, previous.height - previousBandHeight, previousBandHeight, bridgeHeight);
  const nextBand = await blurredBand(next, 0, nextBandHeight, bridgeHeight);
  const bridgeRaw = Buffer.alloc(width * bridgeHeight * 3);

  for (let y = 0; y < bridgeHeight; y += 1) {
    const alpha = smoothstep(0, bridgeHeight - 1, y);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      bridgeRaw[offset] = clampByte((previousBand[offset] || 0) * (1 - alpha) + (nextBand[offset] || 0) * alpha);
      bridgeRaw[offset + 1] = clampByte((previousBand[offset + 1] || 0) * (1 - alpha) + (nextBand[offset + 1] || 0) * alpha);
      bridgeRaw[offset + 2] = clampByte((previousBand[offset + 2] || 0) * (1 - alpha) + (nextBand[offset + 2] || 0) * alpha);
    }
  }

  const bridgeBuffer = await sharp(bridgeRaw, { raw: { width, height: bridgeHeight, channels: 3 } })
    .png()
    .toBuffer();
  const outputHeight = previous.height + bridgeHeight + next.height;
  const output = await sharp({
    create: {
      width,
      height: outputHeight,
      channels: 3,
      background: "#ffffff",
    },
  })
    .composite([
      { input: previous.buffer, top: 0, left: 0 },
      { input: bridgeBuffer, top: previous.height, left: 0 },
      { input: next.buffer, top: previous.height + bridgeHeight, left: 0 },
    ])
    .png()
    .toBuffer();

  return { buffer: output, width, height: outputHeight };
}

export async function mergeImagesWithJoinPlan(previous: StitchImageBuffer, next: StitchImageBuffer, joinPlan: JoinPlan): Promise<StitchImageBuffer> {
  if (previous.width !== next.width) throw new Error("Stitch buffers must be normalized to the same width before blending.");

  if (joinPlan.decision === "designed_separator" || joinPlan.decision === "reject_pair") {
    const previousRaw = await rawImage(previous);
    const nextRaw = await rawImage(next);
    const topColor = meanColor(previousRaw, previous.width, Math.max(0, previous.height - 24), Math.min(24, previous.height));
    const bottomColor = meanColor(nextRaw, next.width, 0, Math.min(24, next.height));
    const separatorBuffer = await createDesignedSeparator({
      width: previous.width,
      height: joinPlan.decision === "reject_pair" ? 40 : 28,
      topColor,
      bottomColor,
    });
    const separatorMeta = await sharp(separatorBuffer, { limitInputPixels: false }).metadata();
    const separatorHeight = separatorMeta.height || 28;
    const outputHeight = previous.height + separatorHeight + next.height;
    const output = await sharp({
      create: {
        width: previous.width,
        height: outputHeight,
        channels: 3,
        background: "#ffffff",
      },
    })
      .composite([
        { input: previous.buffer, top: 0, left: 0 },
        { input: separatorBuffer, top: previous.height, left: 0 },
        { input: next.buffer, top: previous.height + separatorHeight, left: 0 },
      ])
      .png()
      .toBuffer();
    return { buffer: output, width: previous.width, height: outputHeight };
  }

  if (joinPlan.decision === "bridge_regen") {
    return mergeImagesWithLocalBridge(previous, next, joinPlan);
  }

  const overlapHeight = effectiveOverlapHeight(previous, next, joinPlan);
  const width = previous.width;
  const previousRaw = await rawImage(previous);
  const nextRawOriginal = await rawImage(next);
  const previousColor = meanColor(previousRaw, width, previous.height - overlapHeight, overlapHeight);
  const nextColor = meanColor(nextRawOriginal, width, 0, overlapHeight);
  const nextRaw = applyColorOffset(
    nextRawOriginal,
    {
      r: previousColor.r - nextColor.r,
      g: previousColor.g - nextColor.g,
      b: previousColor.b - nextColor.b,
    },
    joinPlan.decision === "direct_stitch" ? 0.25 : 0.55
  );

  const previousOverlap = Buffer.alloc(width * overlapHeight * 3);
  const nextOverlap = Buffer.alloc(width * overlapHeight * 3);
  for (let y = 0; y < overlapHeight; y += 1) {
    const previousStart = ((previous.height - overlapHeight + y) * width) * 3;
    const nextStart = (y * width) * 3;
    previousRaw.copy(previousOverlap, y * width * 3, previousStart, previousStart + width * 3);
    nextRaw.copy(nextOverlap, y * width * 3, nextStart, nextStart + width * 3);
  }
  const nextOverlapMatched = applyLowFrequencyOverlapMatch(
    previousOverlap,
    nextOverlap,
    width,
    overlapHeight,
    joinPlan.decision === "direct_stitch" ? 0.18 : 0.42
  );
  const lowFrequencyBlurRadius = Math.max(6, Math.min(22, Math.round(overlapHeight / 12)));
  const previousOverlapLow = await blurRawBuffer(previousOverlap, width, overlapHeight, lowFrequencyBlurRadius);
  const nextOverlapLow = await blurRawBuffer(nextOverlapMatched, width, overlapHeight, lowFrequencyBlurRadius);
  const seamPath = smoothSeamPath(findLowEnergySeam(previousOverlap, nextOverlapMatched, width, overlapHeight), overlapHeight);
  const feather = blendFeatherForDecision(joinPlan.decision);
  const outputHeight = previous.height + next.height - overlapHeight;
  const outputRaw = Buffer.alloc(width * outputHeight * 3);

  for (let y = 0; y < previous.height - overlapHeight; y += 1) {
    previousRaw.copy(outputRaw, y * width * 3, y * width * 3, (y + 1) * width * 3);
  }

  const overlapOutputTop = previous.height - overlapHeight;
  for (let y = 0; y < overlapHeight; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const outOffset = ((overlapOutputTop + y) * width + x) * 3;
      const overlapOffset = (y * width + x) * 3;
      const alpha = blendAlphaForPixel(seamPath[x], feather, y, overlapHeight, joinPlan.decision);
      const lowFrequencyAlpha = lowFrequencyAlphaForPixel(alpha, joinPlan.decision);
      const detailAlpha = detailAlphaForPixel(alpha, joinPlan.decision);
      const blended = multibandBlendPixel(
        previousOverlap,
        nextOverlapMatched,
        previousOverlapLow,
        nextOverlapLow,
        overlapOffset,
        lowFrequencyAlpha,
        detailAlpha
      );
      outputRaw[outOffset] = blended[0];
      outputRaw[outOffset + 1] = blended[1];
      outputRaw[outOffset + 2] = blended[2];
    }
  }

  for (let y = overlapHeight; y < next.height; y += 1) {
    const outputY = previous.height - overlapHeight + y;
    const nextStart = y * width * 3;
    nextRaw.copy(outputRaw, outputY * width * 3, nextStart, nextStart + width * 3);
  }

  const buffer = await sharp(outputRaw, { raw: { width, height: outputHeight, channels: 3 } })
    .png()
    .toBuffer();
  return { buffer, width, height: outputHeight };
}
