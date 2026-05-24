import sharp from "sharp";
import { generateImageWithEdit } from "@/lib/comfly";

export type OutpaintProviderInput = {
  imagePng: Buffer;
  maskPng: Buffer;
  prompt: string;
  model?: string;
  count: number;
  sizeHint: {
    width: number;
    height: number;
    resolution?: string;
  };
};

export type OutpaintProviderResult = {
  images: Array<{
    buffer: Buffer;
    mimeType: "image/png" | "image/webp" | "image/jpeg";
    width: number;
    height: number;
  }>;
  raw?: unknown;
};

export class OutpaintProviderError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "OutpaintProviderError";
    this.status = status;
  }
}

function bufferToDataUrl(buffer: Buffer, mimeType = "image/png") {
  return `data:${mimeType};base64,${buffer.toString("base64")}`;
}

function parseImageDataUrl(dataUrl: string) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) throw new OutpaintProviderError("扩图结果无法读取，请重试。");

  const header = dataUrl.slice(0, commaIndex);
  const mimeType = /^data:(image\/[a-zA-Z0-9.+-]+);base64$/i.exec(header)?.[1] ?? "image/png";
  return {
    buffer: Buffer.from(dataUrl.slice(commaIndex + 1).replace(/\s/g, ""), "base64"),
    mimeType,
  };
}

async function readProviderImageBuffer(url: string) {
  if (url.startsWith("data:image/")) return parseImageDataUrl(url);

  const response = await fetch(url);
  if (!response.ok) {
    throw new OutpaintProviderError("扩图结果无法读取，请重试。");
  }

  const mimeType = response.headers.get("content-type")?.split(";")[0]?.trim() || "image/png";
  return {
    buffer: Buffer.from(await response.arrayBuffer()),
    mimeType,
  };
}

function normalizeProviderMimeType(mimeType: string): "image/png" | "image/webp" | "image/jpeg" {
  const normalized = mimeType.toLowerCase();
  if (normalized.includes("webp")) return "image/webp";
  if (normalized.includes("jpeg") || normalized.includes("jpg")) return "image/jpeg";
  return "image/png";
}

function assertMaskSupported(model?: string) {
  const modelName = model?.trim() || "gpt-image-2";
  if (!modelName.toLowerCase().startsWith("gpt-image")) {
    throw new OutpaintProviderError("当前模型不支持稳定扩图，请切换支持扩图的模型。", 400);
  }
}

export async function runOutpaintProvider(input: OutpaintProviderInput): Promise<OutpaintProviderResult> {
  assertMaskSupported(input.model);

  const imageDataUrl = bufferToDataUrl(input.imagePng);
  const maskDataUrl = bufferToDataUrl(input.maskPng);
  const size = `${input.sizeHint.width}x${input.sizeHint.height}`;
  const requestedCount = Math.min(Math.max(Math.floor(input.count || 1), 1), 4);
  const images: OutpaintProviderResult["images"] = [];
  const rawResults: unknown[] = [];

  for (let attempt = 0; images.length < requestedCount && attempt < requestedCount; attempt += 1) {
    const remainingCount = requestedCount - images.length;
    const result = await generateImageWithEdit({
      prompt: input.prompt,
      size,
      quality: "high",
      count: remainingCount,
      model: input.model || "gpt-image-2",
      imageUrls: [imageDataUrl],
      maskDataUrl,
    });
    rawResults.push(result.raw);

    for (const image of result.images) {
      if (images.length >= requestedCount) break;
      const url = image.url.trim();
      if (!url) continue;
      const providerImage = await readProviderImageBuffer(url);
      const metadata = await sharp(providerImage.buffer).metadata();
      images.push({
        buffer: providerImage.buffer,
        mimeType: normalizeProviderMimeType(providerImage.mimeType),
        width: metadata.width ?? input.sizeHint.width,
        height: metadata.height ?? input.sizeHint.height,
      });
    }

    if (result.images.length === 0) break;
  }

  if (images.length === 0) {
    throw new OutpaintProviderError("扩图生成失败，请稍后重试。");
  }

  return {
    images,
    raw: rawResults.length === 1 ? rawResults[0] : { sequential: rawResults },
  };
}
