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

type ComflyProviderConfig = Pick<ApiSettingsRuntimeConfig, "baseUrl" | "apiKey">;
export type ComflyRuntimeConfig = ApiSettingsRuntimeConfig;
type ComflyRequestOptions = {
  timeoutMs?: number;
  runtimeConfig?: ComflyProviderConfig;
};

async function resolveComflyRuntimeConfig(input: {
  capability: ApiSettingsTab;
  model?: string;
  modelConfigId?: string;
  runtimeConfig?: ApiSettingsRuntimeConfig;
}) {
  if (input.runtimeConfig) return input.runtimeConfig;

  const resolved = await resolveApiSettingsRuntimeConfig({
    capability: input.capability,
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
      b64_json?: unknown;
      revised_prompt?: unknown;
    };

    const revisedPrompt =
      typeof image.revised_prompt === "string" ? image.revised_prompt : undefined;

    if (typeof image.url === "string") {
      return [{ url: image.url, revisedPrompt }];
    }

    if (typeof image.b64_json === "string") {
      return [{ url: `data:image/png;base64,${image.b64_json}`, revisedPrompt }];
    }

    return [];
  });

  return images;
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
  const model = runtimeConfig.modelId;
  const formData = new FormData();
  formData.set("model", model);
  formData.set("prompt", input.prompt);
  formData.set("size", input.size || "1024x1024");
  formData.set("quality", input.quality || "high");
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
      quality: input.quality || "high",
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

/**
 * Generate image via /v1/chat/completions using multimodal messages.
 *
 * This is the reliable path for image generation WITH reference images.
 * The /v1/images/generations endpoint historically ignores image_urls/referenced_images,
 * but /v1/chat/completions correctly processes multimodal content with image_url parts.
 */
export async function generateImageWithChat(input: GenerateImageWithChatInput) {
  const runtimeConfig = await resolveComflyRuntimeConfig({
    capability: "image",
    model: input.model,
    modelConfigId: input.modelConfigId,
    runtimeConfig: input.runtimeConfig,
  });
  const model = runtimeConfig.modelId;
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);

  const content: ComflyJson[] = [{ type: "text", text: input.prompt }];

  for (const imageUrl of imageUrls) {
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
    quality: input.quality || "high",
    n: input.count || 1,
  };

  if (input.size) {
    body.size = input.size;
  }

  if (process.env.NODE_ENV === "development") {
    console.info("[image-debug] comfly chat request", {
      model,
      messagesContentTypes: content.map((c) => c.type),
      promptLength: input.prompt.length,
      promptPreview: input.prompt.slice(0, 300),
      imageUrlsLength: imageUrls.length,
      imageUrlsSummary: imageUrls.map(summarizeImageUrl),
      hasSize: Boolean(input.size),
      quality: input.quality,
    });
  }

  const payload = await comflyPost("/v1/chat/completions", body, {
    timeoutMs: input.timeoutMs ?? DEFAULT_COMFLY_IMAGE_TIMEOUT_MS,
    runtimeConfig,
  });

  const images: GeneratedImage[] = [];
  const choices = Array.isArray(payload.choices) ? payload.choices : [];

  for (const choice of choices) {
    if (!choice || typeof choice !== "object") continue;
    const message = choice.message as ComflyJson | undefined;
    if (!message || typeof message !== "object") continue;
    const messageContent = message.content;
    const revisedContent = message.revised_prompt as string | undefined;

    // Try data URL from content
    if (typeof messageContent === "string") {
      const dataUrlMatch = messageContent.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\r\n]+/);
      if (dataUrlMatch) {
        images.push({ url: dataUrlMatch[0], revisedPrompt: revisedContent });
        continue;
      }
    }

    // Try image_url from content array
    if (Array.isArray(messageContent)) {
      for (const item of messageContent) {
        if (typeof item === "object" && item?.type === "image_url" && typeof item?.image_url?.url === "string") {
          images.push({ url: item.image_url.url, revisedPrompt: revisedContent });
        }
      }
    }

    // Try b64_json
    const messageImage = message as { b64_json?: unknown };
    if (typeof messageImage.b64_json === "string") {
      images.push({ url: `data:image/png;base64,${messageImage.b64_json}`, revisedPrompt: revisedContent });
    }
  }

  if (images.length === 0) {
    // Fallback: parse direct response data
    const data = Array.isArray(payload.data) ? payload.data : [];
    for (const item of data) {
      if (typeof item?.url === "string") {
        images.push({ url: item.url });
      } else if (typeof item?.b64_json === "string") {
        images.push({ url: `data:image/png;base64,${item.b64_json}` });
      }
    }
  }

  return { images, raw: payload };
}

export async function generateImage(input: GenerateImageInput) {
  const runtimeConfig = await resolveComflyRuntimeConfig({
    capability: "image",
    model: input.model,
    modelConfigId: input.modelConfigId,
    runtimeConfig: input.runtimeConfig,
  });
  const imageUrls = prepareComflyImageUrlsForRequest(input.imageUrls);
  const body: ComflyJson = {
    model: runtimeConfig.modelId,
    prompt: input.prompt,
    size: input.size || "1:1",
    quality: input.quality || "high",
    n: input.count || 1,
  };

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
    runtimeConfig: input.runtimeConfig,
  });
  const messages =
    input.messages && input.messages.length > 0
      ? input.messages
      : [{ role: "user" as const, content: input.prompt || "" }];

  const payload = await comflyPost("/v1/chat/completions", {
    model: runtimeConfig.modelId,
    messages,
  }, { timeoutMs: input.timeoutMs, runtimeConfig });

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
