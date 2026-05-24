export type CropAspectPreset = "original" | "1:1" | "4:3" | "3:4" | "16:9" | "9:16" | "custom";

export type CropHandle =
  | "top"
  | "right"
  | "bottom"
  | "left"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export type CropRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CropSize = {
  width: number;
  height: number;
};

export type CropPixelRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export const CROP_MIN_SIZE = 32;

export const CROP_ASPECT_PRESETS: Array<{ value: CropAspectPreset; label: string }> = [
  { value: "original", label: "原图比例" },
  { value: "1:1", label: "1:1" },
  { value: "4:3", label: "4:3" },
  { value: "3:4", label: "3:4" },
  { value: "16:9", label: "16:9" },
  { value: "9:16", label: "9:16" },
  { value: "custom", label: "自定义" },
];

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

function getSafeFrameSize(frame: CropSize): CropSize {
  return {
    width: Math.max(1, Math.round(frame.width)),
    height: Math.max(1, Math.round(frame.height)),
  };
}

export function getCropPresetRatio(preset: CropAspectPreset, naturalSize: CropSize, frameSize: CropSize) {
  if (preset === "original" || preset === "custom") {
    const naturalRatio = naturalSize.width > 0 && naturalSize.height > 0 ? naturalSize.width / naturalSize.height : 0;
    if (Number.isFinite(naturalRatio) && naturalRatio > 0) return naturalRatio;
    return Math.max(1, frameSize.width) / Math.max(1, frameSize.height);
  }

  const [width, height] = preset.split(":").map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return Math.max(1, frameSize.width) / Math.max(1, frameSize.height);
  }

  return width / height;
}

export function createCenteredCropRect(frameSize: CropSize, naturalSize: CropSize, preset: CropAspectPreset): CropRect {
  const frame = getSafeFrameSize(frameSize);
  const ratio = getCropPresetRatio(preset, naturalSize, frame);
  let width = frame.width;
  let height = width / Math.max(ratio, 0.001);

  if (height > frame.height) {
    height = frame.height;
    width = height * ratio;
  }

  const rect = {
    x: (frame.width - width) / 2,
    y: (frame.height - height) / 2,
    width,
    height,
  };

  return clampCropRect(frame, rect);
}

export function clampCropRect(frameSize: CropSize, rect: CropRect): CropRect {
  const frame = getSafeFrameSize(frameSize);
  const maxWidth = Math.max(CROP_MIN_SIZE, frame.width);
  const maxHeight = Math.max(CROP_MIN_SIZE, frame.height);
  const width = clamp(Math.round(rect.width), CROP_MIN_SIZE, maxWidth);
  const height = clamp(Math.round(rect.height), CROP_MIN_SIZE, maxHeight);

  return {
    x: clamp(Math.round(rect.x), 0, Math.max(0, frame.width - width)),
    y: clamp(Math.round(rect.y), 0, Math.max(0, frame.height - height)),
    width: Math.min(width, frame.width),
    height: Math.min(height, frame.height),
  };
}

export function moveCropRect(frameSize: CropSize, rect: CropRect, delta: { x: number; y: number }): CropRect {
  return clampCropRect(frameSize, {
    ...rect,
    x: rect.x + delta.x,
    y: rect.y + delta.y,
  });
}

export function resizeCropRectFromHandle(
  frameSize: CropSize,
  rect: CropRect,
  handle: CropHandle,
  delta: { x: number; y: number }
): CropRect {
  const frame = getSafeFrameSize(frameSize);
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;

  if (handle.includes("left")) {
    left = clamp(left + delta.x, 0, right - CROP_MIN_SIZE);
  }
  if (handle.includes("right")) {
    right = clamp(right + delta.x, left + CROP_MIN_SIZE, frame.width);
  }
  if (handle.includes("top")) {
    top = clamp(top + delta.y, 0, bottom - CROP_MIN_SIZE);
  }
  if (handle.includes("bottom")) {
    bottom = clamp(bottom + delta.y, top + CROP_MIN_SIZE, frame.height);
  }

  return clampCropRect(frame, {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

export function mapFrameCropRectToNaturalPixels(
  cropRect: CropRect,
  frameSize: CropSize,
  naturalSize: CropSize,
  fit: "cover" | "contain" = "cover"
): CropPixelRect {
  const frame = getSafeFrameSize(frameSize);
  const natural = {
    width: Math.max(1, Math.round(naturalSize.width)),
    height: Math.max(1, Math.round(naturalSize.height)),
  };
  const scale =
    fit === "contain"
      ? Math.min(frame.width / natural.width, frame.height / natural.height)
      : Math.max(frame.width / natural.width, frame.height / natural.height);
  const contentWidth = natural.width * scale;
  const contentHeight = natural.height * scale;
  const contentX = (frame.width - contentWidth) / 2;
  const contentY = (frame.height - contentHeight) / 2;

  const rawLeft = (cropRect.x - contentX) / scale;
  const rawTop = (cropRect.y - contentY) / scale;
  const rawRight = (cropRect.x + cropRect.width - contentX) / scale;
  const rawBottom = (cropRect.y + cropRect.height - contentY) / scale;
  const left = clamp(Math.floor(rawLeft), 0, natural.width - 1);
  const top = clamp(Math.floor(rawTop), 0, natural.height - 1);
  const right = clamp(Math.ceil(rawRight), left + 1, natural.width);
  const bottom = clamp(Math.ceil(rawBottom), top + 1, natural.height);

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

export function getCropAspectLabel(preset: CropAspectPreset) {
  return CROP_ASPECT_PRESETS.find((item) => item.value === preset)?.label ?? "自定义";
}
