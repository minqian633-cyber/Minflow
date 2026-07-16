import { NextRequest, NextResponse } from "next/server";
import { resolveApiSettingsRuntimeConfig } from "@/lib/api-settings-resolver";
import { isPotentiallyConsumableImageUrl, toAbsoluteImageUrl } from "@/lib/image-url-diagnostics";
import { storeAssetOriginal } from "@/lib/asset-media-store";
import {
  buildOutpaintPrompt,
  composeOutpaintResult,
  createOutpaintDryRunResult,
  OutpaintGeometryError,
  prepareOutpaintEdit,
  type OutpaintMargins,
  type OutpaintRect,
  type OutpaintRequest,
} from "@/lib/ai/image-outpaint";
import { OutpaintProviderError, runOutpaintProvider } from "@/lib/ai/image-outpaint-provider";

export const runtime = "nodejs";

const MAX_OUTPAINT_SOURCE_DATA_URL_CHARS = 18 * 1024 * 1024;
const MAX_OUTPAINT_COUNT = 4;
const MAX_OUTPAINT_TARGET_DIMENSION = 4096;
const MAX_OUTPAINT_TARGET_PIXELS = 4096 * 4096;

class OutpaintInputError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "OutpaintInputError";
    this.status = status;
  }
}

function getRequestOrigin(request: NextRequest) {
  const proto = request.headers.get("x-forwarded-proto") || "http";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");

  return host ? `${proto}://${host}` : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeSourceImageUrl(value: unknown, origin: string | undefined) {
  if (typeof value !== "string") {
    throw new OutpaintInputError("当前图片无法读取，请重新生成或保存为画布资产后再扩图。");
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new OutpaintInputError("当前图片无法读取，请重新生成或保存为画布资产后再扩图。");
  }

  if (trimmed.startsWith("blob:")) {
    throw new OutpaintInputError("当前图片是临时地址，无法扩图。请重新生成或保存为画布资产后再扩图。");
  }

  const normalized = trimmed.startsWith("/") && origin ? toAbsoluteImageUrl(trimmed, origin) : trimmed;
  if (!isPotentiallyConsumableImageUrl(normalized)) {
    throw new OutpaintInputError("当前图片无法读取，请重新生成或保存为画布资产后再扩图。");
  }

  if (normalized.startsWith("data:") && normalized.length > MAX_OUTPAINT_SOURCE_DATA_URL_CHARS) {
    throw new OutpaintInputError("原图数据过大，无法扩图。请先降低图片尺寸后再试。", 413);
  }

  return normalized;
}

function normalizeFiniteNumber(value: unknown, label: string) {
  const numberValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numberValue) || Number.isNaN(numberValue)) {
    throw new OutpaintInputError(`${label} 无效。`);
  }
  return numberValue;
}

function normalizePositiveNumber(value: unknown, label: string) {
  const numberValue = normalizeFiniteNumber(value, label);
  if (numberValue <= 0) {
    throw new OutpaintInputError(`${label} 必须大于 0。`);
  }
  return numberValue;
}

function normalizeRect(value: unknown, label: string): OutpaintRect {
  if (!isRecord(value)) {
    throw new OutpaintInputError(`${label} 缺失。`);
  }

  return {
    x: normalizeFiniteNumber(value.x, `${label}.x`),
    y: normalizeFiniteNumber(value.y, `${label}.y`),
    width: normalizePositiveNumber(value.width, `${label}.width`),
    height: normalizePositiveNumber(value.height, `${label}.height`),
  };
}

function normalizeMargins(value: unknown): OutpaintMargins {
  if (!isRecord(value)) {
    throw new OutpaintInputError("扩图边距缺失。");
  }

  const margins = {
    left: normalizeFiniteNumber(value.left, "marginsCanvas.left"),
    top: normalizeFiniteNumber(value.top, "marginsCanvas.top"),
    right: normalizeFiniteNumber(value.right, "marginsCanvas.right"),
    bottom: normalizeFiniteNumber(value.bottom, "marginsCanvas.bottom"),
  };

  if (margins.left < 0 || margins.top < 0 || margins.right < 0 || margins.bottom < 0) {
    throw new OutpaintInputError("扩图边距不能为负数。");
  }

  return margins;
}

function normalizeCount(value: unknown) {
  const count = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(count)) return 1;
  return Math.min(Math.max(Math.floor(count), 1), MAX_OUTPAINT_COUNT);
}

