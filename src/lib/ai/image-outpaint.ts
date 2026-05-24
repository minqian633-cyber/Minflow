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
  if (!isFiniteNumber(input.sourceNaturalWidth) || !isFiniteNumber(input.sourceNaturalHeight) || input.sourceNaturalWidth <= 0 || input.sourceNaturalHeight <= 0) {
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
