import { NextRequest, NextResponse } from "next/server";
import { ComflyApiError, runReasoning } from "@/lib/comfly";
import { resolveApiSettingsRuntimeConfig, toApiSettingsRuntimeDiagnostics, type ApiSettingsRuntimeSource } from "@/lib/api-settings-resolver";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";

const MULTI_ANGLE_PROMPT_TASK = "multi_angle_prompt" as const;

type ReasonTask = typeof MULTI_ANGLE_PROMPT_TASK;

type ReasonErrorSource = "request" | "mock" | "prompt_file" | "upstream" | "response_parse" | "internal";
type ReasonErrorCode =
  | "invalid_request"
  | "mock_disabled"
  | "prompt_file_unavailable"
  | "invalid_image_input"
  | "image_too_large"
  | "model_not_available"
  | "vision_not_supported"
  | "upstream_quota_exceeded"
  | "upstream_response_parse_failed"
  | "upstream_request_failed"
  | "empty_reasoning_result"
  | "invalid_response"
  | "internal_error";

type ReasonApiErrorPayload = {
  code: ReasonErrorCode;
  message: string;
  source: ReasonErrorSource;
  retryable: boolean;
};

type ReasonFailure = {
  ok: false;
  error: ReasonApiErrorPayload;
  errorMessage: string;
};

type ReasonSuccess = {
  ok: true;
  text: string;
  content: string;
  source: "mock" | "comfly";
};

type ReasonDebugDiagnostics = {
  requestId: string;
  task: ReasonTask | null;
  requestedModel: string | null;
  resolvedModel: string | null;
  hasImages: boolean;
  imageCount: number;
  imageInputKind: "url" | "data_url" | "base64" | "unknown";
  normalizedImageInputKind: "url" | "data_url" | "base64" | "unknown";
  promptLength: number;
  upstreamStatus?: number;
  upstreamErrorCode?: string;
  upstreamErrorSummary?: string;
  responseParsingPath?: string;
  apiSettingsSource?: ApiSettingsRuntimeSource;
  resolvedModelId?: string;
  modelConfigId?: string;
};

class ReasonRouteError extends Error {
  status: number;
  code: ReasonErrorCode;
  source: ReasonErrorSource;
  retryable: boolean;
  diagnostics?: Partial<ReasonDebugDiagnostics>;

  constructor(
    status: number,
    code: ReasonErrorCode,
    source: ReasonErrorSource,
    message: string,
    retryable = false,
    diagnostics?: Partial<ReasonDebugDiagnostics>
  ) {
    super(message);
    this.name = "ReasonRouteError";
    this.status = status;
    this.code = code;
    this.source = source;
    this.retryable = retryable;
    this.diagnostics = diagnostics;
  }
}

const MAX_REASON_IMAGE_BYTES = 8 * 1024 * 1024;
const VISION_MODEL_ALLOWLIST = new Set(["gpt-5.5", "gpt-5.4", "gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini"]);

async function getReverseImagePrompt() {
  const promptPath =
    process.env.MINFLOW_REVERSE_IMAGE_PROMPT_PATH ||
    join(process.cwd(), "tishici", "\u56fe\u7247\u53cd\u63a8\u63d0\u793a\u8bcd.txt");

  return readFile(promptPath, "utf8");
}

function isDevEnvironment() {
  return process.env.NODE_ENV !== "production";
}

function isMockEnvEnabled() {
  return process.env.MINFLOW_WORKFLOW_AGENT_MOCK_AI === "true";
}

