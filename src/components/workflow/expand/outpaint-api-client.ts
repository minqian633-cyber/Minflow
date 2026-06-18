import { canUseDesktopAiImageBridge, requestAiImageForWorkflow } from "../ai-runtime/ai-image-client";
import type { OutpaintApiRequestBody, OutpaintResponsePayload } from "./outpaint-command-executor";

type OutpaintRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type OutpaintMargins = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type LoadedCanvasImage = {
  image: CanvasImageSource;
  width: number;
  height: number;
  close?: () => void;
};

type DesktopOutpaintGeometry = {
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

const OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX = 16;
const MAX_OUTPAINT_TARGET_DIMENSION = 4096;
const MAX_OUTPAINT_TARGET_PIXELS = 4096 * 4096;
const DEFAULT_OUTPAINT_PROMPT =
  "Extend the image naturally beyond its original boundaries. Continue the same scene, lighting, perspective, colors, depth of field, texture, architecture, foliage, ground, and spatial layout. Preserve the original image content exactly. Only generate the newly expanded outer areas. Do not add new readable text, logos, watermarks, extra people, extra products, or unrelated objects unless required by the existing scene.";

function isFinitePositive(value: number) {
  return Number.isFinite(value) && !Number.isNaN(value) && value > 0;
}

function assertRect(rect: OutpaintRect, label: string) {
  if (
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    !isFinitePositive(rect.width) ||
    !isFinitePositive(rect.height)
  ) {
    throw new Error(`${label}尺寸无效。`);
  }
}

function getOutpaintMarginsFromRects(sourceCanvasRect: OutpaintRect, targetCanvasRect: OutpaintRect): OutpaintMargins {
  assertRect(sourceCanvasRect, "原图画布区域");
  assertRect(targetCanvasRect, "扩图目标区域");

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
    throw new Error("扩图目标框必须完整包含原图区域。");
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
  if (mismatch) throw new Error("扩图边距和目标框不一致，请重新进入扩图模式后再试。");
}

function getEditableBounds(targetWidth: number, targetHeight: number, marginsPixels: OutpaintMargins): OutpaintRect {
  const expandedSideCount =
    (marginsPixels.left > 0 ? 1 : 0) +
    (marginsPixels.top > 0 ? 1 : 0) +
    (marginsPixels.right > 0 ? 1 : 0) +
    (marginsPixels.bottom > 0 ? 1 : 0);

  if (expandedSideCount > 1) return { x: 0, y: 0, width: targetWidth, height: targetHeight };
  if (marginsPixels.left > 0) return { x: 0, y: 0, width: marginsPixels.left, height: targetHeight };
  if (marginsPixels.right > 0) return { x: targetWidth - marginsPixels.right, y: 0, width: marginsPixels.right, height: targetHeight };
  if (marginsPixels.top > 0) return { x: 0, y: 0, width: targetWidth, height: marginsPixels.top };
  if (marginsPixels.bottom > 0) return { x: 0, y: targetHeight - marginsPixels.bottom, width: targetWidth, height: marginsPixels.bottom };

  return { x: 0, y: 0, width: 0, height: 0 };
}

function alignDimensionUp(value: number) {
  return Math.ceil(value / OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX) * OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX;
}

function createDesktopOutpaintGeometry(
  request: OutpaintApiRequestBody,
  sourceNaturalWidth: number,
  sourceNaturalHeight: number
): DesktopOutpaintGeometry {
  const sourceCanvasRect = request.sourceCanvasRect;
  const targetCanvasRect = request.targetCanvasRect;
  const expectedMarginsCanvas = getOutpaintMarginsFromRects(sourceCanvasRect, targetCanvasRect);
  assertMarginsMatchRects(request.marginsCanvas, expectedMarginsCanvas);

  const canvasScaleX = sourceNaturalWidth / sourceCanvasRect.width;
  const canvasScaleY = sourceNaturalHeight / sourceCanvasRect.height;
  const baseMarginsPixels = {
    left: Math.round(request.marginsCanvas.left * canvasScaleX),
    top: Math.round(request.marginsCanvas.top * canvasScaleY),
    right: Math.round(request.marginsCanvas.right * canvasScaleX),
    bottom: Math.round(request.marginsCanvas.bottom * canvasScaleY),
  };
  if (baseMarginsPixels.left + baseMarginsPixels.top + baseMarginsPixels.right + baseMarginsPixels.bottom <= 0) {
    throw new Error("请先向外扩展画布范围后再生成。");
  }

  const baseTargetWidth = Math.max(1, Math.round(sourceNaturalWidth + baseMarginsPixels.left + baseMarginsPixels.right));
  const baseTargetHeight = Math.max(1, Math.round(sourceNaturalHeight + baseMarginsPixels.top + baseMarginsPixels.bottom));
  const targetWidth = alignDimensionUp(baseTargetWidth);
  const targetHeight = alignDimensionUp(baseTargetHeight);
  const marginsPixels = {
    ...baseMarginsPixels,
    right: baseMarginsPixels.right + (targetWidth - baseTargetWidth),
    bottom: baseMarginsPixels.bottom + (targetHeight - baseTargetHeight),
  };

  if (
    targetWidth > MAX_OUTPAINT_TARGET_DIMENSION ||
    targetHeight > MAX_OUTPAINT_TARGET_DIMENSION ||
    targetWidth * targetHeight > MAX_OUTPAINT_TARGET_PIXELS
  ) {
    throw new Error("扩图目标尺寸过大，请缩小扩图范围后再试。");
  }

  return {
    targetImage: {
      width: targetWidth,
      height: targetHeight,
    },
    marginsPixels,
    imagePlacement: {
      x: marginsPixels.left,
      y: marginsPixels.top,
      width: Math.round(sourceNaturalWidth),
      height: Math.round(sourceNaturalHeight),
    },
    maskSummary: {
      width: targetWidth,
      height: targetHeight,
      editableRegionCount: 1,
      editableBounds: getEditableBounds(targetWidth, targetHeight, marginsPixels),
    },
  };
}

function canvasToPngDataUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("扩图画布导出失败，请重新选择图片后再试。"));
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error("扩图画布读取失败，请重新选择图片后再试。"));
        reader.onload = () => {
          if (typeof reader.result === "string") {
            resolve(reader.result);
            return;
          }
          reject(new Error("扩图画布读取失败，请重新选择图片后再试。"));
        };
        reader.readAsDataURL(blob);
      }, "image/png");
    } catch {
      reject(new Error("无法读取扩图原图，请先将图片保存为画布资产后再扩图。"));
    }
  });
}

