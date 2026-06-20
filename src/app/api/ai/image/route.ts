import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  generateImage,
  generateImageWithChat,
  generateImageWithEdit,
  getDefaultComflyImageTimeoutMs,
  type ComflyRuntimeConfig,
  type GeneratedImage,
} from "@/lib/comfly";
import { resolveApiSettingsRuntimeConfig } from "@/lib/api-settings-resolver";
import {
  classifyImageUrl,
  isPotentiallyConsumableImageUrl,
  summarizeImageUrl,
  toAbsoluteImageUrl,
} from "@/lib/image-url-diagnostics";
import {
  composeInpaintResult,
  createProviderInpaintMask,
  ImageCompositeError,
  type RedrawCompositeProfile,
} from "@/lib/ai/image-composite";

export const runtime = "nodejs";

type ImageAspectRatio = "1:1" | "3:4" | "4:3" | "2:3" | "3:2" | "4:5" | "5:4" | "16:9" | "9:16" | "21:9" | "9:21";
type ImageResolution = "1K" | "2K" | "4K";
type ImageQuality = "low" | "medium" | "high";

const validAspectRatios = new Set<ImageAspectRatio>(["1:1", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "16:9", "9:16", "21:9", "9:21"]);
const MAX_IMAGE_ROUTE_REFERENCE_URL_CHARS = 4 * 1024 * 1024;
const MAX_IMAGE_ROUTE_REFERENCE_URLS_TOTAL_CHARS = 14 * 1024 * 1024;
const MAX_IMAGE_ROUTE_MASK_DATA_URL_CHARS = 8 * 1024 * 1024;
const MAX_IMAGE_ROUTE_PIXEL_LOCK_SOURCE_URL_CHARS = 18 * 1024 * 1024;

class ImageGenerationInputError extends Error {
  status: number;

  constructor(message: string, status = 413) {
    super(message);
    this.name = "ImageGenerationInputError";
    this.status = status;
  }
}

const defaultSizeByResolutionAndRatio: Record<ImageResolution, Record<ImageAspectRatio, string>> = {
  "1K": {
    "1:1": "1024x1024",
    "3:4": "768x1024",
    "4:3": "1024x768",
    "2:3": "768x1152",
    "3:2": "1152x768",
    "4:5": "1024x1280",
    "5:4": "1280x1024",
    "16:9": "1536x864",
    "9:16": "864x1536",
    "21:9": "1536x658",
    "9:21": "658x1536",
  },
  "2K": {
    "1:1": "2048x2048",
    "3:4": "2048x2048",
    "4:3": "2048x2048",
    "2:3": "2048x2048",
    "3:2": "2048x2048",
    "4:5": "2048x2048",
    "5:4": "2048x2048",
    "16:9": "2048x2048",
    "9:16": "2048x2048",
    "21:9": "2048x2048",
    "9:21": "2048x2048",
  },
  "4K": {
    "1:1": "2880x2880",
    "3:4": "2048x3072",
    "4:3": "3072x2048",
    "2:3": "2048x3072",
    "3:2": "3072x2048",
    "4:5": "2048x3072",
    "5:4": "3072x2048",
    "16:9": "3840x2160",
    "9:16": "2160x3840",
    "21:9": "3840x2160",
    "9:21": "2160x3840",
  },
};

const referenceSizeByResolutionAndRatio: Record<ImageResolution, Record<ImageAspectRatio, string>> = {
  "1K": {
    "1:1": "1024x1024",
    "3:4": "1008x1344",
    "4:3": "1344x1008",
    "2:3": "1024x1536",
    "3:2": "1536x1024",
    "4:5": "1024x1280",
    "5:4": "1280x1024",
    "16:9": "1280x720",
    "9:16": "720x1280",
    "21:9": "1536x658",
    "9:21": "658x1536",
  },
  "2K": {
    "1:1": "2048x2048",
    "3:4": "1536x2048",
    "4:3": "2048x1536",
    "2:3": "1360x2048",
    "3:2": "2048x1360",
    "4:5": "1632x2040",
    "5:4": "2040x1632",
    "16:9": "2048x1152",
    "9:16": "1152x2048",
    "21:9": "2048x878",
    "9:21": "878x2048",
  },
  "4K": {
    "1:1": "4096x4096",
    "3:4": "3072x4096",
    "4:3": "4096x3072",
    "2:3": "3072x4608",
    "3:2": "4608x3072",
    "4:5": "3264x4080",
    "5:4": "4080x3264",
    "16:9": "5504x3072",
    "9:16": "3072x5504",
    "21:9": "5504x2360",
    "9:21": "2360x5504",
  },
};