function createRequestId() {
  return `reason_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function logReasonEvent(level: "log" | "warn" | "error", event: string, details: Record<string, unknown>) {
  if (!isDevEnvironment()) return;
  console[level]("[ai/reason]", { event, ...details });
}

function toReasonFailure(error: unknown): { status: number; payload: ReasonFailure; diagnostics?: Partial<ReasonDebugDiagnostics> } {
  if (error instanceof ReasonRouteError) {
    return {
      status: error.status,
      payload: {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          source: error.source,
          retryable: error.retryable,
        },
        errorMessage: `${error.code}: ${error.message} (${error.source}, ${error.retryable ? "retryable" : "non-retryable"})`,
      },
      diagnostics: error.diagnostics,
    };
  }

  return {
    status: 500,
    payload: {
      ok: false,
      error: {
        code: "internal_error",
        message: "Reasoning request failed.",
        source: "internal",
        retryable: false,
      },
      errorMessage: "internal_error: Reasoning request failed. (internal, non-retryable)",
    },
  };
}

function buildRetryableHint(message: string) {
  return /timeout|temporar|rate limit|429|502|503|504|overloaded|network/i.test(message);
}

function buildMockReasoningText(task: ReasonTask | undefined) {
  if (task === MULTI_ANGLE_PROMPT_TASK) {
    return JSON.stringify({
      finalPrompt:
        "Render the same coherent scene from the selected camera position with consistent identity, geometry, perspective, parallax, lighting, and newly visible surfaces.",
    });
  }
  return "A cinematic premium technology poster prompt with soft lighting, refined composition, futuristic product focus, elegant typography space, and high-end visual atmosphere.";
}

function normalizeReasonTask(value: unknown): ReasonTask | undefined {
  return value === MULTI_ANGLE_PROMPT_TASK ? value : undefined;
}

function isMultiAnglePromptTask(task: ReasonTask | undefined) {
  return task === MULTI_ANGLE_PROMPT_TASK;
}

function shouldUseMock(body: Record<string, unknown>) {
  if (isMockEnvEnabled()) return true;
  return isDevEnvironment() && body.mock === true;
}

function detectImageInputKind(value: string): "url" | "data_url" | "base64" | "unknown" {
  const trimmed = value.trim();
  if (!trimmed) return "unknown";
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) return "data_url";
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) return "url";
  if (/^[A-Za-z0-9+/=\r\n]+$/.test(trimmed) && trimmed.length > 256) return "base64";
  return "unknown";
}

function estimateBase64Size(base64: string) {
  const normalized = base64.replace(/\s+/g, "");
  const padding = normalized.endsWith("==") ? 2 : normalized.endsWith("=") ? 1 : 0;
  return Math.floor((normalized.length * 3) / 4) - padding;
}

function sanitizeUpstreamMessage(message: string) {
  return message
    .replace(/https?:\/\/[^\s"']+/gi, "https://***")
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/gi, "data:image/***;base64,***")
    .replace(/traceid[:\s]+[a-z0-9_-]+/gi, "traceid:***")
    .trim();
}

function resolveVisionReasoningModel(requestedModel: string | undefined) {
  const normalized = requestedModel?.trim();
  if (normalized && VISION_MODEL_ALLOWLIST.has(normalized)) {
    return normalized;
  }

  return undefined;
}

function resolveReasoningModel(args: {
  requestedModel?: string;
  hasImages: boolean;
  task?: ReasonTask;
}) {
  if (isMultiAnglePromptTask(args.task)) {
    return args.requestedModel?.trim() || undefined;
  }
  if (!args.hasImages) {
    return args.requestedModel?.trim() || undefined;
  }
  return resolveVisionReasoningModel(args.requestedModel);
}

async function fetchImageAsDataUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new ReasonRouteError(400, "invalid_image_input", "request", "Image URL could not be fetched for reasoning.");
  }

  const contentType = response.headers.get("content-type")?.trim() || "";
  if (!contentType.startsWith("image/")) {
    throw new ReasonRouteError(400, "invalid_image_input", "request", "Image input must be a valid image.");
  }

  const arrayBuffer = await response.arrayBuffer();
  const byteLength = arrayBuffer.byteLength;
  if (byteLength > MAX_REASON_IMAGE_BYTES) {
    throw new ReasonRouteError(400, "image_too_large", "request", "Image input is too large for visual reasoning.");
  }

  const base64 = Buffer.from(arrayBuffer).toString("base64");
  return `data:${contentType};base64,${base64}`;
}

async function normalizeReasonImageInput(input: string, request: NextRequest) {
  const kind = detectImageInputKind(input);

  if (kind === "data_url") {
    const separatorIndex = input.indexOf(",");
    const base64 = separatorIndex >= 0 ? input.slice(separatorIndex + 1) : "";
    if (!base64) {
      throw new ReasonRouteError(400, "invalid_image_input", "request", "Image input must contain valid base64 data.");
    }
    if (estimateBase64Size(base64) > MAX_REASON_IMAGE_BYTES) {
      throw new ReasonRouteError(400, "image_too_large", "request", "Image input is too large for visual reasoning.");
    }
    return { url: input, inputKind: kind, normalizedKind: "data_url" as const };
  }

  if (kind === "base64") {
    if (estimateBase64Size(input) > MAX_REASON_IMAGE_BYTES) {
      throw new ReasonRouteError(400, "image_too_large", "request", "Image input is too large for visual reasoning.");
    }
    return {
      url: `data:image/png;base64,${input.replace(/\s+/g, "")}`,
      inputKind: kind,
      normalizedKind: "data_url" as const,
    };
  }

  if (kind === "url") {
    const absoluteUrl = input.startsWith("/") ? new URL(input, request.nextUrl.origin).toString() : input;
    return {
      url: await fetchImageAsDataUrl(absoluteUrl),
      inputKind: kind,
      normalizedKind: "data_url" as const,
    };
  }

  throw new ReasonRouteError(400, "invalid_image_input", "request", "Image input format is not supported.");
}

function buildRequestLog(details: ReasonDebugDiagnostics) {
  return {
    requestId: details.requestId,
    task: details.task,
    model: details.resolvedModel,
    apiSettingsSource: details.apiSettingsSource,
    resolvedModelId: details.resolvedModelId,
    modelConfigId: details.modelConfigId,
    hasImages: details.hasImages,
    imageCount: details.imageCount,
    imageInputKind: details.imageInputKind,
    promptLength: details.promptLength,
    upstreamStatus: details.upstreamStatus,
    upstreamErrorCode: details.upstreamErrorCode,
    upstreamErrorSummary: details.upstreamErrorSummary,
    responseParsingPath: details.responseParsingPath,
  };
}

function mapUpstreamError(error: unknown, diagnostics: Partial<ReasonDebugDiagnostics>) {
  if (error instanceof ComflyApiError) {
    const message = sanitizeUpstreamMessage(error.message);
    const lowered = message.toLowerCase();

    if (lowered.includes("does not represent a valid image") || lowered.includes("invalid image")) {
      return new ReasonRouteError(
        400,
        "invalid_image_input",
        "upstream",
        "The reasoning provider rejected the image input.",
        false,
        {
          ...diagnostics,
          upstreamStatus: error.status,
          upstreamErrorCode: error.code || error.type,
          upstreamErrorSummary: message,
        }
      );
    }

    if (lowered.includes("failed to download image")) {
      return new ReasonRouteError(
        400,
        "invalid_image_input",
        "upstream",
        "The reasoning provider could not access the image input.",
        false,
        {
          ...diagnostics,
          upstreamStatus: error.status,
          upstreamErrorCode: error.code || error.type,
          upstreamErrorSummary: message,
        }
      );
    }

    if (lowered.includes("quota") || lowered.includes("insufficient_quota") || lowered.includes("billing")) {
      return new ReasonRouteError(429, "upstream_quota_exceeded", "upstream", "The reasoning provider quota is exhausted.", false, {
        ...diagnostics,
        upstreamStatus: error.status,
        upstreamErrorCode: error.code || error.type,
        upstreamErrorSummary: message,
      });
    }

    if (lowered.includes("model") && (lowered.includes("not found") || lowered.includes("does not exist"))) {
      return new ReasonRouteError(400, "model_not_available", "upstream", "The requested reasoning model is not available.", false, {
        ...diagnostics,
        upstreamStatus: error.status,
        upstreamErrorCode: error.code || error.type,
        upstreamErrorSummary: message,
      });
    }

    if (lowered.includes("vision") || lowered.includes("image input") && lowered.includes("not supported")) {
      return new ReasonRouteError(400, "vision_not_supported", "upstream", "The requested reasoning model does not support visual input.", false, {
        ...diagnostics,
        upstreamStatus: error.status,
        upstreamErrorCode: error.code || error.type,
        upstreamErrorSummary: message,
      });
    }

    return new ReasonRouteError(502, "upstream_request_failed", "upstream", "Reasoning provider request failed.", buildRetryableHint(message), {
      ...diagnostics,
      upstreamStatus: error.status,
      upstreamErrorCode: error.code || error.type,
      upstreamErrorSummary: message,
    });
  }

  const message = sanitizeUpstreamMessage(error instanceof Error ? error.message : "Reasoning provider request failed.");
  return new ReasonRouteError(502, "upstream_request_failed", "upstream", "Reasoning provider request failed.", buildRetryableHint(message), {
    ...diagnostics,
    upstreamErrorSummary: message,
  });
}

export async function GET() {
  try {
    const resolved = await resolveApiSettingsRuntimeConfig({ capability: "chat", allowEnvFallback: true });
    if (!resolved.ok) {
      throw new Error(resolved.message);
    }
    return NextResponse.json({
      ok: true,
      model: resolved.modelId,
      apiSettingsSource: resolved.source,
      mockEnabled: isDevEnvironment() && isMockEnvEnabled(),
    });
  } catch (error) {
    const failure = toReasonFailure(
      new ReasonRouteError(500, "internal_error", "internal", error instanceof Error ? error.message : "Comfly is not configured")
    );
    return NextResponse.json(failure.payload, { status: failure.status });
  }
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;

  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    const failure = toReasonFailure(
      new ReasonRouteError(400, "invalid_request", "request", "Request body must be valid JSON.")
    );
    return NextResponse.json(failure.payload, { status: failure.status });
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const task = normalizeReasonTask(body.task);
  const imageUrl = typeof body.imageUrl === "string" ? body.imageUrl : "";
  const imageUrls: string[] = Array.isArray(body.imageUrls)
    ? body.imageUrls.filter((url: unknown): url is string => typeof url === "string" && url.length > 0)
    : imageUrl
      ? [imageUrl]
      : [];
  const model = typeof body.model === "string" && body.model.trim() ? body.model.trim() : undefined;
  const providerId = typeof body.providerId === "string" && body.providerId.trim() ? body.providerId.trim() : undefined;
  const modelConfigId = typeof body.modelConfigId === "string" && body.modelConfigId.trim() ? body.modelConfigId.trim() : undefined;
  const messages = Array.isArray(body.messages) ? body.messages : undefined;
  const debugRequested = body.debug === true;
  const requestId = createRequestId();
  const baseDiagnostics: ReasonDebugDiagnostics = {
    requestId,
    task: task ?? null,
    requestedModel: model ?? null,
    resolvedModel: null,
    hasImages: imageUrls.length > 0,
    imageCount: imageUrls.length,
    imageInputKind: imageUrls[0] ? detectImageInputKind(imageUrls[0]) : "unknown",
    normalizedImageInputKind: imageUrls[0] ? detectImageInputKind(imageUrls[0]) : "unknown",
    promptLength: prompt.length,
  };

  try {
    if (!prompt && imageUrls.length === 0 && (!messages || messages.length === 0)) {
      throw new ReasonRouteError(
        400,
        "invalid_request",
        "request",
        "Prompt, imageUrl, imageUrls, or messages are required.",
        false,
        baseDiagnostics
      );
    }

    if (isMultiAnglePromptTask(task) && (!prompt || imageUrls.length === 0)) {
      throw new ReasonRouteError(
        400,
        "invalid_request",
        "request",
        "Multi-angle prompt generation requires both a prompt and a source image.",
        false,
        baseDiagnostics
      );
    }

    if (shouldUseMock(body)) {
      logReasonEvent("log", "mock_success", buildRequestLog(baseDiagnostics));
      const text = buildMockReasoningText(task);
      const success: ReasonSuccess = {
        ok: true,
        text,
        content: text,
        source: "mock",
      };
      return NextResponse.json(
        debugRequested && isDevEnvironment()
          ? {
              ...success,
              diagnostics: baseDiagnostics,
            }
          : success
      );
    }

    let reverseImagePrompt = "";
    if (imageUrls.length > 0 && !isMultiAnglePromptTask(task)) {
      try {
        reverseImagePrompt = await getReverseImagePrompt();
      } catch {
        throw new ReasonRouteError(
          500,
          "prompt_file_unavailable",
          "prompt_file",
          "Reverse image prompt template is unavailable.",
          false,
          baseDiagnostics
        );
      }
    }

    const imagePrompt = isMultiAnglePromptTask(task)
      ? prompt
      : prompt
        ? `${reverseImagePrompt}\n\n${prompt}`
        : reverseImagePrompt;
    const normalizedImages = await Promise.all(imageUrls.map((url) => normalizeReasonImageInput(url, request)));
    const requestedModelForResolver = model
      ? resolveReasoningModel({
          requestedModel: model,
          hasImages: normalizedImages.length > 0,
          task,
        })
      : undefined;
    const runtimeConfig = await resolveApiSettingsRuntimeConfig({
      capability: "chat",
      providerId,
      modelConfigId,
      requestedModelId: requestedModelForResolver,
      allowEnvFallback: true,
    });
    if (!runtimeConfig.ok) {
      throw new ReasonRouteError(500, "internal_error", "internal", runtimeConfig.message, false, baseDiagnostics);
    }
    const resolvedModel = runtimeConfig.modelId;
    const diagnostics: ReasonDebugDiagnostics = {
      ...baseDiagnostics,
      resolvedModel: resolvedModel ?? null,
      ...toApiSettingsRuntimeDiagnostics(runtimeConfig),
      normalizedImageInputKind: normalizedImages[0]?.normalizedKind ?? baseDiagnostics.normalizedImageInputKind,
    };

    let result: Awaited<ReturnType<typeof runReasoning>>;
    try {
      result = await runReasoning({
        prompt,
        model: resolvedModel,
        modelConfigId: runtimeConfig.modelConfigId,
        runtimeConfig,
        messages:
          (!isMultiAnglePromptTask(task) ? messages : undefined) ||
          (normalizedImages.length > 0
            ? [
                {
                  role: "user",
                  content: [
                    {
                      type: "text",
                      text: imagePrompt,
                    },
                    ...normalizedImages.map((image) => ({
                      type: "image_url" as const,
                      image_url: {
                        url: image.url,
                      },
                    })),
                  ],
                },
              ]
            : undefined),
      });
    } catch (error) {
      throw mapUpstreamError(error, diagnostics);
    }

    const text = typeof result.content === "string" ? result.content.trim() : "";
    if (!text) {
      throw new ReasonRouteError(
        502,
        "upstream_response_parse_failed",
        "response_parse",
        "Reasoning provider returned no usable text.",
        true,
        {
          ...diagnostics,
          responseParsingPath: result.parsePath,
        }
      );
    }

    logReasonEvent("log", "request_success", buildRequestLog({
      ...diagnostics,
      responseParsingPath: result.parsePath,
    }));

    const successPayload: ReasonSuccess & { diagnostics?: ReasonDebugDiagnostics } = {
      ok: true,
      text,
      content: text,
      source: "comfly" as const,
      ...(debugRequested && isDevEnvironment()
        ? {
            diagnostics: {
              ...diagnostics,
              responseParsingPath: result.parsePath,
            },
          }
        : {}),
    };
    return NextResponse.json(successPayload);
  } catch (error) {
    const failure = toReasonFailure(error);
    const diagnostics = {
      ...baseDiagnostics,
      ...(failure.diagnostics ?? {}),
    } satisfies ReasonDebugDiagnostics;
    logReasonEvent("error", "request_failed", buildRequestLog({
      ...diagnostics,
      upstreamStatus: failure.diagnostics?.upstreamStatus,
      upstreamErrorCode: failure.diagnostics?.upstreamErrorCode,
      upstreamErrorSummary: failure.diagnostics?.upstreamErrorSummary,
      responseParsingPath: failure.diagnostics?.responseParsingPath,
    }));
    const responseBody =
      debugRequested && isDevEnvironment()
        ? {
            ...failure.payload,
            diagnostics,
          }
        : failure.payload;
    return NextResponse.json(responseBody, { status: failure.status });
  }
}
