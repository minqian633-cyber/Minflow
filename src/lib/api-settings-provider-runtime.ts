import type { ApiSettingsProvider, ApiSettingsProviderProtocol } from "./api-settings-providers";
import {
  createEmptyApiSettingsProviderCredential,
  isApiSettingsSavedCredentialValue,
  type ApiSettingsProviderCredential,
} from "./api-settings-credentials";
import { normalizeApiSettingsBaseUrl, readApiSettingsFile } from "./api-settings-store";

export type ApiSettingsProviderModelFetchResult = {
  ok: boolean;
  status: number;
  protocol: ApiSettingsProviderProtocol;
  message: string;
  total: number;
  image_models: string[];
  chat_models: string[];
  video_models: string[];
  all: string[];
};

const PROVIDER_REQUEST_TIMEOUT_MS = 18_000;
const VOLCENGINE_DEFAULT_VIDEO_MODELS = ["seedance-2-0-pro-250528", "seedance-2-0-lite-t2v-250428"];
const JIMENG_DEFAULT_IMAGE_MODELS = ["5.0", "4.6", "4.5", "4.1", "4.0"];
const JIMENG_DEFAULT_VIDEO_MODELS = ["seedance2.0fast_vip", "seedance2.0_vip"];

function stripAuthScheme(value: string, scheme = "Bearer") {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed.replace(new RegExp(`^${scheme}\\s+`, "i"), "").trim();
}

function bearerAuthValue(value: string) {
  const token = stripAuthScheme(value);
  return token ? `Bearer ${token}` : "";
}

function safeProviderProtocol(value: unknown): ApiSettingsProviderProtocol {
  if (
    value === "gemini" ||
    value === "grsai_nano_banana" ||
    value === "apimart" ||
    value === "runninghub" ||
    value === "volcengine" ||
    value === "jimeng"
  ) {
    return value;
  }
  return "openai";
}

function uniqueSorted(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

function classifyUpstreamModel(modelId: string): "image" | "chat" | "video" {
  const id = modelId.toLowerCase();
  const videoKeys = ["veo", "sora", "wan2", "wanx", "seedance", "kling", "hailuo", "video", "t2v-", "i2v-", "s2v"];
  if (videoKeys.some((key) => id.includes(key))) return "video";

  const imageKeys = [
    "banana",
    "image",
    "dalle",
    "dall-e",
    "imagen",
    "flux",
    "stable",
    "sdxl",
    "midjourney",
    "nano-banana",
    "ideogram",
    "z-image",
    "qwen-image",
    "klein",
    "seedream",
    "text-to-image",
    "image-to-image",
  ];
  if (imageKeys.some((key) => id.includes(key))) return "image";

  return "chat";
}

function parseUpstreamModels(raw: unknown, protocol: ApiSettingsProviderProtocol) {
  const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const data = Array.isArray(source.data)
    ? source.data
    : Array.isArray(source.models)
      ? source.models
      : Array.isArray(source.list)
        ? source.list
        : [];
  const all = uniqueSorted(
    data.flatMap((item) => {
      if (typeof item === "string") return [item];
      if (typeof item !== "object" || item === null) return [];
      const model = item as Record<string, unknown>;
      const id = model.id ?? model.name ?? model.model;
      if (typeof id !== "string" || !id.trim()) return [];
      return protocol === "gemini" && id.startsWith("models/") ? [id.slice("models/".length)] : [id];
    })
  );
  const grouped = { image: [] as string[], chat: [] as string[], video: [] as string[] };
  for (const id of all) {
    grouped[classifyUpstreamModel(id)].push(id);
  }
  return { all, grouped };
}

function modelsUrl(baseUrl: string, protocol: ApiSettingsProviderProtocol) {
  const base = normalizeApiSettingsBaseUrl(baseUrl);
  if (protocol === "gemini") return base.endsWith("/v1beta") ? `${base}/models` : `${base}/v1beta/models`;
  if (protocol === "volcengine") return base.endsWith("/api/v3") ? `${base}/models` : `${base}/api/v3/models`;
  if (protocol === "runninghub") return `${base.replace(/\/+$/, "")}/openapi/v2/models`;
  return base.endsWith("/v1") ? `${base}/models` : `${base}/v1/models`;
}

function modelHeaders(apiKey: string, protocol: ApiSettingsProviderProtocol): HeadersInit {
  if (protocol === "gemini") return { "x-goog-api-key": apiKey, Accept: "application/json" };
  if (protocol === "runninghub") return { Authorization: stripAuthScheme(apiKey), Accept: "application/json" };
  return { Authorization: bearerAuthValue(apiKey), Accept: "application/json" };
}

function looksLikeHtml(text: string) {
  return /<!doctype\s+html|<html[\s>]/i.test(text.slice(0, 500));
}

async function fetchWithTimeout(url: string, init: RequestInit = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROVIDER_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timeout);
  }
}

