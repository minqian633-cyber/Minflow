import sharp from "sharp";
import { generateImageWithChat, generateImageWithEdit, type ComflyRuntimeConfig } from "@/lib/comfly";
import { isGptImageModelId, type ImageGenerationAspectRatio } from "@/lib/api-settings-image-profiles";

export type OutpaintProviderInput = {
  imagePng: Buffer;
  maskPng: Buffer;
  prompt: string;
  model?: string;
  modelConfigId?: string;
  runtimeConfig?: ComflyRuntimeConfig;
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

const supportedAspectRatios: Array<{ value: ImageGenerationAspectRatio; ratio: number }> = [
  { value: "1:1", ratio: 1 },
  { value: "3:4", ratio: 3 / 4 },
  { value: "4:3", ratio: 4 / 3 },
  { value: "2:3", ratio: 2 / 3 },
  { value: "3:2", ratio: 3 / 2 },
  { value: "4:5", ratio: 4 / 5 },
  { value: "5:4", ratio: 5 / 4 },
  { value: "16:9", ratio: 16 / 9 },
  { value: "9:16", ratio: 9 / 16 },
  { value: "21:9", ratio: 21 / 9 },
  { value: "9:21", ratio: 9 / 21 },
];

function getClosestAspectRatio(width: number, height: number): ImageGenerationAspectRatio {
  const targetRatio = width / height;
  return supportedAspectRatios.reduce((closest, candidate) =>
    Math.abs(Math.log(targetRatio / candidate.ratio)) < Math.abs(Math.log(targetRatio / closest.ratio)) ? candidate : closest
  ).value;
}

export async function runOutpaintProvider(input: OutpaintProviderInput): Promise<OutpaintProviderResult> {
  const imageDataUrl = bufferToDataUrl(input.imagePng);
  const maskDataUrl = bufferToDataUrl(input.maskPng);
  const size = `${input.sizeHint.width}x${input.sizeHint.height}`;
  const model = input.runtimeConfig?.modelId || input.model || "gpt-image-2";
  const useMaskEdit =
    isGptImageModelId(model) && input.runtimeConfig?.protocol !== "grsai_nano_banana" && input.runtimeConfig?.protocol !== "gemini";
  const aspectRatio = getClosestAspectRatio(input.sizeHint.width, input.sizeHint.height);
  const imageSize = input.sizeHint.resolution?.toUpperCase();
  const requestedCount = Math.min(Math.max(Math.floor(input.count || 1), 1), 4);
  const images: OutpaintProviderResult["images"] = [];
  const rawResults: unknown[] = [];

  for (let attempt = 0; images.length < requestedCount && attempt < requestedCount; attempt += 1) {
    const remainingCount = requestedCount - images.length;
    const generationInput = {
      prompt: input.prompt,
      size,
      aspectRatio,
      imageSize,
      quality: useMaskEdit ? ("high" as const) : undefined,
      count: remainingCount,
      model,
      modelConfigId: input.modelConfigId,
      runtimeConfig: input.runtimeConfig,
      imageUrls: [imageDataUrl],
    };
    const result = useMaskEdit
      ? await generateImageWithEdit({ ...generationInput, maskDataUrl })
      : await generateImageWithChat(generationInput);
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
