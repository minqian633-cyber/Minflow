import { NextRequest, NextResponse } from "next/server";
import { generateImage, generateImageWithChat, generateImageWithEdit, getComflyConfig, getDefaultComflyImageTimeoutMs } from "@/lib/comfly";
import {
  classifyImageUrl,
  isPotentiallyConsumableImageUrl,
  summarizeImageUrl,
  toAbsoluteImageUrl,
} from "@/lib/image-url-diagnostics";

export const runtime = "nodejs";

type ImageAspectRatio = "1:1" | "3:4" | "4:3" | "2:3" | "3:2" | "4:5" | "5:4" | "16:9" | "9:16" | "21:9" | "9:21";
type ImageResolution = "1K" | "2K" | "4K";
type ImageQuality = "low" | "medium" | "high";

const validAspectRatios = new Set<ImageAspectRatio>(["1:1", "3:4", "4:3", "2:3", "3:2", "4:5", "5:4", "16:9", "9:16", "21:9", "9:21"]);

const sizeByResolutionAndRatio: Record<ImageResolution, Record<ImageAspectRatio, string>> = {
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
    "3:4": "1536x2048",
    "4:3": "2048x1536",
    "2:3": "1360x2048",
    "3:2": "2048x1360",
    "4:5": "1632x2048",
    "5:4": "2048x1632",
    "16:9": "2048x1152",
    "9:16": "1152x2048",
    "21:9": "2048x878",
    "9:21": "878x2048",
  },
  "4K": {
    "1:1": "2880x2880",
    "3:4": "2448x3264",
    "4:3": "3264x2448",
    "2:3": "2304x3456",
    "3:2": "3456x2304",
    "4:5": "3072x3840",
    "5:4": "3840x3072",
    "16:9": "3840x2160",
    "9:16": "2160x3840",
    "21:9": "3840x1648",
    "9:21": "1648x3840",
  },
};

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
  return quality === "low" || quality === "high" ? quality : "medium";
}

function getOutputSize(ratio: ImageAspectRatio, resolution: ImageResolution) {
  return sizeByResolutionAndRatio[resolution][ratio];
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

function logImageRouteDiagnostics(input: {
  promptLength: number;
  imageUrls: string[];
  ratio: ImageAspectRatio;
  resolution: ImageResolution;
  quality: ImageQuality;
  size: string;
  model?: string;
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
      configuredTimeoutMs: getDefaultComflyImageTimeoutMs(),
      imageInputKinds: Array.from(new Set(input.imageUrls.map(classifyImageUrl))),
      hasDataUrl: input.imageUrls.some((url) => url.startsWith("data:")),
      hasBlobUrl: input.imageUrls.some((url) => url.startsWith("blob:")),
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
    configuredTimeoutMs: getDefaultComflyImageTimeoutMs(),
    imageInputKinds: Array.from(new Set(input.imageUrls.map(classifyImageUrl))),
    hasDataUrl: input.imageUrls.some((url) => url.startsWith("data:")),
    hasBlobUrl: input.imageUrls.some((url) => url.startsWith("blob:")),
  });
}

function shouldUseImageEditEndpoint(model: string | undefined) {
  return (model || getComflyConfig().imageModel).toLowerCase().startsWith("gpt-image");
}

export async function GET() {
  try {
    const { imageModel } = getComflyConfig();
    return NextResponse.json({ ok: true, model: imageModel });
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

    if (!prompt) {
      return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
    }

    const ratio = normalizeAspectRatio(body.ratio);
    const resolution = normalizeResolution(body.resolution);
    const quality = normalizeQuality(body.quality);
    const size = getOutputSize(ratio, resolution);
    const count = clampCount(body.count);
    const imageUrls = normalizeImageUrls(body.imageUrls, getRequestOrigin(request));
    const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined;
    logImageRouteDiagnostics({ promptLength: prompt.length, imageUrls, ratio, resolution, quality, size, model });

    let result;
    if (imageUrls.length > 0 && shouldUseImageEditEndpoint(model)) {
      result = await generateImageWithEdit({
        prompt,
        size,
        quality,
        count,
        imageUrls,
        model,
      });
    } else if (imageUrls.length > 0) {
      result = await generateImageWithChat({
        prompt,
        size,
        quality,
        count,
        imageUrls,
        model,
      });
    } else {
      result = await generateImage({
        prompt,
        size,
        quality,
        count,
        imageUrls,
        model,
      });
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Image generation failed" },
      { status: 500 }
    );
  }
}
