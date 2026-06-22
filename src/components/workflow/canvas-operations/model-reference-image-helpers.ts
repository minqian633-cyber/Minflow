import { classifyImageUrl } from "@/lib/image-url-diagnostics";

const MODEL_REFERENCE_IMAGE_MAX_DIMENSION = 2048;
const MODEL_REFERENCE_IMAGE_TARGET_BYTES = 2 * 1024 * 1024;
const MODEL_REFERENCE_DATA_URL_MAX_CHARS = Math.ceil((MODEL_REFERENCE_IMAGE_TARGET_BYTES * 4) / 3) + 256_000;
const MODEL_REFERENCE_IMAGE_QUALITY_STEPS = [0.9, 0.82, 0.74, 0.66];
const REDRAW_PIXEL_LOCK_SOURCE_DATA_URL_MAX_CHARS = 18 * 1024 * 1024;

export type ModelReferenceDataUrlOptions = {
  preserveDimensions?: boolean;
};

type WorkflowImageGenerationDiagnostics = {
  directReferenceCount: number;
  transitiveReferenceCount: number;
  referencedTextNodeCount: number;
  referencedImageNodeCount: number;
  referencedTextPromptCount: number;
  referencedImageCount: number;
  resolvedImageInputCount: number;
  skippedReferenceCount: number;
  hasReferenceInstruction: boolean;
  referenceInstructionKind: string;
  finalPromptSectionCount: number;
  warnings: unknown[];
};

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("image-dataurl-read-failed"));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("image-dataurl-read-failed"));
        return;
      }
      resolve(reader.result);
    };
    reader.readAsDataURL(blob);
  });
}

function canvasToDataUrl(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("image-compress-failed"));
          return;
        }
        void blobToDataUrl(blob).then(resolve, reject);
      },
      type,
      quality
    );
  });
}

async function createCompressedModelReferenceDataUrl(bitmap: ImageBitmap, options: ModelReferenceDataUrlOptions = {}) {
  const maxDimension = Math.max(bitmap.width, bitmap.height);
  const scale = options.preserveDimensions ? 1 : Math.min(1, MODEL_REFERENCE_IMAGE_MAX_DIMENSION / maxDimension);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) return null;

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);

  let fallbackDataUrl: string | null = null;
  for (const quality of MODEL_REFERENCE_IMAGE_QUALITY_STEPS) {
    const dataUrl = await canvasToDataUrl(canvas, "image/jpeg", quality);
    fallbackDataUrl = dataUrl;
    if (dataUrl.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return dataUrl;
  }

  return fallbackDataUrl;
}

