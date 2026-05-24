import { NextRequest, NextResponse } from "next/server";
import { isPotentiallyConsumableImageUrl, toAbsoluteImageUrl } from "@/lib/image-url-diagnostics";
import {
  createOutpaintDryRunResult,
  OutpaintGeometryError,
  type OutpaintMargins,
  type OutpaintRect,
  type OutpaintRequest,
} from "@/lib/ai/image-outpaint";

export const runtime = "nodejs";

const MAX_OUTPAINT_SOURCE_DATA_URL_CHARS = 18 * 1024 * 1024;
const MAX_OUTPAINT_COUNT = 4;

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
    model: normalizeString(body.model),
    resolution: normalizeString(body.resolution),
    count: normalizeCount(body.count),
    dryRun: true,
  };
}

export async function POST(request: NextRequest) {
  try {
    const rawBody: unknown = await request.json();
    if (!isRecord(rawBody)) {
      throw new OutpaintInputError("扩图请求无效。");
    }

    if (rawBody.dryRun === false) {
      throw new OutpaintInputError("当前阶段仅支持扩图 dry-run，不会调用真实模型。", 501);
    }

    const origin = getRequestOrigin(request);
    const sourceImageUrl = normalizeSourceImageUrl(rawBody.sourceImageUrl, origin);
    const outpaintRequest = createOutpaintRequest(rawBody, sourceImageUrl);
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
  } catch (error) {
    const status =
      error instanceof OutpaintInputError || error instanceof OutpaintGeometryError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "扩图 dry-run 失败" },
      { status }
    );
  }
}