function normalizeString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeModel(value: unknown) {
  return normalizeString(value) || "gpt-image-2";
}

function normalizeResolution(value: unknown) {
  const resolution = normalizeString(value).toLowerCase();
  return resolution === "1k" || resolution === "2k" || resolution === "4k" ? resolution : "2k";
}

function createOutpaintRequest(body: Record<string, unknown>, sourceImageUrl: string): OutpaintRequest {
  const sourceNodeId = normalizeString(body.sourceNodeId);
  if (!sourceNodeId) {
    throw new OutpaintInputError("缺少源图片节点。");
  }

  return {
    sourceNodeId,
    sourceImageUrl,
    sourceNaturalWidth: normalizePositiveNumber(body.sourceNaturalWidth, "sourceNaturalWidth"),
    sourceNaturalHeight: normalizePositiveNumber(body.sourceNaturalHeight, "sourceNaturalHeight"),
    sourceCanvasRect: normalizeRect(body.sourceCanvasRect, "sourceCanvasRect"),
    targetCanvasRect: normalizeRect(body.targetCanvasRect, "targetCanvasRect"),
    marginsCanvas: normalizeMargins(body.marginsCanvas),
    aspectRatioPreset: normalizeString(body.aspectRatioPreset) || "custom",
    prompt: normalizeString(body.prompt),
    model: normalizeModel(body.model),
    providerId: normalizeString(body.providerId) || undefined,
    modelConfigId: normalizeString(body.modelConfigId) || undefined,
    resolution: normalizeResolution(body.resolution),
    count: normalizeCount(body.count),
    dryRun: body.dryRun === true,
  };
}

function parseImageDataUrlToBuffer(dataUrl: string) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) throw new OutpaintInputError("当前图片无法读取，请重新生成或保存为画布资产后再扩图。");

  const header = dataUrl.slice(0, commaIndex);
  if (!/^data:image\/[a-zA-Z0-9.+-]+;base64$/i.test(header)) {
    throw new OutpaintInputError("当前图片无法读取，请重新生成或保存为画布资产后再扩图。");
  }

  return Buffer.from(dataUrl.slice(commaIndex + 1).replace(/\s/g, ""), "base64");
}

async function readImageBufferFromUrl(url: string) {
  if (url.startsWith("data:image/")) return parseImageDataUrlToBuffer(url);

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`source fetch failed: ${response.status}`);
    const contentType = response.headers.get("content-type") || "";
    if (contentType && !contentType.startsWith("image/")) {
      throw new OutpaintInputError("当前图片不是可扩图的图片格式。");
    }
    return Buffer.from(await response.arrayBuffer());
  } catch (error) {
    if (error instanceof OutpaintInputError) throw error;
    throw new OutpaintInputError("当前图片无法读取，请重新生成或保存为画布资产后再扩图。", 400);
  }
}

function assertTargetSizeIsSafe(width: number, height: number) {
  if (
    width <= 0 ||
    height <= 0 ||
    width > MAX_OUTPAINT_TARGET_DIMENSION ||
    height > MAX_OUTPAINT_TARGET_DIMENSION ||
    width * height > MAX_OUTPAINT_TARGET_PIXELS
  ) {
    throw new OutpaintInputError("扩图目标尺寸过大，请缩小扩图范围后再试。", 413);
  }
}

function getSafeMetadataImageUrl(url: string) {
  if (url.startsWith("data:") || url.startsWith("blob:") || /^[a-zA-Z]:[\\/]/.test(url)) return undefined;
  return url;
}

function createBaseMetadata(input: {
  request: OutpaintRequest;
  marginsPixels: OutpaintMargins;
  createdAt: string;
  sourceImageUrl?: string;
}) {
  return {
    operation: "outpaint",
    sourceNodeId: input.request.sourceNodeId,
    sourceImageUrl: input.sourceImageUrl,
    aspectRatioPreset: input.request.aspectRatioPreset,
    marginsCanvas: input.request.marginsCanvas,
    marginsPixels: input.marginsPixels,
    model: input.request.model,
    providerId: input.request.providerId,
    modelConfigId: input.request.modelConfigId,
    resolution: input.request.resolution,
    count: input.request.count,
    prompt: input.request.prompt,
    createdAt: input.createdAt,
  };
}