async function blobToModelReferenceDataUrl(blob: Blob, options: ModelReferenceDataUrlOptions = {}) {
  if (!blob.type.startsWith("image/") || blob.type === "image/gif") {
    const dataUrl = await blobToDataUrl(blob);
    if (dataUrl.length > MODEL_REFERENCE_DATA_URL_MAX_CHARS) {
      throw new Error("参考图过大，已中止生成，请压缩后重试。");
    }
    return dataUrl;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    const dataUrl = await blobToDataUrl(blob);
    if (dataUrl.length > MODEL_REFERENCE_DATA_URL_MAX_CHARS) {
      throw new Error("参考图过大，已中止生成，请压缩后重试。");
    }
    return dataUrl;
  }

  try {
    const maxDimension = Math.max(bitmap.width, bitmap.height);
    const shouldCompress =
      (!options.preserveDimensions && maxDimension > MODEL_REFERENCE_IMAGE_MAX_DIMENSION) ||
      blob.size > MODEL_REFERENCE_IMAGE_TARGET_BYTES;
    if (!shouldCompress) {
      const dataUrl = await blobToDataUrl(blob);
      if (dataUrl.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return dataUrl;
    }

    const compressedDataUrl = await createCompressedModelReferenceDataUrl(bitmap, options);
    if (compressedDataUrl && compressedDataUrl.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return compressedDataUrl;

    throw new Error("参考图过大，已中止生成，请减少参考图数量或压缩图片后重试。");
  } finally {
    bitmap.close();
  }
}

function isLoopbackHostname(hostname: string) {
  const normalized = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

function isLocalModelReferenceUrl(url: string) {
  if (url.startsWith("/")) return true;
  if (typeof window === "undefined") return false;

  try {
    const parsed = new URL(url, window.location.href);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.origin === window.location.origin) return true;
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
}

function shouldInlineImageUrlForModel(url: string) {
  return url.startsWith("blob:") || url.startsWith("data:") || isLocalModelReferenceUrl(url);
}

export async function resolveModelImageUrl(url: string, options: ModelReferenceDataUrlOptions = {}) {
  if (url.startsWith("data:") && url.length <= MODEL_REFERENCE_DATA_URL_MAX_CHARS) return url;
  if (!shouldInlineImageUrlForModel(url)) return url;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("无法读取参考图片内容。");
  }

  return blobToModelReferenceDataUrl(await response.blob(), options);
}

export async function resolvePixelLockSourceImageUrl(url: string) {
  if (!shouldInlineImageUrlForModel(url)) return url;

  if (url.startsWith("data:image/")) {
    if (url.length <= REDRAW_PIXEL_LOCK_SOURCE_DATA_URL_MAX_CHARS) return url;
    throw new Error("原图数据过大，无法进行像素锁定局部重绘。请先降低图片尺寸后再试。");
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("无法读取局部重绘原图内容。");
  }

  const dataUrl = await blobToDataUrl(await response.blob());
  if (!dataUrl.startsWith("data:image/")) {
    throw new Error("局部重绘原图必须是图片。");
  }

  if (dataUrl.length > REDRAW_PIXEL_LOCK_SOURCE_DATA_URL_MAX_CHARS) {
    throw new Error("原图数据过大，无法进行像素锁定局部重绘。请先降低图片尺寸后再试。");
  }

  return dataUrl;
}

function getImageInputKindForDiagnostics(url: string) {
  return classifyImageUrl(url);
}

export function logWorkflowImageGenerationDiagnostics(input: {
  nodeId: string;
  toolCallTargetNodeId: string;
  promptLength: number;
  diagnostics: WorkflowImageGenerationDiagnostics;
  imageUrls: string[];
  finalImageUrls: string[];
  usedOptionsNodes: boolean;
  optionsNodesCount: number;
  stateNodesCount: number;
  targetNodeExistsInOptionsNodes: boolean;
  targetNodeExistsInStateNodes: boolean;
  referencesResolvedFromOptionsNodes: boolean;
}) {
  if (process.env.NODE_ENV !== "development") return;

  console.info("[workflow-canvas:image-generation]", {
    nodeId: input.nodeId,
    toolCallTargetNodeId: input.toolCallTargetNodeId,
    promptLength: input.promptLength,
    usedOptionsNodes: input.usedOptionsNodes,
    optionsNodesCount: input.optionsNodesCount,
    stateNodesCount: input.stateNodesCount,
    targetNodeExistsInOptionsNodes: input.targetNodeExistsInOptionsNodes,
    targetNodeExistsInStateNodes: input.targetNodeExistsInStateNodes,
    referencesResolvedFromOptionsNodes: input.referencesResolvedFromOptionsNodes,
    directReferenceCount: input.diagnostics.directReferenceCount,
    transitiveReferenceCount: input.diagnostics.transitiveReferenceCount,
    referencedTextNodeCount: input.diagnostics.referencedTextNodeCount,
    referencedImageNodeCount: input.diagnostics.referencedImageNodeCount,
    referencedTextPromptCount: input.diagnostics.referencedTextPromptCount,
    referencedImageCount: input.diagnostics.referencedImageCount,
    resolvedImageInputCount: input.diagnostics.resolvedImageInputCount,
    skippedReferenceCount: input.diagnostics.skippedReferenceCount,
    hasReferenceInstruction: input.diagnostics.hasReferenceInstruction,
    referenceInstructionKind: input.diagnostics.referenceInstructionKind,
    finalPromptSectionCount: input.diagnostics.finalPromptSectionCount,
    warningCount: input.diagnostics.warnings.length,
    imageInputKinds: Array.from(new Set(input.imageUrls.map(getImageInputKindForDiagnostics))),
    hasBlobUrl: input.imageUrls.some((url) => url.startsWith("blob:")),
    hasDataUrl: input.imageUrls.some((url) => url.startsWith("data:")),
    finalImageUrlCount: input.finalImageUrls.length,
    finalImageInputKinds: Array.from(new Set(input.finalImageUrls.map(getImageInputKindForDiagnostics))),
  });
}