function makeResult(input: {
  ok: boolean;
  status: number;
  protocol: ApiSettingsProviderProtocol;
  message: string;
  imageModels?: string[];
  chatModels?: string[];
  videoModels?: string[];
  all?: string[];
}): ApiSettingsProviderModelFetchResult {
  const imageModels = uniqueSorted(input.imageModels ?? []);
  const chatModels = uniqueSorted(input.chatModels ?? []);
  const videoModels = uniqueSorted(input.videoModels ?? []);
  const all = uniqueSorted(input.all ?? [...imageModels, ...chatModels, ...videoModels]);
  return {
    ok: input.ok,
    status: input.status,
    protocol: input.protocol,
    message: input.message,
    total: all.length,
    image_models: imageModels,
    chat_models: chatModels,
    video_models: videoModels,
    all,
  };
}

function resolveCredentialField(incomingValue: string, existingValue: string) {
  return isApiSettingsSavedCredentialValue(incomingValue) ? existingValue : incomingValue.trim();
}

export async function resolveProviderCredentialForRequest(input: {
  providerId: string;
  credential?: Partial<ApiSettingsProviderCredential>;
}) {
  const { settings } = await readApiSettingsFile();
  const existing = settings.providerCredentials[input.providerId] ?? createEmptyApiSettingsProviderCredential();
  const incoming = input.credential ?? {};
  return {
    apiKey: resolveCredentialField(incoming.apiKey ?? "", existing.apiKey),
    walletApiKey: resolveCredentialField(incoming.walletApiKey ?? "", existing.walletApiKey),
    accessKeyId: resolveCredentialField(incoming.accessKeyId ?? "", existing.accessKeyId),
    secretAccessKey: resolveCredentialField(incoming.secretAccessKey ?? "", existing.secretAccessKey),
  };
}

export function getProviderRequestApiKey(provider: ApiSettingsProvider, credential: ApiSettingsProviderCredential) {
  if (provider.id === "runninghub") return credential.apiKey.trim() || credential.walletApiKey.trim();
  return credential.apiKey.trim();
}

