import sharp from "sharp";

export type OutpaintRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OutpaintMargins = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type OutpaintRequest = {
  sourceNodeId: string;
  sourceImageUrl: string;
  sourceNaturalWidth: number;
  sourceNaturalHeight: number;
  sourceCanvasRect: OutpaintRect;
  targetCanvasRect: OutpaintRect;
  marginsCanvas: OutpaintMargins;
  aspectRatioPreset?: string;
  prompt?: string;
  model?: string;
  providerId?: string;
  modelConfigId?: string;
  resolution?: string;
  count?: number;
  dryRun?: boolean;
};

export type OutpaintDryRunResult = {
  ok: true;
  dryRun: true;
  outpaintStrategy: "single_global_outpaint";
  sourceImage: {
    width: number;
    height: number;
  };
  targetImage: {
    width: number;
    height: number;
  };
  marginsPixels: OutpaintMargins;
  imagePlacement: OutpaintRect;
  maskSummary: {
    width: number;
    height: number;
    editableRegionCount: number;
    editableBounds: OutpaintRect;
  };
};

export type PreparedOutpaintEdit = OutpaintDryRunResult & {
  sourcePng: Buffer;
  imagePng: Buffer;
  maskPng: Buffer;
  featherRadius: number;
};

export type ComposedOutpaintResult = {
  buffer: Buffer;
  mimeType: "image/png";
  width: number;
  height: number;
  metadata: {
    sourcePixelLocked: true;
    featherRadius: number;
    outpaintStrategy: "single_global_outpaint";
  };
};

export const OUTPAINT_FEATHER_RADIUS_PX = 16;
export const OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX = 16;
const OUTPAINT_FEATHER_EDGE_ALPHA = 168;

const DEFAULT_OUTPAINT_PROMPT =
  "Extend the image naturally beyond its original boundaries. Continue the same scene, lighting, perspective, colors, depth of field, texture, architecture, foliage, ground, and spatial layout. Preserve the original image content exactly. Only generate the newly expanded outer areas. Do not add new readable text, logos, watermarks, extra people, extra products, or unrelated objects unless required by the existing scene.";

export class OutpaintGeometryError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "OutpaintGeometryError";
    this.status = status;
  }
}

function isFiniteNumber(value: number) {
  return Number.isFinite(value) && !Number.isNaN(value);
}

