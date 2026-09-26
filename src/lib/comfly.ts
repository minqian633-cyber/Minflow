import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { readFileSync } from "node:fs";
import { extname, isAbsolute, relative, resolve } from "node:path";
import {
  classifyImageUrl,
  isPotentiallyConsumableImageUrl,
  summarizeImageUrl,
} from "./image-url-diagnostics";
import { type ApiSettingsTab } from "./api-settings-defaults";
import { resolveApiSettingsRuntimeConfig, type ApiSettingsRuntimeConfig } from "./api-settings-resolver";

type ComflyJson = Record<string, unknown>;
const DEFAULT_COMFLY_IMAGE_TIMEOUT_MS = 12 * 60 * 1000;
const MAX_COMFLY_REFERENCE_IMAGE_BYTES = 8 * 1024 * 1024;
const REASON_MAX_COMPLETION_TOKENS = 2048;
const GRSAI_NANO_BANANA_POLL_INTERVAL_MS = 2000;

export class ComflyApiError extends Error {
  status: number;
  code?: string;
  type?: string;
  param?: string;
  payload: ComflyJson;

  constructor(args: { status: number; message: string; code?: string; type?: string; param?: string; payload: ComflyJson }) {
    super(args.message);
    this.name = "ComflyApiError";
    this.status = args.status;
    this.code = args.code;
    this.type = args.type;
    this.param = args.param;
    this.payload = args.payload;
  }
}

export interface GeneratedImage {
  url: string;
  revisedPrompt?: string;
  metadata?: Record<string, unknown>;
}

export interface GenerateImageInput {
  prompt: string;
  size?: string;
  aspectRatio?: string;
  imageSize?: string;
  quality?: "low" | "medium" | "high";
  count?: number;
  model?: string;
  modelConfigId?: string;
  runtimeConfig?: ApiSettingsRuntimeConfig;
  imageUrls?: string[];
  maskDataUrl?: string;
  timeoutMs?: number;
}

export interface ReasoningInput {
  prompt?: string;
  messages?: ReasoningMessage[];
  model?: string;
  modelConfigId?: string;
  providerId?: string;
  runtimeConfig?: ApiSettingsRuntimeConfig;
  timeoutMs?: number;
}

export type ReasoningMessageContent =
  | string
  | Array<
      | {
          type: "text";
          text: string;
        }
      | {
          type: "image_url";
          image_url: {
            url: string;
          };
        }
    >;

export interface ReasoningMessage {
    role: "system" | "user" | "assistant";
    content: ReasoningMessageContent;
}

export function prepareComflyImageUrlsForRequest(imageUrls: string[] | undefined) {
  const normalized = (imageUrls ?? []).map((url) => url.trim());
  const invalidImageUrls = normalized.filter((url) => !isPotentiallyConsumableImageUrl(url));

  if (invalidImageUrls.length > 0 && process.env.NODE_ENV === "development") {
    console.warn("[image-debug] invalid image_urls before comfly", {
      invalidCount: invalidImageUrls.length,
      invalidSummary: invalidImageUrls.map(summarizeImageUrl),
    });
  }

  const consumableImageUrls = normalized.filter(isPotentiallyConsumableImageUrl);
  const relativeImageUrls = consumableImageUrls.filter((url) => classifyImageUrl(url) === "relative_url");

  if (relativeImageUrls.length > 0 && process.env.NODE_ENV === "development") {
    console.warn("[image-debug] relative image_urls before comfly", {
      relativeCount: relativeImageUrls.length,
      relativeSummary: relativeImageUrls.map(summarizeImageUrl),
    });
  }

  return consumableImageUrls;
}

export function normalizeComflyBaseUrl(value: string | undefined) {
  const trimmed = value?.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.replace(/\/v1$/i, "");
}

export function getComflyConfig() {
  const baseUrl = normalizeComflyBaseUrl(process.env.COMFLY_API_BASE_URL);
  const apiKey = process.env.COMFLY_API_KEY;
  const imageModel = process.env.COMFLY_IMAGE_MODEL || "gpt-image-2";
  const reasoningModel = process.env.COMFLY_REASONING_MODEL || "gpt-5.5";

  if (!baseUrl) {
    throw new Error("Missing COMFLY_API_BASE_URL");
  }

  if (!apiKey) {
    throw new Error("Missing COMFLY_API_KEY");
  }

  return { baseUrl, apiKey, imageModel, reasoningModel };
}

type ComflyProviderConfig = Pick<ApiSettingsRuntimeConfig, "baseUrl" | "apiKey"> & { protocol?: ApiSettingsRuntimeConfig["protocol"] };
export type ComflyRuntimeConfig = ApiSettingsRuntimeConfig;
type ComflyRequestOptions = {
  timeoutMs?: number;
  runtimeConfig?: ComflyProviderConfig;
};

async function resolveComflyRuntimeConfig(input: {
  capability: ApiSettingsTab;
  model?: string;
  modelConfigId?: string;
  providerId?: string;
  runtimeConfig?: ApiSettingsRuntimeConfig;
}) {
  if (input.runtimeConfig) return input.runtimeConfig;

  const resolved = await resolveApiSettingsRuntimeConfig({
    capability: input.capability,
    providerId: input.providerId,
    modelConfigId: input.modelConfigId,
    requestedModelId: input.model,
    allowEnvFallback: true,
  });

  if (!resolved.ok) {
    throw new Error(resolved.message);
  }

  return resolved;
}

function endpoint(path: string, config: ComflyProviderConfig) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  return `${config.baseUrl}${normalizedPath}`;
}

function usesMaxCompletionTokens(modelId: string) {
  return modelId.trim().toLowerCase().startsWith("gpt-5");
}

function applyReasoningTokenLimit(payload: ComflyJson, modelId: string) {
  if (usesMaxCompletionTokens(modelId)) {
    payload.max_completion_tokens = REASON_MAX_COMPLETION_TOKENS;
  }
}

async function parseResponse(response: Response) {
  const text = await response.text();
  return parseResponseText(text);
}

function parseResponseText(text: string) {
  if (!text) return {};

  try {
    return JSON.parse(text) as ComflyJson;
  } catch {
    return { raw: text };
  }
}