export async function fetchApiSettingsProviderModels(input: {
  provider: ApiSettingsProvider;
  credential: ApiSettingsProviderCredential;
  protocol?: ApiSettingsProviderProtocol;
}): Promise<ApiSettingsProviderModelFetchResult> {
  const protocol = safeProviderProtocol(input.protocol ?? input.provider.protocol);
  if (protocol === "jimeng") {
    return makeResult({
      ok: true,
      status: 200,
      protocol,
      message: "即梦 CLI 属于本地登录能力，Minflow 当前仅保留模型列表 UI，不直接接管登录流程。",
      imageModels: input.provider.modelGroups.image.length ? input.provider.modelGroups.image : JIMENG_DEFAULT_IMAGE_MODELS,
      videoModels: input.provider.modelGroups.video.length ? input.provider.modelGroups.video : JIMENG_DEFAULT_VIDEO_MODELS,
    });
  }

  const baseUrl = normalizeApiSettingsBaseUrl(input.provider.baseUrl);
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    throw new Error("请求地址必须以 http:// 或 https:// 开头。");
  }

  const apiKey = getProviderRequestApiKey(input.provider, input.credential);
  if (!apiKey) {
    throw new Error(protocol === "volcengine" ? "请先保存方舟 API Key。" : "请先保存 API Key。");
  }

  const response = await fetchWithTimeout(modelsUrl(baseUrl, protocol), {
    headers: modelHeaders(apiKey, protocol),
  });
  const text = await response.text();

  if (response.status >= 300 && response.status < 400) {
    return makeResult({
      ok: false,
      status: response.status,
      protocol,
      message: "模型列表接口发生跳转，请填写 API Base URL，不要填写网页登录地址。",
    });
  }

  if (looksLikeHtml(text)) {
    return makeResult({
      ok: false,
      status: response.status,
      protocol,
      message: "模型列表接口返回网页 HTML，请检查请求地址是否为 API Base URL。",
    });
  }

  if (!response.ok) {
    if (protocol === "volcengine") {
      return makeResult({
        ok: true,
        status: response.status,
        protocol,
        message: "方舟模型列表不可用，已使用默认 Seedance 视频模型。",
        videoModels: input.provider.modelGroups.video.length ? input.provider.modelGroups.video : VOLCENGINE_DEFAULT_VIDEO_MODELS,
      });
    }

    return makeResult({
      ok: false,
      status: response.status,
      protocol,
      message: response.status === 401 || response.status === 403 ? "API Key 无效或没有权限。" : "上游模型列表请求失败。",
    });
  }

  const raw = text ? (JSON.parse(text) as unknown) : {};
  const parsed = parseUpstreamModels(raw, protocol);
  if (protocol === "volcengine" && parsed.all.length === 0) {
    return makeResult({
      ok: true,
      status: response.status,
      protocol,
      message: "方舟模型列表未返回模型，已使用默认 Seedance 视频模型。",
      videoModels: input.provider.modelGroups.video.length ? input.provider.modelGroups.video : VOLCENGINE_DEFAULT_VIDEO_MODELS,
    });
  }

  return makeResult({
    ok: true,
    status: response.status,
    protocol,
    message: `已拉取 ${parsed.all.length} 个模型。`,
    imageModels: parsed.grouped.image,
    chatModels: parsed.grouped.chat,
    videoModels: parsed.grouped.video,
    all: parsed.all,
  });
}

export async function probeApiSettingsProviderProtocol(input: {
  provider: ApiSettingsProvider;
  credential: ApiSettingsProviderCredential;
}) {
  const protocol = safeProviderProtocol(input.provider.protocol);
  if (protocol === "apimart") {
    const baseUrl = normalizeApiSettingsBaseUrl(input.provider.baseUrl);
    const apiKey = getProviderRequestApiKey(input.provider, input.credential);
    if (!baseUrl || !apiKey) throw new Error("请先填写请求地址并保存 API Key。");
    const tasksBase = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    const response = await fetchWithTimeout(`${tasksBase}/tasks/healthcheck_probe_do_not_submit`, {
      headers: { Authorization: bearerAuthValue(apiKey), Accept: "application/json" },
    });
    if (response.status === 400) {
      return { ok: true, protocol: "apimart" as const, status: response.status, message: "APIMart 异步任务端点可用。" };
    }
    return { ok: false, protocol: "apimart" as const, status: response.status, message: "未检测到 APIMart 异步任务端点。" };
  }

  const result = await fetchApiSettingsProviderModels(input);
  if (result.ok) {
    return { ok: true, protocol: result.protocol, status: result.status, message: `${result.protocol.toUpperCase()} 协议可用。` };
  }
  return { ok: false, protocol: result.protocol, status: result.status, message: result.message };
}
