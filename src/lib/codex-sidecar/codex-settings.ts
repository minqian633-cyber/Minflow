import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { getMinflowDataRoot } from "@/lib/minflow-data-root";
import {
  DEFAULT_CODEX_SIDECAR_RUNTIME_MODEL,
  DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT,
  isCodexSidecarConnectionMode,
  isCodexSidecarModel,
  isCodexSidecarReasoningEffort,
  isCodexSidecarServiceTier,
  type CodexSidecarConnectionMode,
  type CodexSidecarConnectionTestResult,
  type CodexSidecarPublicSettings,
  type CodexSidecarRuntimePublicSettings,
} from "./codex-settings-types";

export type CodexSidecarRuntimeSettings = CodexSidecarRuntimePublicSettings;

export type CodexSidecarIndependentSettings = {
  baseUrl: string;
  apiKey: string;
  model: string;
  test: CodexSidecarConnectionTestResult | null;
};

export type CodexSidecarSettingsFile = {
  version: 1;
  mode: CodexSidecarConnectionMode;
  runtime: CodexSidecarRuntimeSettings;
  independent: CodexSidecarIndependentSettings;
  updatedAt: string;
};

export type CodexSidecarRuntimeConfig =
  | {
      mode: "default";
      env: Record<string, string>;
      args: string[];
      runtime: CodexSidecarRuntimeSettings;
      codexHome?: string;
    }
  | {
      mode: "independent";
      env: Record<string, string>;
      args: string[];
      runtime: CodexSidecarRuntimeSettings;
      codexHome: string;
      baseUrl: string;
      model: string;
    };

const SETTINGS_VERSION = 1;
const SETTINGS_DIR_NAME = "settings";
const SETTINGS_FILE_NAME = "codex-sidecar-settings.json";
const DEFAULT_INDEPENDENT_MODEL = "gpt-5.5";
const INDEPENDENT_PROVIDER_ID = "minflow_independent";
const INDEPENDENT_API_KEY_ENV = "MINFLOW_CODEX_API_KEY";
const TEST_TIMEOUT_MS = 10_000;

let settingsWriteQueue: Promise<CodexSidecarSettingsFile | null> = Promise.resolve(null);

function nowIso() {
  return new Date().toISOString();
}