export async function POST(request: NextRequest) {
  try {
    const rawBody: unknown = await request.json();
    if (!isRecord(rawBody)) {
      throw new OutpaintInputError("扩图请求无效。");
    }

    const origin = getRequestOrigin(request);
    const sourceImageUrl = normalizeSourceImageUrl(rawBody.sourceImageUrl, origin);
    const outpaintRequest = createOutpaintRequest(rawBody, sourceImageUrl);
    if (outpaintRequest.dryRun) {
      const dryRunResult = createOutpaintDryRunResult(outpaintRequest);

      return NextResponse.json({
        ...dryRunResult,
        metadata: {
          sourceNodeId: outpaintRequest.sourceNodeId,
          aspectRatioPreset: outpaintRequest.aspectRatioPreset,
          model: outpaintRequest.model,
          resolution: outpaintRequest.resolution,
          count: outpaintRequest.count,
          prompt: outpaintRequest.prompt,
          createdAt: new Date().toISOString(),
        },
      });
    }

    const sourceImageBuffer = await readImageBufferFromUrl(outpaintRequest.sourceImageUrl);
    const prepared = await prepareOutpaintEdit({
      sourceImageBuffer,
      sourceCanvasRect: outpaintRequest.sourceCanvasRect,
      targetCanvasRect: outpaintRequest.targetCanvasRect,
      marginsCanvas: outpaintRequest.marginsCanvas,
    });
    assertTargetSizeIsSafe(prepared.targetImage.width, prepared.targetImage.height);

    const runtimeConfig = await resolveApiSettingsRuntimeConfig({
      capability: "image",
      providerId: outpaintRequest.providerId,
      modelConfigId: outpaintRequest.modelConfigId,
      requestedModelId: outpaintRequest.model,
      allowEnvFallback: true,
    });
    if (!runtimeConfig.ok) {
      throw new OutpaintInputError(runtimeConfig.message, runtimeConfig.status === "missing_model" ? 400 : 500);
    }

    const prompt = buildOutpaintPrompt(outpaintRequest.prompt);
    const providerResult = await runOutpaintProvider({
      imagePng: prepared.imagePng,
      maskPng: prepared.maskPng,
      prompt,
      model: runtimeConfig.modelId,
      modelConfigId: runtimeConfig.modelConfigId,
      runtimeConfig,
      count: outpaintRequest.count ?? 1,
      sizeHint: {
        width: prepared.targetImage.width,
        height: prepared.targetImage.height,
        resolution: outpaintRequest.resolution,
      },
    });

    const createdAt = new Date().toISOString();
    const sourceImageMetadataUrl = getSafeMetadataImageUrl(outpaintRequest.sourceImageUrl);
    const images = await Promise.all(
      providerResult.images.map(async (image, index) => {
        const composed = await composeOutpaintResult({
          generatedImageBuffer: image.buffer,
          sourcePng: prepared.sourcePng,
          imagePlacement: prepared.imagePlacement,
          targetWidth: prepared.targetImage.width,
          targetHeight: prepared.targetImage.height,
          featherRadius: prepared.featherRadius,
        });
        const stored = await storeAssetOriginal(composed.buffer, composed.mimeType);
        if (!stored.url) {
          throw new OutpaintInputError("扩图结果保存失败，请稍后重试。", 500);
        }

        return {
          imageUrl: stored.url,
          width: stored.width ?? composed.width,
          height: stored.height ?? composed.height,
          sourceRectInOutput: prepared.imagePlacement,
          metadata: {
            ...createBaseMetadata({
              request: outpaintRequest,
              marginsPixels: prepared.marginsPixels,
              createdAt,
              sourceImageUrl: sourceImageMetadataUrl,
            }),
            ...composed.metadata,
            outpaintStrategy: prepared.outpaintStrategy,
            targetImage: prepared.targetImage,
            maskSummary: prepared.maskSummary,
            batchIndex: index + 1,
            batchCount: providerResult.images.length,
          },
        };
      })
    );

    return NextResponse.json({
      ok: true,
      dryRun: false,
      outpaintStrategy: "single_global_outpaint",
      images,
      metadata: createBaseMetadata({
        request: outpaintRequest,
        marginsPixels: prepared.marginsPixels,
        createdAt,
        sourceImageUrl: sourceImageMetadataUrl,
      }),
    });
  } catch (error) {
    const status =
      error instanceof OutpaintInputError || error instanceof OutpaintGeometryError || error instanceof OutpaintProviderError
        ? error.status
        : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "扩图生成失败，请稍后重试。" },
      { status }
    );
  }
}
