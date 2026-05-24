export type ExpandAspectPreset = "original" | "1:1" | "4:3" | "3:4" | "16:9" | "9:16" | "custom";

export type ExpandHandle =
  | "top"
  | "right"
  | "bottom"
  | "left"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export type ExpandRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ExpandSize = {
  width: number;
  height: number;
};

export type ExpandMargins = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export const EXPAND_ASPECT_PRESETS: Array<{ value: ExpandAspectPreset; label: string }> = [
  { value: "original", label: "原图比例" },
  { value: "1:1", label: "1:1" },
  { value: "4:3", label: "4:3" },
  { value: "3:4", label: "3:4" },
  { value: "16:9", label: "16:9" },
  { value: "9:16", label: "9:16" },
  { value: "custom", label: "自定义" },
];

export function createSourceExpandRect(size: ExpandSize): ExpandRect {
  return {
    x: 0,
    y: 0,
    width: Math.max(1, Math.round(size.width)),
    height: Math.max(1, Math.round(size.height)),
  };
}

export function getExpandPresetRatio(preset: ExpandAspectPreset, naturalSize: ExpandSize, sourceRect: ExpandRect) {
  if (preset === "original" || preset === "custom") {
    const naturalRatio = naturalSize.width > 0 && naturalSize.height > 0 ? naturalSize.width / naturalSize.height : 0;
    if (Number.isFinite(naturalRatio) && naturalRatio > 0) return naturalRatio;
    return sourceRect.width / Math.max(1, sourceRect.height);
  }

  const [width, height] = preset.split(":").map(Number);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return sourceRect.width / Math.max(1, sourceRect.height);
  }

  return width / height;
}

export function getExpandMargins(sourceRect: ExpandRect, targetRect: ExpandRect): ExpandMargins {
  return {
    left: Math.max(0, Math.round(sourceRect.x - targetRect.x)),
    top: Math.max(0, Math.round(sourceRect.y - targetRect.y)),
    right: Math.max(0, Math.round(targetRect.x + targetRect.width - (sourceRect.x + sourceRect.width))),
    bottom: Math.max(0, Math.round(targetRect.y + targetRect.height - (sourceRect.y + sourceRect.height))),
  };
}

export function hasExpandMargins(margins: ExpandMargins) {
  return margins.left > 0 || margins.top > 0 || margins.right > 0 || margins.bottom > 0;
}

export function constrainExpandTargetRect(sourceRect: ExpandRect, rect: ExpandRect): ExpandRect {
  const sourceRight = sourceRect.x + sourceRect.width;
  const sourceBottom = sourceRect.y + sourceRect.height;
  const left = Math.min(rect.x, sourceRect.x);
  const top = Math.min(rect.y, sourceRect.y);
  let right = Math.max(rect.x + rect.width, sourceRight);
  let bottom = Math.max(rect.y + rect.height, sourceBottom);

  if (right <= left) right = left + sourceRect.width;
  if (bottom <= top) bottom = top + sourceRect.height;

  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.max(1, Math.round(right - left)),
    height: Math.max(1, Math.round(bottom - top)),
  };
}

export function computePresetExpandRect(sourceRect: ExpandRect, preset: ExpandAspectPreset, naturalSize: ExpandSize): ExpandRect {
  if (preset === "original") return { ...sourceRect };

  const targetRatio = getExpandPresetRatio(preset, naturalSize, sourceRect);
  const sourceRatio = sourceRect.width / Math.max(1, sourceRect.height);
  let width = sourceRect.width;
  let height = sourceRect.height;

  if (sourceRatio < targetRatio) {
    width = sourceRect.height * targetRatio;
  } else {
    height = sourceRect.width / targetRatio;
  }

  return constrainExpandTargetRect(sourceRect, {
    x: sourceRect.x - (width - sourceRect.width) / 2,
    y: sourceRect.y - (height - sourceRect.height) / 2,
    width,
    height,
  });
}

export function resizeExpandRectFromHandle(
  sourceRect: ExpandRect,
  targetRect: ExpandRect,
  handle: ExpandHandle,
  delta: { x: number; y: number }
): ExpandRect {
  let left = targetRect.x;
  let top = targetRect.y;
  let right = targetRect.x + targetRect.width;
  let bottom = targetRect.y + targetRect.height;

  if (handle.includes("left")) left += delta.x;
  if (handle.includes("right")) right += delta.x;
  if (handle.includes("top")) top += delta.y;
  if (handle.includes("bottom")) bottom += delta.y;

  return constrainExpandTargetRect(sourceRect, {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

export function getExpandAspectLabel(preset: ExpandAspectPreset) {
  return EXPAND_ASPECT_PRESETS.find((item) => item.value === preset)?.label ?? "自定义";
}