function textField(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeCodexApiBaseUrl(value: unknown) {
  let url = textField(value).replace(/\/+$/, "");
  url = url.replace(/\/(responses|models|chat\/completions)$/i, "").replace(/\/+$/, "");
  if (!url) return "";
  return /\/v1$/i.test(url) ? url : `${url}/v1`;
}

function normalizeModel(value: unknown) {
  return textField(value) || DEFAULT_INDEPENDENT_MODEL;
}

function createDefaultRuntimeSettings(): CodexSidecarRuntimeSettings {
  return {
    model: DEFAULT_CODEX_SIDECAR_RUNTIME_MODEL,
    reasoningEffort: DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT,
    serviceTier: "standard",
  };
}

function createEmptySettings(): CodexSidecarSettingsFile {
  return {
    version: SETTINGS_VERSION,
    mode: "default",
    runtime: createDefaultRuntimeSettings(),
    independent: {
      baseUrl: "",
      apiKey: "",
      model: DEFAULT_INDEPENDENT_MODEL,
      test: null,
    },
    updatedAt: "",
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeTest(value: unknown): CodexSidecarConnectionTestResult | null {
  if (!isPlainObject(value)) return null;
  const status = textField(value.status);
  const ok = value.ok === true;
  const message = textField(value.message);
  if (!message) return null;
  return {
    ok,
    status:
      status === "success" ||
      status === "missing_config" ||
      status === "unauthorized" ||
      status === "model_not_found" ||
      status === "timeout" ||
      status === "network_error" ||
      status === "unsupported" ||
      status === "unknown_error"
        ? status
        : ok
          ? "success"
          : "unknown_error",
    message,
    ...(textField(value.testedAt) ? { testedAt: textField(value.testedAt) } : {}),
    ...(textField(value.fingerprint) ? { fingerprint: textField(value.fingerprint) } : {}),
  };
}

function normalizeSettings(value: unknown): CodexSidecarSettingsFile {
  const source = isPlainObject(value) ? value : {};
  const runtimeSource = isPlainObject(source.runtime) ? source.runtime : {};
  const independentSource = isPlainObject(source.independent) ? source.independent : {};
  const settings = createEmptySettings();

  return {
    version: SETTINGS_VERSION,
    mode: isCodexSidecarConnectionMode(source.mode) ? source.mode : settings.mode,
    runtime: {
      model: isCodexSidecarModel(runtimeSource.model) ? normalizeModel(runtimeSource.model) : settings.runtime.model,
      reasoningEffort: isCodexSidecarReasoningEffort(runtimeSource.reasoningEffort)
        ? runtimeSource.reasoningEffort
        : settings.runtime.reasoningEffort,
      serviceTier: isCodexSidecarServiceTier(runtimeSource.serviceTier) ? textField(runtimeSource.serviceTier) : settings.runtime.serviceTier,
    },
    independent: {
      baseUrl: normalizeCodexApiBaseUrl(independentSource.baseUrl),
      apiKey: textField(independentSource.apiKey),
      model: normalizeModel(independentSource.model),
      test: normalizeTest(independentSource.test),
    },
    updatedAt: textField(source.updatedAt),
  };
}

export function getCodexSidecarSettingsFilePath() {
  return path.join(getMinflowDataRoot(), SETTINGS_DIR_NAME, SETTINGS_FILE_NAME);
}

export function getCodexSidecarIndependentCodexHome() {
  return path.join(getMinflowDataRoot(), "codex-sidecar", "independent-codex-home");
}

export function getCodexSidecarGeneratedImagesDirs() {
  return [
    path.join(os.homedir(), ".codex", "generated_images"),
    path.join(getCodexSidecarIndependentCodexHome(), "generated_images"),
  ].filter(Boolean);
}

function maskApiKey(apiKey: string) {
  if (!apiKey) return "";
  if (apiKey.length <= 8) return "已保存";
  return `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
}

function settingsFingerprint(input: { baseUrl: string; apiKey: string; model: string }) {
  return createHash("sha256").update(`${input.baseUrl}\n${input.model}\n${input.apiKey}`).digest("hex").slice(0, 16);
}

function independentSettingsFingerprint(settings: CodexSidecarIndependentSettings) {
  const { baseUrl, apiKey, model } = settings;
  return baseUrl && apiKey && model ? settingsFingerprint({ baseUrl, apiKey, model }) : "";
}

export function toPublicCodexSidecarSettings(settings: CodexSidecarSettingsFile): CodexSidecarPublicSettings {
  return {
    mode: settings.mode,
    runtime: settings.runtime,
    independent: {
      baseUrl: settings.independent.baseUrl,
      model: settings.independent.model,
      hasApiKey: Boolean(settings.independent.apiKey),
      maskedApiKey: maskApiKey(settings.independent.apiKey),
      test: settings.independent.test,
    },
    updatedAt: settings.updatedAt,
  };
}

export async function readCodexSidecarSettingsFile(): Promise<CodexSidecarSettingsFile> {
  try {
    const raw = await readFile(getCodexSidecarSettingsFilePath(), "utf8");
    return normalizeSettings(JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return createEmptySettings();
    return createEmptySettings();
  }
}

async function writeSettingsNow(value: CodexSidecarSettingsFile) {
  const settings = normalizeSettings({ ...value, updatedAt: nowIso() });
  const filePath = getCodexSidecarSettingsFilePath();
  const settingsDir = path.dirname(filePath);
  await mkdir(settingsDir, { recursive: true });
  const tempFilePath = path.join(settingsDir, `${SETTINGS_FILE_NAME}.${process.pid}.${Date.now()}.tmp`);
  await writeFile(tempFilePath, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
  await rename(tempFilePath, filePath);
  return settings;
}

export async function updateCodexSidecarSettingsFile(input: {
  mode?: unknown;
  runtime?: {
    model?: unknown;
    reasoningEffort?: unknown;
    serviceTier?: unknown;
  };
  independent?: {
    baseUrl?: unknown;
    apiKey?: unknown;
    model?: unknown;
    clearApiKey?: unknown;
    test?: CodexSidecarConnectionTestResult | null;
  };
}) {
  const current = await readCodexSidecarSettingsFile();
  const next: CodexSidecarSettingsFile = {
    ...current,
    mode: isCodexSidecarConnectionMode(input.mode) ? input.mode : current.mode,
    runtime: { ...current.runtime },
    independent: { ...current.independent },
  };

  if (input.runtime) {
    if ("model" in input.runtime && isCodexSidecarModel(input.runtime.model)) next.runtime.model = normalizeModel(input.runtime.model);
    if ("reasoningEffort" in input.runtime && isCodexSidecarReasoningEffort(input.runtime.reasoningEffort)) {
      next.runtime.reasoningEffort = input.runtime.reasoningEffort;
    }
    if ("serviceTier" in input.runtime && isCodexSidecarServiceTier(input.runtime.serviceTier)) {
      next.runtime.serviceTier = textField(input.runtime.serviceTier);
    }
  }

  if (input.independent) {
    const previousFingerprint = independentSettingsFingerprint(current.independent);
    const hasExplicitTestResult = "test" in input.independent;

    if ("baseUrl" in input.independent) next.independent.baseUrl = normalizeCodexApiBaseUrl(input.independent.baseUrl);
    if ("model" in input.independent) next.independent.model = normalizeModel(input.independent.model);
    if (input.independent.clearApiKey === true) next.independent.apiKey = "";
    if ("apiKey" in input.independent && textField(input.independent.apiKey)) {
      next.independent.apiKey = textField(input.independent.apiKey);
    }
    if ("test" in input.independent) next.independent.test = input.independent.test ?? null;
    if (!hasExplicitTestResult && independentSettingsFingerprint(next.independent) !== previousFingerprint) {
      next.independent.test = null;
    }
  }

  const nextWrite = settingsWriteQueue.catch(() => null).then(() => writeSettingsNow(next));
  settingsWriteQueue = nextWrite;
  return nextWrite;
}

function buildEndpoint(baseUrl: string, pathName: string) {
  return `${baseUrl}${pathName.startsWith("/") ? pathName : `/${pathName}`}`;
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

function mapResponseFailure(status: number): CodexSidecarConnectionTestResult {
  if (status === 401 || status === 403) {
    return { ok: false, status: "unauthorized", message: "API Key 无效或没有权限。" };
  }
  if (status === 404) {
    return { ok: false, status: "model_not_found", message: "接口或模型不存在，请检查 API 地址和模型 ID。" };
  }
  return { ok: false, status: "unknown_error", message: "连接测试失败，请检查 API 地址、Key 和模型 ID。" };
}

async function fetchWithTimeout(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function testAndSaveCodexSidecarIndependentConnection(input: {
  baseUrl?: unknown;
  apiKey?: unknown;
  model?: unknown;
}) {
  const current = await readCodexSidecarSettingsFile();
  const baseUrl = normalizeCodexApiBaseUrl(input.baseUrl ?? current.independent.baseUrl);
  const apiKey = textField(input.apiKey) || current.independent.apiKey;
  const model = normalizeModel(input.model ?? current.independent.model);
  const testedAt = nowIso();
  const fingerprint = baseUrl && apiKey && model ? settingsFingerprint({ baseUrl, apiKey, model }) : "";

  let result: CodexSidecarConnectionTestResult;
  if (!baseUrl || !apiKey || !model) {
    result = {
      ok: false,
      status: "missing_config",
      message: "缺少 API 地址、API Key 或模型 ID。",
      testedAt,
      ...(fingerprint ? { fingerprint } : {}),
    };
  } else {
    try {
      const response = await fetchWithTimeout(buildEndpoint(baseUrl, "/responses"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          input: "ping",
          max_output_tokens: 1,
        }),
      });

      result = response.ok
        ? { ok: true, status: "success", message: "连接成功。", testedAt, fingerprint }
        : { ...mapResponseFailure(response.status), testedAt, fingerprint };
    } catch (error) {
      result = isAbortError(error)
        ? { ok: false, status: "timeout", message: "连接超时，请检查 API 地址或网络。", testedAt, fingerprint }
        : { ok: false, status: "network_error", message: "无法连接到 API 地址，请检查网络或 Base URL。", testedAt, fingerprint };
    }
  }

  const settings = await updateCodexSidecarSettingsFile({
    independent: {
      baseUrl,
      ...(textField(input.apiKey) ? { apiKey } : {}),
      model,
      test: result,
    },
  });

  return { settings, result };
}

function quoteTomlString(value: string) {
  return JSON.stringify(value);
}

function buildCodexConfigArgs(settings: CodexSidecarIndependentSettings) {
  return [
    "-c",
    `model_provider=${quoteTomlString(INDEPENDENT_PROVIDER_ID)}`,
    "-c",
    `model=${quoteTomlString(settings.model)}`,
    "-c",
    `model_providers.${INDEPENDENT_PROVIDER_ID}.name=${quoteTomlString("Minflow Independent API")}`,
    "-c",
    `model_providers.${INDEPENDENT_PROVIDER_ID}.base_url=${quoteTomlString(settings.baseUrl)}`,
    "-c",
    `model_providers.${INDEPENDENT_PROVIDER_ID}.env_key=${quoteTomlString(INDEPENDENT_API_KEY_ENV)}`,
    "-c",
    `model_providers.${INDEPENDENT_PROVIDER_ID}.wire_api=${quoteTomlString("responses")}`,
  ];
}

export async function getActiveCodexSidecarRuntimeConfig(): Promise<CodexSidecarRuntimeConfig> {
  const settings = await readCodexSidecarSettingsFile();
  if (settings.mode !== "independent") return { mode: "default", env: {}, args: [], runtime: settings.runtime };

  const { baseUrl, apiKey, model, test } = settings.independent;
  const fingerprint = independentSettingsFingerprint(settings.independent);
  if (!baseUrl || !apiKey || !model) {
    throw new Error("独立模式缺少 API 地址、API Key 或模型 ID。");
  }
  if (!test?.ok || test.fingerprint !== fingerprint) {
    throw new Error("独立模式需要先测试连接成功，再重新连接。");
  }

  const codexHome = getCodexSidecarIndependentCodexHome();
  await mkdir(codexHome, { recursive: true });
  return {
    mode: "independent",
    env: {
      CODEX_HOME: codexHome,
      [INDEPENDENT_API_KEY_ENV]: apiKey,
    },
    args: buildCodexConfigArgs(settings.independent),
    runtime: settings.runtime,
    codexHome,
    baseUrl,
    model,
  };
}