export class ComflyRequestTimeoutError extends Error {
  code: string;
  path: string;
  timeoutMs: number;

  constructor(args: { path: string; timeoutMs: number }) {
    super(`Comfly request timed out after ${args.timeoutMs}ms for ${args.path}`);
    this.name = "ComflyRequestTimeoutError";
    this.code = "COMFLY_REQUEST_TIMEOUT";
    this.path = args.path;
    this.timeoutMs = args.timeoutMs;
  }
}

function extractErrorMessage(payload: ComflyJson) {
  const error = payload.error;
  if (typeof error === "string") return error;

  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }

  const message = payload.message;
  if (typeof message === "string") return message;

  return "Comfly API request failed";
}

function extractErrorDetails(payload: ComflyJson) {
  const error = payload.error;
  if (error && typeof error === "object") {
    const objectError = error as { message?: unknown; code?: unknown; type?: unknown; param?: unknown };
    return {
      message:
        typeof objectError.message === "string"
          ? objectError.message
          : extractErrorMessage(payload),
      code: typeof objectError.code === "string" ? objectError.code : undefined,
      type: typeof objectError.type === "string" ? objectError.type : undefined,
      param: typeof objectError.param === "string" ? objectError.param : undefined,
    };
  }

  return {
    message: extractErrorMessage(payload),
    code: undefined,
    type: undefined,
    param: undefined,
  };
}

function repairMojibake(value: string) {
  if (!/[\u0080-\u009f]/.test(value)) {
    return value;
  }

  try {
    return Buffer.from(value, "latin1").toString("utf8");
  } catch {
    return value;
  }
}

async function comflyPost(path: string, body: ComflyJson, options?: ComflyRequestOptions) {
  const config = options?.runtimeConfig ?? getComflyConfig();
  const timeoutMs =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.max(1, Math.floor(options.timeoutMs))
      : null;
  const effectiveTimeoutMs = timeoutMs ?? 0;
  const controller = timeoutMs ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort(new ComflyRequestTimeoutError({ path, timeoutMs: effectiveTimeoutMs }));
      }, effectiveTimeoutMs)
    : null;

  let response: Response;
  try {
    response = await fetch(endpoint(path, config), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller?.signal,
    });
  } catch (error) {
    if (controller?.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof Error) throw reason;
      if (timeoutMs) throw new ComflyRequestTimeoutError({ path, timeoutMs: effectiveTimeoutMs });
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const payload = await parseResponse(response);

  if (!response.ok) {
    const details = extractErrorDetails(payload);
    throw new ComflyApiError({
      status: response.status,
      message: details.message,
      code: details.code,
      type: details.type,
      param: details.param,
      payload,
    });
  }

  return payload;
}

async function comflyGet(path: string, options?: ComflyRequestOptions) {
  const config = options?.runtimeConfig ?? getComflyConfig();
  const timeoutMs =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.max(1, Math.floor(options.timeoutMs))
      : null;
  const effectiveTimeoutMs = timeoutMs ?? 0;
  const controller = timeoutMs ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort(new ComflyRequestTimeoutError({ path, timeoutMs: effectiveTimeoutMs }));
      }, effectiveTimeoutMs)
    : null;

  let response: Response;
  try {
    response = await fetch(endpoint(path, config), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: "application/json",
      },
      signal: controller?.signal,
    });
  } catch (error) {
    if (controller?.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof Error) throw reason;
      if (timeoutMs) throw new ComflyRequestTimeoutError({ path, timeoutMs: effectiveTimeoutMs });
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const payload = await parseResponse(response);

  if (!response.ok) {
    const details = extractErrorDetails(payload);
    throw new ComflyApiError({
      status: response.status,
      message: details.message,
      code: details.code,
      type: details.type,
      param: details.param,
      payload,
    });
  }

  return payload;
}

async function comflyPostFormData(path: string, body: FormData, options?: ComflyRequestOptions) {
  const config = options?.runtimeConfig ?? getComflyConfig();
  const timeoutMs =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.max(1, Math.floor(options.timeoutMs))
      : null;
  const effectiveTimeoutMs = timeoutMs ?? 0;
  const controller = timeoutMs ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort(new ComflyRequestTimeoutError({ path, timeoutMs: effectiveTimeoutMs }));
      }, effectiveTimeoutMs)
    : null;

  let response: Response;
  try {
    response = await fetch(endpoint(path, config), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
      },
      body,
      signal: controller?.signal,
    });
  } catch (error) {
    if (controller?.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof Error) throw reason;
      if (timeoutMs) throw new ComflyRequestTimeoutError({ path, timeoutMs: effectiveTimeoutMs });
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const payload = await parseResponse(response);

  if (!response.ok) {
    const details = extractErrorDetails(payload);
    throw new ComflyApiError({
      status: response.status,
      message: details.message,
      code: details.code,
      type: details.type,
      param: details.param,
      payload,
    });
  }

  return payload;
}

async function comflyPostWithNodeRequest(path: string, body: ComflyJson, options?: ComflyRequestOptions) {
  const config = options?.runtimeConfig ?? getComflyConfig();
  const timeoutMs =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.max(1, Math.floor(options.timeoutMs))
      : null;
  const effectiveTimeoutMs = timeoutMs ?? 0;
  const bodyText = JSON.stringify(body);
  const requestUrl = new URL(endpoint(path, config));
  const requestImpl = requestUrl.protocol === "https:" ? httpsRequest : httpRequest;

  return await new Promise<ComflyJson>((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      callback();
    };

    const request = requestImpl(
      requestUrl,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(bodyText).toString(),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        response.on("error", (error) => {
          finish(() => reject(error));
        });
        response.on("end", () => {
          const payload = parseResponseText(Buffer.concat(chunks).toString("utf8"));
          const status = response.statusCode ?? 500;

          if (status < 200 || status >= 300) {
            const details = extractErrorDetails(payload);
            finish(() =>
              reject(
                new ComflyApiError({
                  status,
                  message: details.message,
                  code: details.code,
                  type: details.type,
                  param: details.param,
                  payload,
                })
              )
            );
            return;
          }

          finish(() => resolve(payload));
        });
      }
    );

    request.on("error", (error) => {
      finish(() => reject(error));
    });

    if (timeoutMs) {
      request.setTimeout(effectiveTimeoutMs, () => {
        request.destroy(new ComflyRequestTimeoutError({ path, timeoutMs: effectiveTimeoutMs }));
      });
    }

    request.write(bodyText);
    request.end();
  });
}