function isGptImageModel(model: string | undefined) {
  return (model || "").trim().toLowerCase().startsWith("gpt-image");
}

function isReferenceSizeImageModel(model: string | undefined, protocol: ComflyRuntimeConfig["protocol"] | undefined) {
  if (isGptImageModel(model)) return false;
  if (protocol === "gemini") return true;

  const normalized = model?.trim().toLowerCase() ?? "";
  return normalized.includes("banana") || (normalized.includes("gemini") && normalized.includes("image"));
}

function normalizeAspectRatio(value: unknown): ImageAspectRatio {
  const ratio = typeof value === "string" ? value.trim() : "";
  return validAspectRatios.has(ratio as ImageAspectRatio) ? (ratio as ImageAspectRatio) : "1:1";
}

function normalizeResolution(value: unknown): ImageResolution {
  const resolution = typeof value === "string" ? value.trim().toUpperCase() : "";
  return resolution === "2K" || resolution === "4K" ? resolution : "1K";
}

function normalizeQuality(value: unknown): ImageQuality {
  const quality = typeof value === "string" ? value.trim().toLowerCase() : "";
  return quality === "low" || quality === "medium" || quality === "high" ? quality : "high";
}

function isQualityCompatibilityError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.trim().toLowerCase();
  return (
    normalized.includes("quality") &&
    (normalized.includes("high") ||
      normalized.includes("support") ||
      normalized.includes("unsupported") ||
      normalized.includes("invalid"))
  );
}

function shouldRetryWithHighQuality(input: ImageGenerationRouteInput, error: unknown) {
  return input.quality !== "high" && isGptImageModel(input.model) && isQualityCompatibilityError(error);
}

function getOutputSize(
  ratio: ImageAspectRatio,
  resolution: ImageResolution,
  model: string | undefined,
  protocol: ComflyRuntimeConfig["protocol"] | undefined
) {
  const sizeTable = isReferenceSizeImageModel(model, protocol)
    ? referenceSizeByResolutionAndRatio
    : defaultSizeByResolutionAndRatio;
  return sizeTable[resolution][ratio];
}

function clampCount(value: unknown) {
  const count = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(count)) return 1;

  return Math.min(Math.max(Math.floor(count), 1), 8);
}

function getRequestOrigin(request: NextRequest) {
  const proto = request.headers.get("x-forwarded-proto") || "http";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");

  return host ? `${proto}://${host}` : undefined;
}

function normalizeImageUrls(value: unknown, origin: string | undefined) {
  if (!Array.isArray(value)) return [];

  const imageUrlCandidates = value.map((url) => {
    if (typeof url !== "string") return url;

    const trimmedUrl = url.trim();
    if (!trimmedUrl.startsWith("/")) return trimmedUrl;

    if (!origin) {
      if (process.env.NODE_ENV === "development") {
        console.warn("[image-debug] relative image_url without request origin", {
          imageUrlSummary: summarizeImageUrl(trimmedUrl),
        });
      }
      return trimmedUrl;
    }

    return toAbsoluteImageUrl(trimmedUrl, origin);
  });
  const invalidImageUrls = imageUrlCandidates.filter((url) => !isPotentiallyConsumableImageUrl(url));

  if (invalidImageUrls.length > 0 && process.env.NODE_ENV === "development") {
    console.warn("[image-debug] invalid image_urls before comfly", {
      invalidCount: invalidImageUrls.length,
      invalidSummary: invalidImageUrls.map(summarizeImageUrl),
    });
  }

  return imageUrlCandidates.filter((url): url is string => isPotentiallyConsumableImageUrl(url));
}