function loadImageElement(url: string): Promise<LoadedCanvasImage> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onerror = () => reject(new Error("无法读取扩图原图，请重新生成或保存为画布资产后再试。"));
    image.onload = () => {
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!isFinitePositive(width) || !isFinitePositive(height)) {
        reject(new Error("原图尺寸无效。"));
        return;
      }
      resolve({ image, width, height });
    };
    image.src = url;
  });
}

async function loadCanvasImage(url: string): Promise<LoadedCanvasImage> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("source-fetch-failed");
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob);
    return {
      image: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  } catch {
    return loadImageElement(url);
  }
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("扩图画布初始化失败，请重试。");
  return { canvas, context };
}

async function createTargetAndMaskDataUrls(source: LoadedCanvasImage, geometry: DesktopOutpaintGeometry) {
  const target = createCanvas(geometry.targetImage.width, geometry.targetImage.height);
  target.context.clearRect(0, 0, target.canvas.width, target.canvas.height);
  target.context.drawImage(
    source.image,
    geometry.imagePlacement.x,
    geometry.imagePlacement.y,
    geometry.imagePlacement.width,
    geometry.imagePlacement.height
  );

  const mask = createCanvas(geometry.targetImage.width, geometry.targetImage.height);
  mask.context.clearRect(0, 0, mask.canvas.width, mask.canvas.height);
  mask.context.fillStyle = "rgba(255,255,255,1)";
  mask.context.fillRect(
    geometry.imagePlacement.x,
    geometry.imagePlacement.y,
    geometry.imagePlacement.width,
    geometry.imagePlacement.height
  );

  const [targetImageDataUrl, maskDataUrl] = await Promise.all([
    canvasToPngDataUrl(target.canvas),
    canvasToPngDataUrl(mask.canvas),
  ]);
  return { targetImageDataUrl, maskDataUrl };
}