export interface GenerateImageWithChatInput extends GenerateImageInput {
  /** Model for image generation via chat completions, defaults to imageModel config */
  chatModel?: string;
}

function mimeToExtension(mimeType: string) {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  return "png";
}

function extensionToMime(filePath: string) {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  return "image/png";
}

function bufferToArrayBuffer(buffer: Buffer) {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

function parseImageDataUrl(url: string, index: number) {
  const commaIndex = url.indexOf(",");
  if (commaIndex < 0) throw new Error(`Reference image ${index + 1} is not a valid data URL`);

  const header = url.slice(0, commaIndex);
  const payload = url.slice(commaIndex + 1);
  const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64$/i.exec(header);
  if (!mimeMatch) throw new Error(`Reference image ${index + 1} is not a valid base64 image data URL`);

  const buffer = Buffer.from(payload.replace(/\s/g, ""), "base64");
  if (buffer.byteLength > MAX_COMFLY_REFERENCE_IMAGE_BYTES) {
    throw new Error(`Reference image ${index + 1} is too large after compression`);
  }

  return {
    mimeType: mimeMatch[1],
    buffer,
  };
}

async function comflyPostAbsolute(url: string, body: ComflyJson, headers: Record<string, string>, options?: ComflyRequestOptions) {
  const timeoutMs =
    typeof options?.timeoutMs === "number" && Number.isFinite(options.timeoutMs)
      ? Math.max(1, Math.floor(options.timeoutMs))
      : null;
  const effectiveTimeoutMs = timeoutMs ?? 0;
  const controller = timeoutMs ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort(new ComflyRequestTimeoutError({ path: url, timeoutMs: effectiveTimeoutMs }));
      }, effectiveTimeoutMs)
    : null;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller?.signal,
    });
  } catch (error) {
    if (controller?.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof Error) throw reason;
      if (timeoutMs) throw new ComflyRequestTimeoutError({ path: url, timeoutMs: effectiveTimeoutMs });
    }
    throw error;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const payload = await parseResponse(response);
  if (!response.ok) {
    const details = extractErrorDetails(payload);
    throw new ComflyApiError({
      status: response.status,
      message: details.message,
      code: details.code,
      type: details.type,
      param: details.param,
      payload,
    });
  }

  return payload;
}