function assertImageUrlPayloadFitsRouteBudget(imageUrls: string[]) {
  const oversizedIndex = imageUrls.findIndex((url) => url.startsWith("data:") && url.length > MAX_IMAGE_ROUTE_REFERENCE_URL_CHARS);
  if (oversizedIndex >= 0) {
    throw new ImageGenerationInputError(`第 ${oversizedIndex + 1} 张参考图数据过大，已中止生成。请压缩图片后重试。`);
  }

  const totalChars = imageUrls.reduce((sum, url) => sum + url.length, 0);
  if (totalChars > MAX_IMAGE_ROUTE_REFERENCE_URLS_TOTAL_CHARS) {
    throw new ImageGenerationInputError("参考图数据总量过大，已中止生成。请减少参考图数量或压缩图片后重试。");
  }
}

function normalizeMaskDataUrl(value: unknown) {
  if (typeof value !== "string") return undefined;
  const maskDataUrl = value.trim();
  if (!maskDataUrl) return undefined;

  if (!/^data:image\/png;base64,/i.test(maskDataUrl)) {
    throw new ImageGenerationInputError("局部重绘遮罩必须是 PNG data URL。", 400);
  }

  if (maskDataUrl.length > MAX_IMAGE_ROUTE_MASK_DATA_URL_CHARS) {
    throw new ImageGenerationInputError("局部重绘遮罩数据过大，已中止生成。请缩小图片尺寸或减少遮罩后重试。", 413);
  }

  return maskDataUrl;
}

function buildImageEditPrompt(userPrompt: string) {
  const request = userPrompt.trim() || "自然修复/补全选中区域";
  return [
    "Edit only the selected masked area according to the user request.",
    "Keep all unmasked areas, composition, lighting, perspective, style, and text unchanged as much as possible.",
    `User request: ${request}`,
  ].join(" ");
}

function normalizePixelLockSourceImageUrl(value: unknown, origin: string | undefined) {
  if (typeof value !== "string") return undefined;
  const trimmedUrl = value.trim();
  if (!trimmedUrl) return undefined;

  const normalizedUrl = trimmedUrl.startsWith("/") && origin ? toAbsoluteImageUrl(trimmedUrl, origin) : trimmedUrl;
  if (!isPotentiallyConsumableImageUrl(normalizedUrl)) {
    throw new ImageGenerationInputError("局部重绘原图地址不可用，请重新选择图片后再试。", 400);
  }

  if (normalizedUrl.startsWith("data:") && normalizedUrl.length > MAX_IMAGE_ROUTE_PIXEL_LOCK_SOURCE_URL_CHARS) {
    throw new ImageGenerationInputError("局部重绘原图数据过大，请先降低图片尺寸后再试。", 413);
  }

  return normalizedUrl;
}

function parseImageDataUrlToBuffer(dataUrl: string, label: string) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) {
    throw new ImageGenerationInputError(`${label} 不是有效的图片 data URL。`, 400);
  }

  const header = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);
  const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64$/i.exec(header);
  if (!mimeMatch) {
    throw new ImageGenerationInputError(`${label} 不是有效的 base64 图片 data URL。`, 400);
  }

  return {
    buffer: Buffer.from(payload.replace(/\s/g, ""), "base64"),
    mimeType: mimeMatch[1],
  };
}

async function readImageBufferFromUrl(url: string, label: string) {
  if (url.startsWith("data:image/")) {
    return parseImageDataUrlToBuffer(url, label).buffer;
  }

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`${label} fetch failed: ${response.status}`);
    }

    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    console.warn("[api/ai/image] failed to read image for pixel-locked redraw", {
      label,
      urlSummary: summarizeImageUrl(url),
      errorName: error instanceof Error ? error.name : undefined,
    });
    throw new ImageGenerationInputError(
      label === "edited image" ? "局部重绘生成结果无法读取，请重试。" : "局部重绘合成失败，请重试。",
      500
    );
  }
}

function imageBufferToDataUrl(buffer: Buffer, mimeType: string) {
  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

function inferImageExtension(buffer: Buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "png";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return "webp";
  }

  return "img";
}

