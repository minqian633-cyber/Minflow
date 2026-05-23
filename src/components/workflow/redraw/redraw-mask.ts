export type RedrawTool = "brush" | "rect" | "eraser";

export type ImageFitMode = "cover" | "contain";

export type Size2D = {
  width: number;
  height: number;
};

export type Point2D = {
  x: number;
  y: number;
};

export type ImageContentRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
};

export const REDRAW_MASK_HISTORY_LIMIT = 30;
export const REDRAW_MIN_BRUSH_SIZE = 8;
export const REDRAW_MAX_BRUSH_SIZE = 120;
export const REDRAW_DEFAULT_BRUSH_SIZE = 34;

export function clampRedrawBrushSize(value: number) {
  if (!Number.isFinite(value)) return REDRAW_DEFAULT_BRUSH_SIZE;
  return Math.min(REDRAW_MAX_BRUSH_SIZE, Math.max(REDRAW_MIN_BRUSH_SIZE, Math.round(value)));
}

export function getImageContentRect(frame: Size2D, natural: Size2D, fit: ImageFitMode = "cover"): ImageContentRect {
  const safeFrameWidth = Math.max(1, frame.width);
  const safeFrameHeight = Math.max(1, frame.height);
  const safeNaturalWidth = Math.max(1, natural.width);
  const safeNaturalHeight = Math.max(1, natural.height);
  const scale =
    fit === "contain"
      ? Math.min(safeFrameWidth / safeNaturalWidth, safeFrameHeight / safeNaturalHeight)
      : Math.max(safeFrameWidth / safeNaturalWidth, safeFrameHeight / safeNaturalHeight);
  const width = safeNaturalWidth * scale;
  const height = safeNaturalHeight * scale;

  return {
    x: (safeFrameWidth - width) / 2,
    y: (safeFrameHeight - height) / 2,
    width,
    height,
    scale,
  };
}

export function mapFramePointToNaturalPoint(point: Point2D, frame: Size2D, natural: Size2D, fit: ImageFitMode = "cover"): Point2D | null {
  const rect = getImageContentRect(frame, natural, fit);
  const naturalX = (point.x - rect.x) / rect.scale;
  const naturalY = (point.y - rect.y) / rect.scale;

  if (naturalX < 0 || naturalY < 0 || naturalX > natural.width || naturalY > natural.height) {
    return null;
  }

  return {
    x: Math.min(Math.max(naturalX, 0), natural.width),
    y: Math.min(Math.max(naturalY, 0), natural.height),
  };
}

export function getNaturalBrushSize(displayBrushSize: number, frame: Size2D, natural: Size2D, fit: ImageFitMode = "cover") {
  const rect = getImageContentRect(frame, natural, fit);
  return clampRedrawBrushSize(displayBrushSize) / Math.max(rect.scale, 0.001);
}

export function hasEditableMaskPixels(canvas: HTMLCanvasElement) {
  const width = canvas.width;
  const height = canvas.height;
  if (width <= 0 || height <= 0) return false;

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return false;

  const data = context.getImageData(0, 0, width, height).data;
  for (let index = 3; index < data.length; index += 4) {
    if (data[index] > 8) return true;
  }

  return false;
}

export function createOpenAiEditMaskDataUrl(editableMaskCanvas: HTMLCanvasElement) {
  const width = editableMaskCanvas.width;
  const height = editableMaskCanvas.height;
  const sourceContext = editableMaskCanvas.getContext("2d", { willReadFrequently: true });
  if (!sourceContext || width <= 0 || height <= 0) return "";

  const sourceData = sourceContext.getImageData(0, 0, width, height).data;
  const outputCanvas = document.createElement("canvas");
  outputCanvas.width = width;
  outputCanvas.height = height;
  const outputContext = outputCanvas.getContext("2d");
  if (!outputContext) return "";

  const outputImageData = outputContext.createImageData(width, height);
  const outputData = outputImageData.data;
  for (let index = 0; index < sourceData.length; index += 4) {
    outputData[index] = 0;
    outputData[index + 1] = 0;
    outputData[index + 2] = 0;
    outputData[index + 3] = sourceData[index + 3] > 8 ? 0 : 255;
  }

  outputContext.putImageData(outputImageData, 0, 0);
  return outputCanvas.toDataURL("image/png");
}