function buildOutpaintPrompt(userPrompt: string | undefined) {
  const normalizedPrompt = userPrompt?.trim();
  if (!normalizedPrompt) return DEFAULT_OUTPAINT_PROMPT;

  return [
    "User instruction for the expanded area:",
    normalizedPrompt,
    "",
    "Follow the instruction only for the newly expanded outer areas. Preserve the original image content exactly. Keep the same perspective, lighting, color temperature, depth of field, and spatial continuity. Do not alter the original subject, person, product, text, logo, layout, or existing composition.",
  ].join("\n");
}

function getSafeMetadataImageUrl(url: string) {
  if (url.startsWith("data:") || url.startsWith("blob:") || /^[a-zA-Z]:[\\/]/.test(url)) return undefined;
  return url;
}

function getImageMetadata(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

async function requestWebOutpaint(request: OutpaintApiRequestBody): Promise<OutpaintResponsePayload> {
  const response = await fetch("/api/ai/outpaint", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  const payload = (await response.json()) as OutpaintResponsePayload;
  if (!response.ok) {
    throw new Error(typeof payload.error === "string" ? payload.error : "扩图生成失败，请稍后重试。");
  }

  return payload;
}

async function requestDesktopOutpaint(request: OutpaintApiRequestBody): Promise<OutpaintResponsePayload> {
  const source = await loadCanvasImage(request.sourceImageUrl);
  try {
    const geometry = createDesktopOutpaintGeometry(request, source.width, source.height);
    const { targetImageDataUrl, maskDataUrl } = await createTargetAndMaskDataUrls(source, geometry);
    const response = await requestAiImageForWorkflow({
      prompt: buildOutpaintPrompt(request.prompt),
      ratio: "1:1",
      resolution: request.resolution,
      quality: "high",
      count: request.count,
      imageUrls: [targetImageDataUrl],
      maskDataUrl,
      redrawProcessMode: "auto",
      lockUnmaskedPixels: true,
      pixelLockSourceImageUrl: targetImageDataUrl,
      editSize: `${geometry.targetImage.width}x${geometry.targetImage.height}`,
      model: request.model,
      providerId: request.providerId,
      modelConfigId: request.modelConfigId,
    });
    if (!response.ok) {
      throw new Error(typeof response.payload.error === "string" ? response.payload.error : "扩图生成失败，请稍后重试。");
    }

    const createdAt = new Date().toISOString();
    const sourceImageUrl = getSafeMetadataImageUrl(request.sourceImageUrl);
    const images =
      response.payload.images?.flatMap((image, index) => {
        const imageUrl = typeof image.url === "string" ? image.url.trim() : "";
        if (!imageUrl) return [];

        return [
          {
            imageUrl,
            width: geometry.targetImage.width,
            height: geometry.targetImage.height,
            sourceRectInOutput: geometry.imagePlacement,
            metadata: {
              ...getImageMetadata(image.metadata),
              operation: "outpaint",
              sourceNodeId: request.sourceNodeId,
              sourceImageUrl,
              aspectRatioPreset: request.aspectRatioPreset,
              marginsCanvas: request.marginsCanvas,
              marginsPixels: geometry.marginsPixels,
              model: request.model,
              resolution: request.resolution,
              count: request.count,
              prompt: request.prompt,
              createdAt,
              sourcePixelLocked: true,
              outpaintStrategy: "single_global_outpaint",
              targetImage: geometry.targetImage,
              maskSummary: geometry.maskSummary,
              batchIndex: index + 1,
              batchCount: response.payload.images?.length ?? 1,
            },
          },
        ];
      }) ?? [];

    return {
      ok: true,
      dryRun: false,
      images,
      metadata: {
        operation: "outpaint",
        sourceNodeId: request.sourceNodeId,
        sourceImageUrl,
        aspectRatioPreset: request.aspectRatioPreset,
        marginsCanvas: request.marginsCanvas,
        marginsPixels: geometry.marginsPixels,
        model: request.model,
        resolution: request.resolution,
        count: request.count,
        prompt: request.prompt,
        createdAt,
      },
    };
  } finally {
    source.close?.();
  }
}

export async function requestOutpaintForWorkflow(request: OutpaintApiRequestBody): Promise<OutpaintResponsePayload> {
  if (canUseDesktopAiImageBridge()) return requestDesktopOutpaint(request);

  return requestWebOutpaint(request);
}