async function maybeSaveRawEditDebugImage(buffer: Buffer, index: number) {
  if (process.env.MINFLOW_REDRAW_SAVE_RAW_EDIT_DEBUG !== "1") return;

  const debugDir = join(process.cwd(), ".codex-runlogs", "redraw-raw-edit-debug");
  await mkdir(debugDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filePath = join(debugDir, `raw-edit-${timestamp}-${index + 1}.${inferImageExtension(buffer)}`);
  await writeFile(filePath, buffer);
  console.info("[api/ai/image] saved raw redraw edit debug image", {
    filePath,
    bytes: buffer.byteLength,
  });
}

type RedrawCompositeProfileSelection = {
  profile: RedrawCompositeProfile;
  reason: string;
};
type RedrawProcessMode = "auto" | "manual";

function selectRedrawCompositeProfile(userPrompt: string): RedrawCompositeProfileSelection {
  const prompt = userPrompt.trim().toLowerCase();
  if (!prompt) {
    return { profile: "precision", reason: "empty_prompt" };
  }

  const strongStructurePatterns = [
    "换脸",
    "換臉",
    "欧美人脸",
    "歐美人臉",
    "改脸",
    "改臉",
    "换头",
    "換頭",
    "换发型",
    "換髮型",
    "换髮型",
    "发型",
    "髮型",
  ];
  const matchedStrongPattern = strongStructurePatterns.find((pattern) => prompt.includes(pattern));
  if (matchedStrongPattern) {
    return { profile: "structure", reason: `matched:${matchedStrongPattern}` };
  }

  const mentionsHair = prompt.includes("头发") || prompt.includes("頭髮") || prompt.includes("头髮") || prompt.includes("頭发");
  const hasHairChangeVerb = /换|換|改|变|變|重绘|重繪|修复|修復|增加|减少|減少|移除|去掉|替换|替換/.test(prompt);
  if (mentionsHair && hasHairChangeVerb) {
    return { profile: "structure", reason: "matched:hair_change" };
  }

  return { profile: "precision", reason: "default_precision" };
}

async function createProviderMaskDataUrl(maskDataUrl: string, redrawCompositeProfile: RedrawCompositeProfile) {
  const providerMask = await createProviderInpaintMask({
    maskImageBuffer: parseImageDataUrlToBuffer(maskDataUrl, "mask image").buffer,
    maskSemantics: "transparent_is_editable",
    redrawCompositeProfile,
  });

  return imageBufferToDataUrl(providerMask.buffer, providerMask.mimeType);
}

function logImageRouteDiagnostics(input: {
  promptLength: number;
  imageUrls: string[];
  ratio: ImageAspectRatio;
  resolution: ImageResolution;
  quality: ImageQuality;
  size: string;
  model?: string;
  hasMask?: boolean;
}) {
  if (process.env.NODE_ENV !== "development") {
    console.info("[api/ai/image]", {
      promptLength: input.promptLength,
      model: input.model,
      ratio: input.ratio,
      resolution: input.resolution,
      quality: input.quality,
      size: input.size,
      apiRouteReceivedImageCount: input.imageUrls.length,
      upstreamPayloadImageCount: input.imageUrls.length,
      referenceUrlTotalChars: input.imageUrls.reduce((sum, url) => sum + url.length, 0),
      referenceUrlMaxChars: Math.max(0, ...input.imageUrls.map((url) => url.length)),
      configuredTimeoutMs: getDefaultComflyImageTimeoutMs(),
      imageInputKinds: Array.from(new Set(input.imageUrls.map(classifyImageUrl))),
      hasDataUrl: input.imageUrls.some((url) => url.startsWith("data:")),
      hasBlobUrl: input.imageUrls.some((url) => url.startsWith("blob:")),
      hasMask: Boolean(input.hasMask),
    });
  }

  console.info("[api/ai/image]", {
    promptLength: input.promptLength,
    model: input.model,
    ratio: input.ratio,
    resolution: input.resolution,
    quality: input.quality,
    size: input.size,
    apiRouteReceivedImageCount: input.imageUrls.length,
    upstreamPayloadImageCount: input.imageUrls.length,
    referenceUrlTotalChars: input.imageUrls.reduce((sum, url) => sum + url.length, 0),
    referenceUrlMaxChars: Math.max(0, ...input.imageUrls.map((url) => url.length)),
    configuredTimeoutMs: getDefaultComflyImageTimeoutMs(),
    imageInputKinds: Array.from(new Set(input.imageUrls.map(classifyImageUrl))),
    hasDataUrl: input.imageUrls.some((url) => url.startsWith("data:")),
    hasBlobUrl: input.imageUrls.some((url) => url.startsWith("blob:")),
    hasMask: Boolean(input.hasMask),
  });
}

function shouldUseImageEditEndpoint(model: string | undefined) {
  return isGptImageModel(model || "gpt-image-2");
}

type ImageGenerationRouteInput = {
  prompt: string;
  size: string;
  aspectRatio: ImageAspectRatio;
  imageSize: ImageResolution;
  quality: ImageQuality;
  count: number;
  imageUrls: string[];
  model?: string;
  providerId?: string;
  modelConfigId?: string;
  runtimeConfig?: ComflyRuntimeConfig;
  maskDataUrl?: string;
  compositeMaskDataUrl?: string;
  lockUnmaskedPixels?: boolean;
  pixelLockSourceImageUrl?: string;
  redrawProcessMode?: RedrawProcessMode;
  redrawCompositeProfile?: RedrawCompositeProfile;
  redrawCompositeProfileReason?: string;
};

type ImageGenerationRouteResult = {
  images: GeneratedImage[];
  raw: unknown;
};

async function runImageGenerationRequest(input: ImageGenerationRouteInput): Promise<ImageGenerationRouteResult> {
  if (input.maskDataUrl) {
    if (input.imageUrls.length === 0) {
      throw new ImageGenerationInputError("局部重绘需要提供原图。", 400);
    }

    if (!shouldUseImageEditEndpoint(input.model)) {
      throw new ImageGenerationInputError("当前模型暂不支持局部重绘，请切换支持重绘的模型。", 400);
    }

    return generateImageWithEdit(input);
  }

  if (input.imageUrls.length > 0 && shouldUseImageEditEndpoint(input.model)) {
    return generateImageWithEdit(input);
  }

  if (input.imageUrls.length > 0) {
    return generateImageWithChat(input);
  }

  return generateImage(input);
}

async function runImageGenerationRequestWithFallback(input: ImageGenerationRouteInput): Promise<ImageGenerationRouteResult> {
  try {
    return await runImageGenerationRequest(input);
  } catch (error) {
    if (!shouldRetryWithHighQuality(input, error)) {
      throw error;
    }

    console.info("[api/ai/image] retrying GPT image request with high quality after provider compatibility error", {
      model: input.model,
      originalQuality: input.quality,
    });
    return await runImageGenerationRequest({ ...input, quality: "high" });
  }
}

function mergeGeneratedImages(results: ImageGenerationRouteResult[]) {
  const seen = new Set<string>();
  const images: GeneratedImage[] = [];

  for (const result of results) {
    for (const image of result.images) {
      const url = typeof image.url === "string" ? image.url.trim() : "";
      if (!url || seen.has(url)) continue;
      seen.add(url);
      images.push({ ...image, url });
    }
  }

  return images;
}

async function runSequentialImageGenerationRequests(input: ImageGenerationRouteInput) {
  const results: ImageGenerationRouteResult[] = [];
  let lastError: unknown;

  for (let index = 0; index < input.count; index += 1) {
    try {
      results.push(
        await runImageGenerationRequestWithFallback({
          ...input,
          count: 1,
        })
      );
    } catch (error) {
      lastError = error;
      if (mergeGeneratedImages(results).length === 0) throw error;
      console.warn("[api/ai/image] stopped sequential image generation after partial success", {
        requestedCount: input.count,
        completedRequests: results.length,
        error: error instanceof Error ? error.message : String(error),
      });
      break;
    }
  }

  const images = mergeGeneratedImages(results);
  if (images.length === 0 && lastError) throw lastError;

  if (images.length < input.count) {
    console.warn("[api/ai/image] generated fewer images than requested", {
      requestedCount: input.count,
      returnedCount: images.length,
      model: input.model,
    });
  }

  return {
    images,
    raw:
      results.length === 1
        ? results[0]?.raw ?? {}
        : {
            sequential: results.map((result) => result.raw),
          },
  };
}

async function fillMissingGeneratedImages(input: ImageGenerationRouteInput, initial: ImageGenerationRouteResult) {
  const results: ImageGenerationRouteResult[] = [initial];
  let images = mergeGeneratedImages(results);

  for (let attempt = 1; images.length < input.count && attempt < input.count; attempt += 1) {
    const missingCount = input.count - images.length;
    const retry = await runImageGenerationRequestWithFallback({
      ...input,
      count: missingCount,
    });
    results.push(retry);

    const nextImages = mergeGeneratedImages(results);
    if (nextImages.length <= images.length) break;
    images = nextImages;
  }

  if (images.length < input.count) {
    console.warn("[api/ai/image] generated fewer images than requested", {
      requestedCount: input.count,
      returnedCount: images.length,
      model: input.model,
    });
  }

  return {
    images,
    raw:
      results.length === 1
        ? initial.raw
        : {
            primary: initial.raw,
            retries: results.slice(1).map((result) => result.raw),
          },
  };
}

function getPixelLockedCompositeErrorMessage(error: ImageCompositeError) {
  if (error.code === "mask_size_mismatch") {
    return {
      message: "重绘区域生成失败：遮罩尺寸与原图不一致。",
      status: 400,
    };
  }

  if (error.code === "image_decode_failed") {
    return {
      message: "局部重绘生成结果无法读取，请重试。",
      status: 500,
    };
  }

  if (error.code === "edited_size_mismatch") {
    return {
      message: "局部重绘结果尺寸异常，请重试或切换模型。",
      status: 500,
    };
  }

  return {
    message: "局部重绘合成失败，请重试。",
    status: 500,
  };
}

async function applyPixelLockedComposite(input: ImageGenerationRouteInput, result: ImageGenerationRouteResult) {
  if (!input.maskDataUrl || !input.lockUnmaskedPixels) return result;

  const originalImageUrl = input.pixelLockSourceImageUrl || input.imageUrls[0];
  if (!originalImageUrl) {
    throw new ImageGenerationInputError("局部重绘合成失败：缺少原图。", 400);
  }

  try {
    const originalImageBuffer = await readImageBufferFromUrl(originalImageUrl, "original image");
    const compositeMaskDataUrl = input.compositeMaskDataUrl || input.maskDataUrl;
    const maskImageBuffer = parseImageDataUrlToBuffer(compositeMaskDataUrl, "mask image").buffer;

    const images = await Promise.all(
      result.images.map(async (image, index) => {
        const editedImageBuffer = await readImageBufferFromUrl(image.url, "edited image");
        await maybeSaveRawEditDebugImage(editedImageBuffer, index);
        const composite = await composeInpaintResult({
          originalImageBuffer,
          editedImageBuffer,
          maskImageBuffer,
          maskSemantics: "transparent_is_editable",
          redrawCompositeProfile: input.redrawCompositeProfile,
          outputFormat: "png",
        });

        return {
          ...image,
          url: imageBufferToDataUrl(composite.buffer, composite.mimeType),
          metadata: {
            ...(image.metadata ?? {}),
            ...composite.metadata,
            ...(input.redrawCompositeProfileReason
              ? { redrawCompositeProfileReason: input.redrawCompositeProfileReason }
              : {}),
          },
        };
      })
    );

    return {
      ...result,
      images,
    };
  } catch (error) {
    if (error instanceof ImageGenerationInputError) {
      throw error;
    }

    if (error instanceof ImageCompositeError) {
      const mappedError = getPixelLockedCompositeErrorMessage(error);
      console.warn("[api/ai/image] pixel-locked redraw composite failed", {
        code: error.code,
        details: error.details,
      });
      throw new ImageGenerationInputError(mappedError.message, mappedError.status);
    }

    console.warn("[api/ai/image] pixel-locked redraw composite failed", {
      errorName: error instanceof Error ? error.name : undefined,
    });
    throw new ImageGenerationInputError("局部重绘合成失败，请重试。", 500);
  }
}

function applyRedrawProcessMetadata(input: ImageGenerationRouteInput, result: ImageGenerationRouteResult) {
  if (!input.maskDataUrl || !input.redrawProcessMode) return result;

  return {
    ...result,
    images: result.images.map((image) => ({
      ...image,
      metadata: {
        ...(image.metadata ?? {}),
        redrawProcessMode: input.redrawProcessMode,
        lockUnmaskedPixels: input.lockUnmaskedPixels === true,
        ...(input.redrawProcessMode === "manual"
          ? {
              savedImageKind: "raw_edit",
              usedEditedRawResult: true,
            }
          : {}),
      },
    })),
  };
}

export async function GET() {
  try {
    const resolved = await resolveApiSettingsRuntimeConfig({ capability: "image", allowEnvFallback: true });
    if (!resolved.ok) {
      throw new Error(resolved.message);
    }
    return NextResponse.json({ ok: true, model: resolved.modelId, apiSettingsSource: resolved.source });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Comfly is not configured" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const ratio = normalizeAspectRatio(body.ratio);
    const resolution = normalizeResolution(body.resolution);
    const quality = normalizeQuality(body.quality);
    const count = clampCount(body.count);
    const requestOrigin = getRequestOrigin(request);
    const imageUrls = normalizeImageUrls(body.imageUrls, requestOrigin);
    const maskDataUrl = normalizeMaskDataUrl(body.maskDataUrl);
    const requestedRedrawProcessMode: RedrawProcessMode = body.redrawProcessMode === "manual" ? "manual" : "auto";
    const lockUnmaskedPixels = Boolean(maskDataUrl) && requestedRedrawProcessMode !== "manual" && body.lockUnmaskedPixels !== false;
    const redrawProcessMode: RedrawProcessMode | undefined = maskDataUrl ? (lockUnmaskedPixels ? "auto" : "manual") : undefined;
    const redrawCompositeProfileSelection = maskDataUrl && lockUnmaskedPixels
      ? selectRedrawCompositeProfile(prompt)
      : ({ profile: "precision", reason: maskDataUrl ? "manual_raw_edit" : "no_mask" } satisfies RedrawCompositeProfileSelection);
    const providerMaskDataUrl =
      maskDataUrl && lockUnmaskedPixels ? await createProviderMaskDataUrl(maskDataUrl, redrawCompositeProfileSelection.profile) : maskDataUrl;
    const pixelLockSourceImageUrl = normalizePixelLockSourceImageUrl(body.pixelLockSourceImageUrl, requestOrigin);
    const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined;
    const providerId = typeof body.providerId === "string" && body.providerId.trim() ? body.providerId.trim() : undefined;
    const modelConfigId = typeof body.modelConfigId === "string" && body.modelConfigId.trim() ? body.modelConfigId.trim() : undefined;
    if (!prompt && !maskDataUrl) {
      return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
    }
    assertImageUrlPayloadFitsRouteBudget(imageUrls);
    const runtimeConfig = await resolveApiSettingsRuntimeConfig({
      capability: "image",
      providerId,
      modelConfigId,
      requestedModelId: model,
      allowEnvFallback: true,
    });
    if (!runtimeConfig.ok) {
      return NextResponse.json({ error: runtimeConfig.message }, { status: runtimeConfig.status === "missing_model" ? 400 : 500 });
    }
    const providerModel = runtimeConfig.modelId;
    const providerRuntimeConfig: ComflyRuntimeConfig = runtimeConfig;
    const size = getOutputSize(ratio, resolution, providerModel, providerRuntimeConfig.protocol);
    logImageRouteDiagnostics({ promptLength: prompt.length, imageUrls, ratio, resolution, quality, size, model: providerModel, hasMask: Boolean(maskDataUrl) });

    const generationInput = {
      prompt: maskDataUrl ? buildImageEditPrompt(prompt) : prompt,
      size,
      aspectRatio: ratio,
      imageSize: resolution,
      quality,
      count,
      imageUrls,
      model: providerModel,
      modelConfigId: providerRuntimeConfig.modelConfigId,
      runtimeConfig: providerRuntimeConfig,
      maskDataUrl: providerMaskDataUrl,
      compositeMaskDataUrl: maskDataUrl,
      lockUnmaskedPixels,
      pixelLockSourceImageUrl,
      redrawProcessMode,
      redrawCompositeProfile: redrawCompositeProfileSelection.profile,
      redrawCompositeProfileReason: redrawCompositeProfileSelection.reason,
    };
    const generationResult =
      count > 1 && imageUrls.length > 0
        ? await runSequentialImageGenerationRequests(generationInput)
        : await (async () => {
            const initialResult = await runImageGenerationRequestWithFallback(generationInput);
            return count > 1 && initialResult.images.length < count
              ? fillMissingGeneratedImages(generationInput, initialResult)
              : initialResult;
          })();
    const result = applyRedrawProcessMetadata(generationInput, await applyPixelLockedComposite(generationInput, generationResult));

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Image generation failed" },
      { status: error instanceof ImageGenerationInputError ? error.status : 500 }
    );
  }
}