function isPathInsideDirectory(root: string, targetPath: string) {
  const relativePath = relative(root, targetPath);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

async function imageUrlToBlob(url: string, index: number) {
  if (url.startsWith("data:image/")) {
    const { mimeType, buffer } = parseImageDataUrl(url, index);
    return {
      blob: new Blob([bufferToArrayBuffer(buffer)], { type: mimeType }),
      filename: `reference-${index + 1}.${mimeToExtension(mimeType)}`,
    };
  }

  if (url.startsWith("/")) {
    const publicRoot = resolve(process.cwd(), "public");
    const publicPath = resolve(publicRoot, url.split(/[?#]/)[0].replace(/^\/+/, ""));
    if (!isPathInsideDirectory(publicRoot, publicPath)) {
      throw new Error(`Reference image ${index + 1} path is not allowed`);
    }

    const buffer = readFileSync(publicPath);
    const mimeType = extensionToMime(publicPath);
    return {
      blob: new Blob([bufferToArrayBuffer(buffer)], { type: mimeType }),
      filename: `reference-${index + 1}.${mimeToExtension(mimeType)}`,
    };
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to load reference image ${index + 1}: ${response.status}`);
  }

  const contentType = response.headers.get("content-type") || "image/png";
  const buffer = Buffer.from(await response.arrayBuffer());
  return {
    blob: new Blob([bufferToArrayBuffer(buffer)], { type: contentType }),
    filename: `reference-${index + 1}.${mimeToExtension(contentType)}`,
  };
}

function extractGeneratedImages(payload: ComflyJson) {
  const data = Array.isArray(payload.data) ? payload.data : [];
  const images: GeneratedImage[] = data.flatMap((item) => {
    if (!item || typeof item !== "object") return [];

    const image = item as {
      url?: unknown;
      image_url?: unknown;
      output_url?: unknown;
      b64_json?: unknown;
      image_base64?: unknown;
      base64?: unknown;
      revised_prompt?: unknown;
    };

    const revisedPrompt =
      typeof image.revised_prompt === "string" ? image.revised_prompt : undefined;

    const directImage = extractImageFromTextValue(image.url ?? image.image_url ?? image.output_url);
    if (directImage) return [{ ...directImage, revisedPrompt }];

    const base64Image = image.b64_json ?? image.image_base64 ?? image.base64;
    if (typeof base64Image === "string") {
      return [{ url: `data:image/png;base64,${base64Image.replace(/\s/g, "")}`, revisedPrompt }];
    }

    return [];
  });

  return images;
}

const geminiAspectRatios = new Set(["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9", "9:21"]);

function normalizeGeminiAspectRatio(value: string | undefined) {
  const ratio = value?.trim();
  return ratio && geminiAspectRatios.has(ratio) ? ratio : "1:1";
}

function normalizeGeminiImageSize(value: string | undefined) {
  const imageSize = value?.trim().toUpperCase();
  return imageSize === "2K" || imageSize === "4K" ? imageSize : "1K";
}

function isComflyRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseImageSizePair(value: string | undefined) {
  const match = value?.trim().match(/^(\d+)\s*[xX*]\s*(\d+)$/);
  if (!match) return null;

  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;

  return {
    width: Math.floor(width),
    height: Math.floor(height),
  };
}

function createImageLayout(input: Pick<GenerateImageInput, "size" | "aspectRatio" | "imageSize">) {
  const size = parseImageSizePair(input.size);
  const aspectRatio = normalizeGeminiAspectRatio(input.aspectRatio);
  const imageSize = normalizeGeminiImageSize(input.imageSize);

  return {
    width: size?.width,
    height: size?.height,
    aspectRatio,
    imageSize,
    imageSizeLower: imageSize.toLowerCase(),
  };
}

function promptWithLayoutInstruction(
  prompt: string,
  layout: ReturnType<typeof createImageLayout>
) {
  const cleanPrompt = prompt.trim();
  const instructions: string[] = [];

  if (layout.aspectRatio) instructions.push(`Use aspect ratio ${layout.aspectRatio}.`);
  if (layout.width && layout.height) instructions.push(`Target canvas size ${layout.width}x${layout.height} pixels.`);
  if (layout.imageSize) instructions.push(`Target resolution ${layout.imageSize}.`);
  if (instructions.length === 0) return cleanPrompt;

  return `${cleanPrompt}\n\nImage generation constraints: ${instructions.join(" ")} Do not change the requested orientation or crop to a square.`;
}

function isOpenAiChatImageModel(model: string | undefined) {
  const normalized = model?.trim().toLowerCase() ?? "";
  return normalized.includes("banana") || (normalized.includes("gemini") && normalized.includes("image"));
}

function isGrsaiGptImageModel(model: string | undefined) {
  return model?.trim().toLowerCase().startsWith("gpt-image") ?? false;
}

// GrsAI 文档：vip / flare / sunburst 只接受 1-4K 像素值，不接受比例字符串，必须走 imageSizeTable=grsai_gpt_image 的像素值。
const grsaiGptImagePixelSizeModelMarkers = ["vip", "flare", "sunburst"];

function isGrsaiGptImagePixelSizeModel(model: string | undefined) {
  const normalized = model?.trim().toLowerCase() ?? "";
  return grsaiGptImagePixelSizeModelMarkers.some((marker) => normalized.includes(marker));
}

function isOfficialGoogleGeminiRuntimeConfig(config: Pick<ApiSettingsRuntimeConfig, "baseUrl">) {
  return /generativelanguage\.googleapis\.com/i.test(config.baseUrl);
}

function isGrsaiNanoBananaRuntimeConfig(config: Pick<ApiSettingsRuntimeConfig, "protocol">) {
  return config.protocol === "grsai_nano_banana";
}

function shouldUseOpenAiChatImagePayload(config: ApiSettingsRuntimeConfig, model: string) {
  if (isGrsaiNanoBananaRuntimeConfig(config)) return false;
  if (!isOpenAiChatImageModel(model)) return false;
  return config.protocol !== "gemini" || !isOfficialGoogleGeminiRuntimeConfig(config);
}

function applyImageLayoutPayloadFields(body: ComflyJson, layout: ReturnType<typeof createImageLayout>) {
  if (layout.width && layout.height) {
    body.size = `${layout.width}x${layout.height}`;
    body.width = layout.width;
    body.height = layout.height;
    body.image_size_pixels = `${layout.width}x${layout.height}`;
    body.imageSizePixels = { width: layout.width, height: layout.height };
  }

  if (layout.aspectRatio) {
    body.aspect_ratio = layout.aspectRatio;
    body.ratio = layout.aspectRatio;
    body.aspectRatio = layout.aspectRatio;
  }

  if (layout.imageSizeLower) {
    body.resolution = layout.imageSizeLower;
    body.resolution_label = layout.imageSize;
    body.image_size = layout.imageSize;
    body.imageSize = layout.imageSize;
  }

  if (layout.aspectRatio || layout.imageSize) {
    const imageConfig: ComflyJson = {};
    if (layout.aspectRatio) imageConfig.aspectRatio = layout.aspectRatio;
    if (layout.imageSize) imageConfig.imageSize = layout.imageSize;
    body.imageConfig = imageConfig;
    body.image_config = imageConfig;
    body.generationConfig = {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig,
    };
    body.generation_config = {
      response_modalities: ["TEXT", "IMAGE"],
      image_config: imageConfig,
    };
  }
}

function formatImageLayoutPixelSize(layout: ReturnType<typeof createImageLayout>) {
  return layout.width && layout.height ? `${layout.width}x${layout.height}` : undefined;
}

function getGrsaiGptImageAspectRatio(model: string, layout: ReturnType<typeof createImageLayout>) {
  const pixelSize = formatImageLayoutPixelSize(layout);
  if (isGrsaiGptImagePixelSizeModel(model) && pixelSize) return pixelSize;
  if (layout.imageSize === "1K" && pixelSize) return pixelSize;
  return layout.aspectRatio;
}

function createGrsaiImageGenerateBody(input: {
  model: string;
  prompt: string;
  imageUrls: string[];
  layout: ReturnType<typeof createImageLayout>;
}) {
  const body: ComflyJson = {
    model: input.model,
    prompt: input.prompt.trim(),
    images: input.imageUrls,
    replyType: "json",
  };

  if (isGrsaiGptImageModel(input.model)) {
    body.aspectRatio = getGrsaiGptImageAspectRatio(input.model, input.layout);
    return body;
  }

  body.aspectRatio = input.layout.aspectRatio;
  body.imageSize = input.layout.imageSize;
  return body;
}

function applyOpenAiCompatibleGeminiImageConfig(body: ComflyJson, layout: ReturnType<typeof createImageLayout>) {
  const imageConfig: ComflyJson = {};
  if (layout.aspectRatio) imageConfig.aspect_ratio = layout.aspectRatio;
  if (layout.imageSize) imageConfig.image_size = layout.imageSize;

  body.stream = false;
  body.extra_body = {
    google: {
      image_config: imageConfig,
    },
  };
}

function applyImageQualityPayloadField(body: ComflyJson, quality: GenerateImageInput["quality"]) {
  if (quality) {
    body.quality = quality;
  }
}

async function imageUrlToDataUrl(url: string, index: number) {
  if (url.startsWith("data:image/")) return url;

  const image = await imageUrlToBlob(url, index);
  const bytes = Buffer.from(await image.blob.arrayBuffer()).toString("base64");
  return `data:${image.blob.type || "image/png"};base64,${bytes}`;
}

function createGeminiGeneratedImage(data: string, mimeType: string | undefined): GeneratedImage | null {
  const imageData = data.trim();
  if (!imageData) return null;

  return {
    url: /^https?:\/\//i.test(imageData) || imageData.startsWith("data:")
      ? imageData
      : `data:${mimeType || "image/png"};base64,${imageData.replace(/\s/g, "")}`,
  };
}

function uniqueGeneratedImages(images: GeneratedImage[]) {
  const seen = new Set<string>();
  return images.filter((image) => {
    const url = image.url.trim();
    if (!url || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

function geminiGenerateContentUrl(config: ComflyProviderConfig, model: string) {
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const modelPath = `models/${encodeURIComponent(model)}`;
  if (/\/v1beta$/i.test(baseUrl)) return `${baseUrl}/${modelPath}:generateContent`;
  return `${baseUrl}/v1beta/${modelPath}:generateContent`;
}

function createGeminiAuthHeaders(config: ComflyProviderConfig): Record<string, string> {
  if (/generativelanguage\.googleapis\.com/i.test(config.baseUrl)) {
    return { "x-goog-api-key": config.apiKey };
  }

  return { Authorization: `Bearer ${config.apiKey}` };
}

async function createGeminiImageParts(prompt: string, imageUrls: string[]) {
  const parts: ComflyJson[] = [{ text: prompt }];
  const imageFiles = await Promise.all(imageUrls.map((url, index) => imageUrlToBlob(url, index)));

  for (const image of imageFiles) {
    const bytes = Buffer.from(await image.blob.arrayBuffer()).toString("base64");
    parts.push({
      inlineData: {
        mimeType: image.blob.type || "image/png",
        data: bytes,
      },
    });
  }

  return parts;
}

function extractGeminiImagesFromRecord(record: Record<string, unknown>) {
  const images: GeneratedImage[] = [];
  const inlineData = record.inlineData ?? record.inline_data;
  const inlineRecord = inlineData && typeof inlineData === "object" ? (inlineData as Record<string, unknown>) : {};
  const data = inlineRecord.data;
  const mimeType =
    typeof inlineRecord.mimeType === "string"
      ? inlineRecord.mimeType
      : typeof inlineRecord.mime_type === "string"
        ? inlineRecord.mime_type
        : "image/png";

  if (typeof data === "string") {
    const image = createGeminiGeneratedImage(data, mimeType);
    if (image) images.push(image);
  }

  const fileData = record.fileData ?? record.file_data;
  const fileRecord = fileData && typeof fileData === "object" ? (fileData as Record<string, unknown>) : {};
  const fileUri = fileRecord.fileUri ?? fileRecord.file_uri;
  if (typeof fileUri === "string" && fileUri.trim()) {
    images.push({ url: fileUri.trim() });
  }

  return images;
}

function toStringList(value: unknown) {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function extractFlattenedGeminiGeneratedImages(payload: ComflyJson) {
  const dataList = toStringList(payload["candidates[].content.parts[].inlineData.data"]);
  if (dataList.length === 0) return [];

  const mimeList = toStringList(payload["candidates[].content.parts[].inlineData.mimeType"]);
  return dataList.flatMap((data, index) => {
    const image = createGeminiGeneratedImage(data, mimeList[index] ?? mimeList[0] ?? "image/png");
    return image ? [image] : [];
  });
}

function extractRecursiveGeminiGeneratedImages(value: unknown, depth = 0): GeneratedImage[] {
  if (depth > 8 || !value || typeof value !== "object") return [];

  if (Array.isArray(value)) {
    return value.flatMap((item) => extractRecursiveGeminiGeneratedImages(item, depth + 1));
  }

  const record = value as Record<string, unknown>;
  const directImages = extractGeminiImagesFromRecord(record);
  const nestedImages = Object.values(record).flatMap((item) => extractRecursiveGeminiGeneratedImages(item, depth + 1));
  return directImages.concat(nestedImages);
}

function extractGeminiGeneratedImages(payload: ComflyJson) {
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const images: GeneratedImage[] = [];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== "object") continue;
    const content = (candidate as { content?: unknown }).content;
    if (!content || typeof content !== "object") continue;
    const parts = Array.isArray((content as { parts?: unknown }).parts) ? (content as { parts: unknown[] }).parts : [];

    for (const part of parts) {
      if (!part || typeof part !== "object") continue;
      images.push(...extractGeminiImagesFromRecord(part as Record<string, unknown>));
    }
  }

  if (images.length) return uniqueGeneratedImages(images);

  const flattenedImages = extractFlattenedGeminiGeneratedImages(payload);
  if (flattenedImages.length) return uniqueGeneratedImages(flattenedImages);

  const recursiveImages = extractRecursiveGeminiGeneratedImages(payload);
  if (recursiveImages.length) return uniqueGeneratedImages(recursiveImages);

  return extractGeneratedImages(payload);
}

async function generateGeminiImage(input: GenerateImageInput & { runtimeConfig: ApiSettingsRuntimeConfig; imageUrls?: string[] }) {
  const model = input.runtimeConfig.modelId;
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);
  const layout = createImageLayout(input);
  const prompt = promptWithLayoutInstruction(input.prompt, layout);
  const body: ComflyJson = {
    contents: [
      {
        role: "user",
        parts: await createGeminiImageParts(prompt, imageUrls),
      },
    ],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      temperature: 1.0,
      topP: 0.95,
      maxOutputTokens: 8192,
      imageConfig: {
        aspectRatio: layout.aspectRatio,
        imageSize: layout.imageSize,
      },
    },
  };

  if (process.env.NODE_ENV === "development") {
    console.info("[image-debug] gemini image request", {
      model,
      aspectRatio: layout.aspectRatio,
      imageSize: layout.imageSize,
      size: input.size,
      targetWidth: layout.width,
      targetHeight: layout.height,
      promptLength: prompt.length,
      imageUrlsLength: imageUrls.length,
      imageUrlsSummary: imageUrls.map(summarizeImageUrl),
    });
  }

  const payload = await comflyPostAbsolute(
    geminiGenerateContentUrl(input.runtimeConfig, model),
    body,
    createGeminiAuthHeaders(input.runtimeConfig),
    {
      timeoutMs: input.timeoutMs ?? DEFAULT_COMFLY_IMAGE_TIMEOUT_MS,
      runtimeConfig: input.runtimeConfig,
    }
  );

  const images = extractGeminiGeneratedImages(payload);
  if (images.length === 0) {
    console.warn("[image-debug] gemini image response returned no usable image", {
      model,
      payloadKeys: Object.keys(payload).slice(0, 12),
      hasCandidates: Array.isArray(payload.candidates),
    });
    throw new Error("Gemini 上游没有返回可用图片，请检查当前模型、比例和尺寸是否被这个 API 支持。");
  }

  return { images, raw: payload };
}

export async function generateImageWithEdit(input: GenerateImageInput) {
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);

  if (imageUrls.length === 0) {
    return generateImage(input);
  }

  const runtimeConfig = await resolveComflyRuntimeConfig({
    capability: "image",
    model: input.model,
    modelConfigId: input.modelConfigId,
    runtimeConfig: input.runtimeConfig,
  });
  if (isGrsaiNanoBananaRuntimeConfig(runtimeConfig)) {
    if (input.maskDataUrl) {
      throw new Error("GrsAI 图片生成协议暂不支持带 mask 的局部重绘，请切换到支持局部重绘的图片编辑模型。");
    }
    return generateGrsaiNanoBananaImage({ ...input, runtimeConfig, imageUrls });
  }
  if (shouldUseOpenAiChatImagePayload(runtimeConfig, runtimeConfig.modelId) && !input.maskDataUrl) {
    return generateOpenAiChatImage({ ...input, runtimeConfig, imageUrls });
  }
  if (runtimeConfig.protocol === "gemini" && !input.maskDataUrl) {
    return generateGeminiImage({ ...input, runtimeConfig, imageUrls });
  }

  const model = runtimeConfig.modelId;
  const formData = new FormData();
  formData.set("model", model);
  formData.set("prompt", input.prompt);
  formData.set("size", input.size || "1024x1024");
  if (input.quality) {
    formData.set("quality", input.quality);
  }
  formData.set("n", String(input.count || 1));

  const imageFiles = await Promise.all(imageUrls.map((url, index) => imageUrlToBlob(url, index)));
  for (const image of imageFiles) {
    formData.append("image[]", image.blob, image.filename);
  }
  if (input.maskDataUrl) {
    const mask = await imageUrlToBlob(input.maskDataUrl, imageFiles.length);
    formData.append("mask", mask.blob, "mask.png");
  }

  if (process.env.NODE_ENV === "development") {
    console.info("[image-debug] comfly edit request", {
      model,
      size: input.size || "1024x1024",
      quality: input.quality,
      n: input.count || 1,
      promptLength: input.prompt.length,
      promptPreview: input.prompt.slice(0, 300),
      imageUrlsLength: imageUrls.length,
      imageUrlsSummary: imageUrls.map(summarizeImageUrl),
      hasMask: Boolean(input.maskDataUrl),
    });
  }

  const payload = await comflyPostFormData("/v1/images/edits", formData, {
    timeoutMs: input.timeoutMs ?? DEFAULT_COMFLY_IMAGE_TIMEOUT_MS,
    runtimeConfig,
  });

  return { images: extractGeneratedImages(payload), raw: payload };
}

function unwrapCompatImagePayload(payload: ComflyJson): ComflyJson {
  const data = payload.data;
  if (isComflyRecord(data) && ("choices" in data || "data" in data || "result" in data)) {
    return data;
  }

  return payload;
}

function extractImageFromTextValue(value: unknown): GeneratedImage | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;

  const dataMatch = text.match(/data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)/);
  if (dataMatch) {
    return {
      url: `data:${dataMatch[1]};base64,${dataMatch[2].replace(/\s/g, "")}`,
    };
  }

  const markdownMatch = text.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/);
  if (markdownMatch) return { url: markdownMatch[1] };

  if (/^https?:\/\//i.test(text) || text.startsWith("data:image/")) return { url: text };

  return null;
}

function extractChatImageFromPart(value: unknown): GeneratedImage | null {
  if (!isComflyRecord(value)) return null;

  for (const key of ["image_url", "input_image", "image"]) {
    const candidate = value[key];
    if (isComflyRecord(candidate)) {
      const image = extractImageFromTextValue(
        candidate.url ?? candidate.image_url ?? candidate.output_url ?? candidate.data ?? candidate.b64_json ?? candidate.image_base64
      );
      if (image) return image;
    } else {
      const image = extractImageFromTextValue(candidate);
      if (image) return image;
    }
  }

  const base64Image = value.b64_json ?? value.image_base64 ?? value.base64;
  if (typeof base64Image === "string") {
    return { url: `data:image/png;base64,${base64Image.replace(/\s/g, "")}` };
  }

  return extractImageFromTextValue(value.url ?? value.image_url ?? value.output_url ?? value.data ?? value.text ?? value.content);
}

function extractChatGeneratedImages(payload: ComflyJson) {
  const source = unwrapCompatImagePayload(payload);
  const images: GeneratedImage[] = [];
  const choices = Array.isArray(source.choices) ? source.choices : [];

  for (const choice of choices) {
    if (!isComflyRecord(choice)) continue;
    const message = isComflyRecord(choice.message)
      ? choice.message
      : isComflyRecord(choice.delta)
        ? choice.delta
        : {};
    const revisedPrompt = typeof message.revised_prompt === "string" ? message.revised_prompt : undefined;

    for (const key of ["images", "image_urls", "attachments"]) {
      const list = message[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const image = extractChatImageFromPart(item);
        if (image) images.push({ ...image, revisedPrompt });
      }
    }

    const content = message.content;
    if (Array.isArray(content)) {
      for (const item of content) {
        const image = extractChatImageFromPart(item);
        if (image) images.push({ ...image, revisedPrompt });
      }
    } else {
      const image = extractImageFromTextValue(content);
      if (image) images.push({ ...image, revisedPrompt });
    }

    const directImage = extractImageFromTextValue(
      message.url ?? message.image_url ?? message.output_url ?? message.b64_json ?? message.image_base64 ?? message.data
    );
    if (directImage) images.push({ ...directImage, revisedPrompt });
  }

  return images.length ? uniqueGeneratedImages(images) : extractGeneratedImages(source);
}

function collectGrsaiGeneratedImages(value: unknown, seen: Set<unknown>, images: GeneratedImage[], depth = 0) {
  if (depth > 6 || value === null || value === undefined || seen.has(value)) return;
  seen.add(value);

  const directImage = extractImageFromTextValue(value);
  if (directImage) {
    images.push(directImage);
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectGrsaiGeneratedImages(item, seen, images, depth + 1);
    }
    return;
  }

  if (!isComflyRecord(value)) return;

  const partImage = extractChatImageFromPart(value);
  if (partImage) images.push(partImage);

  for (const key of ["results", "images", "outputs", "output", "result", "data"]) {
    collectGrsaiGeneratedImages(value[key], seen, images, depth + 1);
  }
}

function extractGrsaiGeneratedImages(payload: ComflyJson) {
  const images: GeneratedImage[] = [];
  collectGrsaiGeneratedImages(payload, new Set<unknown>(), images);
  return uniqueGeneratedImages(images);
}

function readGrsaiField(payload: ComflyJson, keys: string[]) {
  const sources = [payload, isComflyRecord(payload.data) ? payload.data : undefined];
  for (const source of sources) {
    if (!source) continue;
    for (const key of keys) {
      const value = source[key];
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value)) return String(value);
    }
  }
  return "";
}

function extractGrsaiRequestId(payload: ComflyJson) {
  return readGrsaiField(payload, ["id", "requestId", "request_id", "taskId", "task_id", "jobId", "job_id"]);
}

function extractGrsaiStatus(payload: ComflyJson) {
  return readGrsaiField(payload, ["status", "state", "taskStatus", "task_status"]).toLowerCase();
}

function isGrsaiFailureStatus(status: string) {
  return ["failed", "failure", "error", "cancelled", "canceled"].includes(status);
}

function grsaiResultPath(requestId: string) {
  return `/v1/api/result?id=${encodeURIComponent(requestId)}`;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollGrsaiNanoBananaImage(input: {
  runtimeConfig: ApiSettingsRuntimeConfig;
  requestId: string;
  timeoutMs: number;
}) {
  const deadline = Date.now() + input.timeoutMs;
  let lastPayload: ComflyJson | undefined;

  while (Date.now() < deadline) {
    const remainingMs = Math.max(1, deadline - Date.now());
    await delay(Math.min(GRSAI_NANO_BANANA_POLL_INTERVAL_MS, remainingMs));

    const payload = await comflyGet(grsaiResultPath(input.requestId), {
      timeoutMs: Math.max(1, deadline - Date.now()),
      runtimeConfig: input.runtimeConfig,
    });
    lastPayload = payload;

    const images = extractGrsaiGeneratedImages(payload);
    if (images.length > 0) return { images, raw: payload };

    const status = extractGrsaiStatus(payload);
    if (isGrsaiFailureStatus(status)) {
      throw new Error(extractErrorMessage(payload));
    }
  }

  if (lastPayload && process.env.NODE_ENV === "development") {
    console.warn("[image-debug] grsai nano banana polling timed out", {
      requestId: input.requestId,
      status: extractGrsaiStatus(lastPayload),
      payloadKeys: Object.keys(lastPayload).slice(0, 12),
    });
  }

  throw new ComflyRequestTimeoutError({ path: grsaiResultPath(input.requestId), timeoutMs: input.timeoutMs });
}

async function generateGrsaiNanoBananaImage(input: GenerateImageInput & { runtimeConfig: ApiSettingsRuntimeConfig; imageUrls?: string[] }) {
  const model = input.runtimeConfig.modelId;
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);
  const layout = createImageLayout(input);
  const body = createGrsaiImageGenerateBody({
    model,
    prompt: input.prompt,
    imageUrls,
    layout,
  });

  if (process.env.NODE_ENV === "development") {
    console.info("[image-debug] grsai image generate request", {
      model,
      payloadKind: isGrsaiGptImageModel(model) ? "gpt_image" : "banana",
      aspectRatio: body.aspectRatio,
      imageSize: body.imageSize,
      size: input.size,
      promptLength: input.prompt.length,
      imageUrlsLength: imageUrls.length,
      imageUrlsSummary: imageUrls.map(summarizeImageUrl),
    });
  }

  const timeoutMs = input.timeoutMs ?? DEFAULT_COMFLY_IMAGE_TIMEOUT_MS;
  const payload = await comflyPost("/v1/api/generate", body, {
    timeoutMs,
    runtimeConfig: input.runtimeConfig,
  });
  const images = extractGrsaiGeneratedImages(payload);
  if (images.length > 0) return { images, raw: payload };

  const requestId = extractGrsaiRequestId(payload);
  if (!requestId) {
    throw new Error("GrsAI 图片生成上游没有返回图片或任务 ID，请检查当前模型、比例和规格是否被这个 API 支持。");
  }

  return pollGrsaiNanoBananaImage({
    runtimeConfig: input.runtimeConfig,
    requestId,
    timeoutMs,
  });
}

/**
 * Generate image via /v1/chat/completions using multimodal messages.
 *
 * This is the reliable path for image generation WITH reference images.
 * The /v1/images/generations endpoint historically ignores image_urls/referenced_images,
 * but /v1/chat/completions correctly processes multimodal content with image_url parts.
 */
async function generateOpenAiChatImage(input: GenerateImageWithChatInput & { runtimeConfig: ApiSettingsRuntimeConfig; imageUrls?: string[] }) {
  const runtimeConfig = input.runtimeConfig;
  const model = runtimeConfig.modelId;
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);
  const useOpenAiCompatibleGeminiConfig = runtimeConfig.protocol === "gemini" && shouldUseOpenAiChatImagePayload(runtimeConfig, model);
  const upstreamImageUrls = useOpenAiCompatibleGeminiConfig
    ? await Promise.all(imageUrls.map((imageUrl, index) => imageUrlToDataUrl(imageUrl, index)))
    : imageUrls;
  const layout = createImageLayout(input);
  const prompt = useOpenAiCompatibleGeminiConfig ? input.prompt.trim() : promptWithLayoutInstruction(input.prompt, layout);

  const content: ComflyJson[] = [{ type: "text", text: prompt }];

  for (const imageUrl of upstreamImageUrls) {
    content.push({
      type: "image_url",
      image_url: { url: imageUrl },
    });
  }

  const body: ComflyJson = {
    model,
    messages: [
      {
        role: "user",
        content,
      },
    ],
  };

  if (useOpenAiCompatibleGeminiConfig) {
    applyOpenAiCompatibleGeminiImageConfig(body, layout);
  } else {
    applyImageQualityPayloadField(body, input.quality);
    body.n = input.count || 1;
    applyImageLayoutPayloadFields(body, layout);
  }

  if (process.env.NODE_ENV === "development") {
    console.info("[image-debug] comfly chat request", {
      model,
      openAiCompatibleGemini: useOpenAiCompatibleGeminiConfig,
      messagesContentTypes: content.map((c) => c.type),
      promptLength: prompt.length,
      promptPreview: prompt.slice(0, 300),
      imageUrlsLength: upstreamImageUrls.length,
      imageUrlsSummary: upstreamImageUrls.map(summarizeImageUrl),
      size: body.size,
      aspectRatio: layout.aspectRatio,
      imageSize: layout.imageSize,
      targetWidth: layout.width,
      targetHeight: layout.height,
      quality: input.quality,
    });
  }

  const payload = await comflyPost("/v1/chat/completions", body, {
    timeoutMs: input.timeoutMs ?? DEFAULT_COMFLY_IMAGE_TIMEOUT_MS,
    runtimeConfig,
  });

  return { images: extractChatGeneratedImages(payload), raw: payload };
}

export async function generateImageWithChat(input: GenerateImageWithChatInput) {
  const runtimeConfig = await resolveComflyRuntimeConfig({
    capability: "image",
    model: input.model,
    modelConfigId: input.modelConfigId,
    runtimeConfig: input.runtimeConfig,
  });
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);
  if (isGrsaiNanoBananaRuntimeConfig(runtimeConfig)) {
    return generateGrsaiNanoBananaImage({ ...input, runtimeConfig, imageUrls });
  }
  if (shouldUseOpenAiChatImagePayload(runtimeConfig, runtimeConfig.modelId)) {
    return generateOpenAiChatImage({ ...input, runtimeConfig, imageUrls });
  }
  if (runtimeConfig.protocol === "gemini") {
    return generateGeminiImage({ ...input, runtimeConfig, imageUrls });
  }

  return generateOpenAiChatImage({ ...input, runtimeConfig, imageUrls });
}

export async function generateImage(input: GenerateImageInput) {
  const runtimeConfig = await resolveComflyRuntimeConfig({
    capability: "image",
    model: input.model,
    modelConfigId: input.modelConfigId,
    runtimeConfig: input.runtimeConfig,
  });
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);
  if (isGrsaiNanoBananaRuntimeConfig(runtimeConfig)) {
    return generateGrsaiNanoBananaImage({ ...input, runtimeConfig, imageUrls });
  }
  if (shouldUseOpenAiChatImagePayload(runtimeConfig, runtimeConfig.modelId)) {
    return generateOpenAiChatImage({ ...input, runtimeConfig, imageUrls });
  }
  if (runtimeConfig.protocol === "gemini") {
    return generateGeminiImage({ ...input, runtimeConfig, imageUrls });
  }

  const body: ComflyJson = {
    model: runtimeConfig.modelId,
    prompt: input.prompt,
    size: input.size || "1:1",
    n: input.count || 1,
  };
  applyImageQualityPayloadField(body, input.quality);

  if (imageUrls.length) {
    body.image_urls = imageUrls;
  }

  if (process.env.NODE_ENV === "development") {
    console.info("[image-debug] comfly request", {
      model: body.model,
      size: body.size,
      quality: body.quality,
      n: body.n,
      promptLength: input.prompt.length,
      promptPreview: input.prompt.slice(0, 300),
      image_urls_length: imageUrls.length,
      image_urls_summary: imageUrls.map(summarizeImageUrl),
    });
  }

  const payload = await comflyPostWithNodeRequest("/v1/images/generations", body, {
    timeoutMs: input.timeoutMs ?? DEFAULT_COMFLY_IMAGE_TIMEOUT_MS,
    runtimeConfig,
  });

  return { images: extractGeneratedImages(payload), raw: payload };
}

export function getDefaultComflyImageTimeoutMs() {
  return DEFAULT_COMFLY_IMAGE_TIMEOUT_MS;
}

export async function runReasoning(input: ReasoningInput) {
  const runtimeConfig = await resolveComflyRuntimeConfig({
    capability: "chat",
    model: input.model,
    modelConfigId: input.modelConfigId,
    providerId: input.providerId,
    runtimeConfig: input.runtimeConfig,
  });
  const messages =
    input.messages && input.messages.length > 0
      ? input.messages
      : [{ role: "user" as const, content: input.prompt || "" }];

  const body: ComflyJson = {
    model: runtimeConfig.modelId,
    messages,
  };
  applyReasoningTokenLimit(body, runtimeConfig.modelId);

  const payload = await comflyPost("/v1/chat/completions", body, { timeoutMs: input.timeoutMs, runtimeConfig });

  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const firstChoice = choices[0];
  const message =
    firstChoice && typeof firstChoice === "object" && "message" in firstChoice
      ? (firstChoice as { message?: { content?: unknown } }).message
      : undefined;
  let content = "";
  let parsePath = "choices[0].message.content:missing";
  if (typeof message?.content === "string") {
    content = repairMojibake(message.content);
    parsePath = "choices[0].message.content:string";
  } else if (Array.isArray(message?.content)) {
    const textParts = message.content.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const block = item as { type?: unknown; text?: unknown };
      if (typeof block.text === "string") return [block.text];
      return [];
    });
    content = repairMojibake(textParts.join("\n").trim());
    parsePath = "choices[0].message.content:array";
  }

  return { content, raw: payload, parsePath };
}