function assertFiniteRect(rect: OutpaintRect, label: string) {
  if (
    !isFiniteNumber(rect.x) ||
    !isFiniteNumber(rect.y) ||
    !isFiniteNumber(rect.width) ||
    !isFiniteNumber(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    throw new OutpaintGeometryError(`${label} 尺寸无效。`);
  }
}

function assertFiniteMargins(margins: OutpaintMargins) {
  if (
    !isFiniteNumber(margins.left) ||
    !isFiniteNumber(margins.top) ||
    !isFiniteNumber(margins.right) ||
    !isFiniteNumber(margins.bottom) ||
    margins.left < 0 ||
    margins.top < 0 ||
    margins.right < 0 ||
    margins.bottom < 0
  ) {
    throw new OutpaintGeometryError("扩图边距无效。");
  }
}

export function getOutpaintMarginsFromRects(sourceCanvasRect: OutpaintRect, targetCanvasRect: OutpaintRect): OutpaintMargins {
  assertFiniteRect(sourceCanvasRect, "原图画布区域");
  assertFiniteRect(targetCanvasRect, "扩图目标区域");

  const sourceRight = sourceCanvasRect.x + sourceCanvasRect.width;
  const sourceBottom = sourceCanvasRect.y + sourceCanvasRect.height;
  const targetRight = targetCanvasRect.x + targetCanvasRect.width;
  const targetBottom = targetCanvasRect.y + targetCanvasRect.height;

  if (
    targetCanvasRect.x > sourceCanvasRect.x ||
    targetCanvasRect.y > sourceCanvasRect.y ||
    targetRight < sourceRight ||
    targetBottom < sourceBottom
  ) {
    throw new OutpaintGeometryError("扩图目标框必须完整包含原图区域。");
  }

  return {
    left: Math.round(sourceCanvasRect.x - targetCanvasRect.x),
    top: Math.round(sourceCanvasRect.y - targetCanvasRect.y),
    right: Math.round(targetRight - sourceRight),
    bottom: Math.round(targetBottom - sourceBottom),
  };
}

function assertMarginsMatchRects(provided: OutpaintMargins, expected: OutpaintMargins) {
  const tolerance = 1;
  const keys = ["left", "top", "right", "bottom"] as const;
  const mismatch = keys.some((key) => Math.abs(provided[key] - expected[key]) > tolerance);
  if (mismatch) {
    throw new OutpaintGeometryError("扩图边距和目标框不一致，请重新进入扩图模式后再试。");
  }
}

function getEditableBounds(targetWidth: number, targetHeight: number, marginsPixels: OutpaintMargins): OutpaintRect {
  const expandedSideCount =
    (marginsPixels.left > 0 ? 1 : 0) +
    (marginsPixels.top > 0 ? 1 : 0) +
    (marginsPixels.right > 0 ? 1 : 0) +
    (marginsPixels.bottom > 0 ? 1 : 0);

  if (expandedSideCount > 1) {
    return { x: 0, y: 0, width: targetWidth, height: targetHeight };
  }

  if (marginsPixels.left > 0) {
    return { x: 0, y: 0, width: marginsPixels.left, height: targetHeight };
  }

  if (marginsPixels.right > 0) {
    return { x: targetWidth - marginsPixels.right, y: 0, width: marginsPixels.right, height: targetHeight };
  }

  if (marginsPixels.top > 0) {
    return { x: 0, y: 0, width: targetWidth, height: marginsPixels.top };
  }

  if (marginsPixels.bottom > 0) {
    return { x: 0, y: targetHeight - marginsPixels.bottom, width: targetWidth, height: marginsPixels.bottom };
  }

  return { x: 0, y: 0, width: 0, height: 0 };
}

export function createOutpaintDryRunResult(input: {
  sourceNaturalWidth: number;
  sourceNaturalHeight: number;
  sourceCanvasRect: OutpaintRect;
  targetCanvasRect: OutpaintRect;
  marginsCanvas: OutpaintMargins;
}): OutpaintDryRunResult {
  if (
    !isFiniteNumber(input.sourceNaturalWidth) ||
    !isFiniteNumber(input.sourceNaturalHeight) ||
    input.sourceNaturalWidth <= 0 ||
    input.sourceNaturalHeight <= 0
  ) {
    throw new OutpaintGeometryError("原图尺寸无效。");
  }

  assertFiniteRect(input.sourceCanvasRect, "原图画布区域");
  assertFiniteRect(input.targetCanvasRect, "扩图目标区域");
  assertFiniteMargins(input.marginsCanvas);
  const expectedMarginsCanvas = getOutpaintMarginsFromRects(input.sourceCanvasRect, input.targetCanvasRect);
  assertMarginsMatchRects(input.marginsCanvas, expectedMarginsCanvas);

  const canvasScaleX = input.sourceNaturalWidth / input.sourceCanvasRect.width;
  const canvasScaleY = input.sourceNaturalHeight / input.sourceCanvasRect.height;
  const marginsPixels = {
    left: Math.round(input.marginsCanvas.left * canvasScaleX),
    top: Math.round(input.marginsCanvas.top * canvasScaleY),
    right: Math.round(input.marginsCanvas.right * canvasScaleX),
    bottom: Math.round(input.marginsCanvas.bottom * canvasScaleY),
  };
  const editableRegionCount = marginsPixels.left + marginsPixels.top + marginsPixels.right + marginsPixels.bottom > 0 ? 1 : 0;
  if (editableRegionCount === 0) {
    throw new OutpaintGeometryError("请先向外扩展画布范围后再生成。");
  }

  const targetWidth = Math.max(1, Math.round(input.sourceNaturalWidth + marginsPixels.left + marginsPixels.right));
  const targetHeight = Math.max(1, Math.round(input.sourceNaturalHeight + marginsPixels.top + marginsPixels.bottom));

  return {
    ok: true,
    dryRun: true,
    outpaintStrategy: "single_global_outpaint",
    sourceImage: {
      width: Math.round(input.sourceNaturalWidth),
      height: Math.round(input.sourceNaturalHeight),
    },
    targetImage: {
      width: targetWidth,
      height: targetHeight,
    },
    marginsPixels,
    imagePlacement: {
      x: marginsPixels.left,
      y: marginsPixels.top,
      width: Math.round(input.sourceNaturalWidth),
      height: Math.round(input.sourceNaturalHeight),
    },
    maskSummary: {
      width: targetWidth,
      height: targetHeight,
      editableRegionCount,
      editableBounds: getEditableBounds(targetWidth, targetHeight, marginsPixels),
    },
  };
}

function alignDimensionUp(value: number, granularity: number) {
  return Math.ceil(value / granularity) * granularity;
}

function alignGeometryForProvider(geometry: OutpaintDryRunResult): OutpaintDryRunResult {
  // The image edit provider rejects arbitrary sizes, so pad the single global canvas instead of splitting the outpaint by side.
  const targetWidth = alignDimensionUp(geometry.targetImage.width, OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX);
  const targetHeight = alignDimensionUp(geometry.targetImage.height, OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX);
  const extraRight = targetWidth - geometry.targetImage.width;
  const extraBottom = targetHeight - geometry.targetImage.height;

  if (extraRight === 0 && extraBottom === 0) return geometry;

  const marginsPixels = {
    ...geometry.marginsPixels,
    right: geometry.marginsPixels.right + extraRight,
    bottom: geometry.marginsPixels.bottom + extraBottom,
  };

  return {
    ...geometry,
    targetImage: {
      width: targetWidth,
      height: targetHeight,
    },
    marginsPixels,
    maskSummary: {
      ...geometry.maskSummary,
      width: targetWidth,
      height: targetHeight,
      editableBounds: getEditableBounds(targetWidth, targetHeight, marginsPixels),
    },
  };
}

export function buildOutpaintPrompt(userPrompt: string | undefined) {
  const normalizedPrompt = userPrompt?.trim();
  if (!normalizedPrompt) return DEFAULT_OUTPAINT_PROMPT;

  return [
    "User instruction for the expanded area:",
    normalizedPrompt,
    "",
    "Follow the instruction only for the newly expanded outer areas. Preserve the original image content exactly. Keep the same perspective, lighting, color temperature, depth of field, and spatial continuity. Do not alter the original subject, person, product, text, logo, layout, or existing composition.",
  ].join("\n");
}

function getFeatherRadius(sourceWidth: number, sourceHeight: number) {
  return Math.max(0, Math.min(OUTPAINT_FEATHER_RADIUS_PX, Math.floor(Math.min(sourceWidth, sourceHeight) / 8)));
}

async function normalizeSourceImage(sourceImageBuffer: Buffer) {
  const normalized = await sharp(sourceImageBuffer).rotate().ensureAlpha().png().toBuffer({ resolveWithObject: true });
  if (!normalized.info.width || !normalized.info.height) {
    throw new OutpaintGeometryError("原图尺寸无效。");
  }

  return {
    buffer: normalized.data,
    width: normalized.info.width,
    height: normalized.info.height,
  };
}

async function createProviderMask(input: { width: number; height: number; imagePlacement: OutpaintRect }) {
  const lockedSourceRegion = await sharp({
    create: {
      width: input.imagePlacement.width,
      height: input.imagePlacement.height,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: input.width,
      height: input.height,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    },
  })
    .composite([{ input: lockedSourceRegion, left: input.imagePlacement.x, top: input.imagePlacement.y }])
    .png()
    .toBuffer();
}

export async function prepareOutpaintEdit(input: {
  sourceImageBuffer: Buffer;
  sourceCanvasRect: OutpaintRect;
  targetCanvasRect: OutpaintRect;
  marginsCanvas: OutpaintMargins;
}): Promise<PreparedOutpaintEdit> {
  const source = await normalizeSourceImage(input.sourceImageBuffer);
  const geometry = alignGeometryForProvider(createOutpaintDryRunResult({
    sourceNaturalWidth: source.width,
    sourceNaturalHeight: source.height,
    sourceCanvasRect: input.sourceCanvasRect,
    targetCanvasRect: input.targetCanvasRect,
    marginsCanvas: input.marginsCanvas,
  }));

  const imagePng = await sharp({
    create: {
      width: geometry.targetImage.width,
      height: geometry.targetImage.height,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: source.buffer, left: geometry.imagePlacement.x, top: geometry.imagePlacement.y }])
    .png()
    .toBuffer();
  const maskPng = await createProviderMask({
    width: geometry.targetImage.width,
    height: geometry.targetImage.height,
    imagePlacement: geometry.imagePlacement,
  });

  return {
    ...geometry,
    sourcePng: source.buffer,
    imagePng,
    maskPng,
    featherRadius: getFeatherRadius(source.width, source.height),
  };
}

async function resizeGeneratedToTarget(input: { generatedImageBuffer: Buffer; width: number; height: number }) {
  const image = sharp(input.generatedImageBuffer).rotate().ensureAlpha();
  const metadata = await image.metadata();
  if (metadata.width === input.width && metadata.height === input.height) {
    return image.png().toBuffer();
  }

  return image.resize(input.width, input.height, { fit: "fill" }).png().toBuffer();
}

async function createFeatheredSourceOverlay(input: {
  sourcePng: Buffer;
  sourceWidth: number;
  sourceHeight: number;
  featherRadius: number;
}) {
  const raw = await sharp(input.sourcePng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const width = raw.info.width;
  const height = raw.info.height;
  const data = Buffer.from(raw.data);
  const featherRadius = Math.max(0, Math.min(input.featherRadius, Math.floor(Math.min(width, height) / 2)));

  if (featherRadius > 0) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const edgeDistance = Math.min(x, y, width - 1 - x, height - 1 - y);
        if (edgeDistance >= featherRadius) continue;

        const blend = edgeDistance / featherRadius;
        const featherAlpha = OUTPAINT_FEATHER_EDGE_ALPHA + (255 - OUTPAINT_FEATHER_EDGE_ALPHA) * blend;
        const alphaIndex = (y * width + x) * 4 + 3;
        data[alphaIndex] = Math.round((data[alphaIndex] * featherAlpha) / 255);
      }
    }
  }

  return sharp(data, {
    raw: {
      width,
      height,
      channels: 4,
    },
  })
    .png()
    .toBuffer();
}

export async function composeOutpaintResult(input: {
  generatedImageBuffer: Buffer;
  sourcePng: Buffer;
  imagePlacement: OutpaintRect;
  targetWidth: number;
  targetHeight: number;
  featherRadius: number;
}): Promise<ComposedOutpaintResult> {
  const generatedPng = await resizeGeneratedToTarget({
    generatedImageBuffer: input.generatedImageBuffer,
    width: input.targetWidth,
    height: input.targetHeight,
  });
  const sourceOverlay = await createFeatheredSourceOverlay({
    sourcePng: input.sourcePng,
    sourceWidth: input.imagePlacement.width,
    sourceHeight: input.imagePlacement.height,
    featherRadius: input.featherRadius,
  });
  const buffer = await sharp(generatedPng)
    .composite([{ input: sourceOverlay, left: input.imagePlacement.x, top: input.imagePlacement.y }])
    .png()
    .toBuffer();

  return {
    buffer,
    mimeType: "image/png",
    width: input.targetWidth,
    height: input.targetHeight,
    metadata: {
      sourcePixelLocked: true,
      featherRadius: input.featherRadius,
      outpaintStrategy: "single_global_outpaint",
    },
  };
}
