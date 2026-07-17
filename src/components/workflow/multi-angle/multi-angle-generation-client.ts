import {
  requestAiImageForWorkflow,
} from "../ai-runtime/ai-image-client";
import type {
  ImageGenerationApiRequestBody,
  ImageGenerationApiResponse,
} from "../generation/image-generation-command-executor";
import {
  buildMultiAngleGenerationRequest,
  type MultiAngleGenerationRequestDecision,
  type MultiAngleGenerationRequestInput,
} from "./multi-angle-generation-request";

type MultiAngleImageRequest = (
  request: ImageGenerationApiRequestBody,
  options?: { signal?: AbortSignal }
) => Promise<ImageGenerationApiResponse>;

export type MultiAngleGenerationClientOptions = {
  signal?: AbortSignal;
  requestImage?: MultiAngleImageRequest;
  resolveSourceImageUrl?: (sourceImageUrl: string) => Promise<string>;
};

export type MultiAngleGenerationClientResult = MultiAngleGenerationRequestDecision & {
  imageUrls: string[];
};

function normalizeGeneratedImageUrls(response: ImageGenerationApiResponse) {
  return Array.from(
    new Set(
      response.payload.images
        ?.map((image) => image.url)
        .filter((url): url is string => typeof url === "string" && url.trim().length > 0)
        .map((url) => url.trim()) ?? []
    )
  );
}

export async function requestMultiAngleGeneration(
  input: MultiAngleGenerationRequestInput,
  options: MultiAngleGenerationClientOptions = {}
): Promise<MultiAngleGenerationClientResult> {
  const originalSourceImageUrl = input.sourceImageUrl.trim();
  const resolvedSourceImageUrl = options.resolveSourceImageUrl
    ? await options.resolveSourceImageUrl(originalSourceImageUrl)
    : originalSourceImageUrl;
  if (resolvedSourceImageUrl.startsWith("blob:")) {
    throw new Error("多角度生成的源图片尚未完成可用化，请稍后重试。");
  }

  const decision = buildMultiAngleGenerationRequest({
    ...input,
    sourceImageUrl: resolvedSourceImageUrl,
  });
  const requestImage = options.requestImage ?? requestAiImageForWorkflow;
  const response = await requestImage(decision.request, { signal: options.signal });

  if (!response.ok) {
    throw new Error(
      typeof response.payload.error === "string" ? response.payload.error : "多角度图片生成失败。"
    );
  }

  const imageUrls = normalizeGeneratedImageUrls(response);
  if (imageUrls.length === 0) {
    throw new Error("多角度图片生成接口没有返回可用图片。");
  }

  return { ...decision, imageUrls };
}
