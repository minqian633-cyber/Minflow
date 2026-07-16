export const IMAGE_FRAME_MIN_RATIO = 9 / 16;
export const IMAGE_FRAME_MAX_RATIO = 2.15;
export const LONG_IMAGE_THRESHOLD_RATIO = 0.4;
export const LONG_IMAGE_MAX_DISPLAY_HEIGHT = 12_000;

const NORMAL_IMAGE_FRAME_HEIGHT = 320;
const NORMAL_IMAGE_FRAME_WIDTH = 360;
const IMAGE_FRAME_MIN_WIDTH = 140;
const IMAGE_FRAME_MAX_WIDTH = 720;
const IMAGE_FRAME_MAX_HEIGHT = 760;
const LONG_IMAGE_DEFAULT_WIDTH = 260;
const LONG_IMAGE_MIN_WIDTH = 96;
const LONG_IMAGE_MIN_FRAME_RATIO = LONG_IMAGE_MIN_WIDTH / LONG_IMAGE_MAX_DISPLAY_HEIGHT;

function readPositiveRatio(width?: number, height?: number) {
  if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return undefined;
  }
  return width / height;
}

export function getImageAspectRatioValue(aspectRatio?: string) {
  const match = aspectRatio?.match(/^\s*(\d+)\s*:\s*(\d+)\s*$/);
  if (!match) return 1;

  const width = Number(match[1]);
  const height = Number(match[2]);
  return readPositiveRatio(width, height) ?? 1;
}

export function getImageFrameRatio(width?: number, height?: number, fallbackRatio = 16 / 9) {
  const rawRatio = readPositiveRatio(width, height) ?? fallbackRatio;
  return Math.min(Math.max(rawRatio, LONG_IMAGE_MIN_FRAME_RATIO), IMAGE_FRAME_MAX_RATIO);
}

export function shouldContainTallImage(width?: number, height?: number, fallbackRatio = 16 / 9) {
  const rawRatio = readPositiveRatio(width, height) ?? fallbackRatio;
  return rawRatio < IMAGE_FRAME_MIN_RATIO;
}

export function isLongImageAspect(width?: number, height?: number, fallbackRatio = 16 / 9) {
  const rawRatio = readPositiveRatio(width, height) ?? fallbackRatio;
  return rawRatio < LONG_IMAGE_THRESHOLD_RATIO;
}

export function getImageFrameSize(width?: number, height?: number, aspectRatio?: string) {
  const ratio = getImageFrameRatio(width, height, getImageAspectRatioValue(aspectRatio));

  if (isLongImageAspect(width, height, getImageAspectRatioValue(aspectRatio))) {
    const widthForHeightLimit = Math.round(LONG_IMAGE_MAX_DISPLAY_HEIGHT * ratio);
    const frameWidth = Math.min(LONG_IMAGE_DEFAULT_WIDTH, Math.max(LONG_IMAGE_MIN_WIDTH, widthForHeightLimit));
    return {
      width: frameWidth,
      height: Math.min(LONG_IMAGE_MAX_DISPLAY_HEIGHT, Math.round(frameWidth / ratio)),
    };
  }

  if (ratio < 1) {
    return {
      width: Math.round(NORMAL_IMAGE_FRAME_HEIGHT * ratio),
      height: NORMAL_IMAGE_FRAME_HEIGHT,
    };
  }

  return {
    width: NORMAL_IMAGE_FRAME_WIDTH,
    height: Math.round(NORMAL_IMAGE_FRAME_WIDTH / ratio),
  };
}

export function constrainImageFrameWidth(width: number, ratio: number) {
  const safeRatio = Math.min(Math.max(ratio, LONG_IMAGE_MIN_FRAME_RATIO), IMAGE_FRAME_MAX_RATIO);
  if (safeRatio < LONG_IMAGE_THRESHOLD_RATIO) {
    const maxWidth = Math.min(
      IMAGE_FRAME_MAX_WIDTH,
      Math.max(LONG_IMAGE_MIN_WIDTH, Math.round(LONG_IMAGE_MAX_DISPLAY_HEIGHT * safeRatio))
    );
    const nextWidth = Math.min(Math.max(Math.round(width), LONG_IMAGE_MIN_WIDTH), maxWidth);
    return {
      width: nextWidth,
      height: Math.min(LONG_IMAGE_MAX_DISPLAY_HEIGHT, Math.round(nextWidth / safeRatio)),
    };
  }

  const maxWidth = Math.min(IMAGE_FRAME_MAX_WIDTH, Math.round(IMAGE_FRAME_MAX_HEIGHT * safeRatio));
  const nextWidth = Math.min(Math.max(Math.round(width), IMAGE_FRAME_MIN_WIDTH), Math.max(IMAGE_FRAME_MIN_WIDTH, maxWidth));
  return {
    width: nextWidth,
    height: Math.round(nextWidth / safeRatio),
  };
}
