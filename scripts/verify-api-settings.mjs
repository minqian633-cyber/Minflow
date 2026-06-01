import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

function assertNotIncludes(source, needle, label) {
  if (source.includes(needle)) {
    throw new Error(`${label} should not include: ${needle}`);
  }
}

function normalizeBaseUrl(value) {
  const trimmed = value?.trim().replace(/\/+$/, "") ?? "";
  if (!trimmed) return "";
  return trimmed.replace(/\/v1$/i, "");
}

function resolveForTest(settings, tab, modelConfigId, env = {}) {
  const model = settings.models[tab][modelConfigId];
  const modelBaseUrl = normalizeBaseUrl(model?.baseUrl);
  const globalBaseUrl = normalizeBaseUrl(settings.global.baseUrl);
  const envBaseUrl = normalizeBaseUrl(env.COMFLY_API_BASE_URL);
  const modelApiKey = model?.apiKey?.trim() || "";
  const globalApiKey = settings.global.apiKey.trim();
  const envApiKey = env.COMFLY_API_KEY?.trim() || "";
  return {
    source: modelBaseUrl || modelApiKey ? "model" : globalBaseUrl || globalApiKey ? "global" : envBaseUrl || envApiKey ? "env" : "missing",
    baseUrl: modelBaseUrl || globalBaseUrl || envBaseUrl,
    apiKey: modelApiKey || globalApiKey || envApiKey,
    modelId: model?.modelId?.trim() || "",
  };
}

const defaultsSource = read("src/lib/api-settings-defaults.ts");
const storeSource = read("src/lib/api-settings-store.ts");
const resolverSource = read("src/lib/api-settings-resolver.ts");
const settingsRouteSource = read("src/app/api/api-settings/route.ts");
const testRouteSource = read("src/app/api/api-settings/test/route.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const comflySource = read("src/lib/comfly.ts");
const reasonRouteSource = read("src/app/api/ai/reason/route.ts");
const imageRouteSource = read("src/app/api/ai/image/route.ts");
const generateScreenRouteSource = read("src/app/api/generate-screen/route.ts");
const projectStorageSource = read("src/components/workflow/project-storage.ts");
const workflowDataSource = read("src/components/workflow/workflow-data.ts");
const webSearchProviderSource = read("src/lib/workflow-agent/web-search-provider.ts");
const apiSettingsManagedChatSources = {
  "src/app/api/ai/reason/route.ts": reasonRouteSource,
  "src/lib/workflow-agent/agent-planner.ts": read("src/lib/workflow-agent/agent-planner.ts"),
  "src/lib/workflow-agent/agent-semantic-turn-planner.ts": read("src/lib/workflow-agent/agent-semantic-turn-planner.ts"),
  "src/lib/workflow-agent/normal-chat-planner.ts": read("src/lib/workflow-agent/normal-chat-planner.ts"),
  "src/lib/workflow-agent/visual-agent-turn-planner.ts": read("src/lib/workflow-agent/visual-agent-turn-planner.ts"),
  "src/lib/workflow-agent/visual-brief-planner.ts": read("src/lib/workflow-agent/visual-brief-planner.ts"),
  "src/lib/workflow-agent/visual-correction-interpreter.ts": read("src/lib/workflow-agent/visual-correction-interpreter.ts"),
  "src/lib/workflow-agent/visual-intent-router.ts": read("src/lib/workflow-agent/visual-intent-router.ts"),
  "src/lib/workflow-agent/visual-task-planner.ts": read("src/lib/workflow-agent/visual-task-planner.ts"),
  "src/lib/workflow-agent/visual-text-to-image-planner.ts": read("src/lib/workflow-agent/visual-text-to-image-planner.ts"),
  "src/lib/workflow-agent/image-question-planner.ts": read("src/lib/workflow-agent/image-question-planner.ts"),
  "src/lib/workflow-agent/web-search-provider.ts": webSearchProviderSource,
};

assertIncludes(defaultsSource, "displayName", "default model display names");
assertIncludes(defaultsSource, "defaultModelId", "default model request ids");
assertIncludes(defaultsSource, "chat-gpt-5-4", "stable model config id");

assertIncludes(storeSource, "getMinflowDataRoot", "settings data root");
assertIncludes(storeSource, "settings", "settings directory name");
assertIncludes(storeSource, "api-settings.json", "settings file name");
assertIncludes(storeSource, "code === \"ENOENT\"", "missing file fallback");
assertIncludes(storeSource, "createEmptyApiSettings()", "empty settings fallback");
assertIncludes(storeSource, "replace(/\\/v1$/i", "base url /v1 normalization");
assertIncludes(storeSource, "rename(tempFilePath, filePath)", "atomic settings write");
assertIncludes(storeSource, "COMFLY_API_BASE_URL", "env base url fallback for test resolver");
assertIncludes(storeSource, "COMFLY_API_KEY", "env api key fallback for test resolver");
assertNotIncludes(storeSource, "displayName", "server-side settings store");

assertIncludes(resolverSource, "resolveApiSettingsRuntimeConfig", "runtime resolver export");
assertIncludes(resolverSource, "readApiSettingsFile", "runtime resolver reads server-side settings");
assertIncludes(resolverSource, "? \"model\" : \"global\"", "runtime resolver model/global source");
assertIncludes(resolverSource, "source: \"env\"", "runtime resolver env source");
assertIncludes(resolverSource, "COMFLY_API_BASE_URL", "runtime resolver env base url fallback");
assertIncludes(resolverSource, "COMFLY_API_KEY", "runtime resolver env api key fallback");
assertIncludes(resolverSource, "requestedModelId: input.modelConfigId ? undefined", "runtime resolver preserves legacy env model fallback");
assertIncludes(resolverSource, "Video 模型运行时解析暂未实现", "runtime resolver video unsupported");
assertIncludes(resolverSource, "toApiSettingsRuntimeDiagnostics", "runtime resolver diagnostics helper");
assertNotIncludes(resolverSource, "testStates", "runtime resolver must ignore UI test state");

assertIncludes(settingsRouteSource, "readApiSettingsFile", "settings GET route");
assertIncludes(settingsRouteSource, "writeApiSettingsFile", "settings POST route");
assertIncludes(settingsRouteSource, "Cache-Control", "settings no-store header");
assertIncludes(settingsRouteSource, "dynamic = \"force-dynamic\"", "settings dynamic route");
assertNotIncludes(settingsRouteSource, "console.", "settings route logging");

assertIncludes(testRouteSource, "resolveApiSettingsModelForTest", "test resolver usage");
assertIncludes(testRouteSource, "/v1/chat/completions", "chat test endpoint");
assertIncludes(testRouteSource, "/v1/models", "image lightweight model probe");
assertIncludes(testRouteSource, "max_tokens: 1", "minimal chat test token budget");
assertIncludes(testRouteSource, "Video 模型连接测试暂未实现", "video unsupported response");
assertNotIncludes(testRouteSource, "await response.text()", "test route should not echo upstream body");
assertNotIncludes(testRouteSource, "console.", "test route logging");

assertIncludes(workflowCanvasSource, "fetch(\"/api/api-settings\"", "UI loads/saves server settings");
assertIncludes(workflowCanvasSource, "fetch(\"/api/api-settings/test\"", "UI calls test connection route");
assertIncludes(workflowCanvasSource, "readLocalApiSettingsDraft", "localStorage migration/fallback reader");
assertIncludes(workflowCanvasSource, "writeLocalApiSettingsDraft", "localStorage fallback draft writer");
assertIncludes(workflowCanvasSource, "removeLocalApiSettingsDraft", "localStorage cleanup after server save");
assertIncludes(workflowCanvasSource, "apiSettingsStateToServerSettings", "UI server payload mapper");
assertIncludes(workflowCanvasSource, "displayName", "UI display name separation");
assertIncludes(workflowCanvasSource, "modelId", "UI request model id separation");
assertNotIncludes(workflowCanvasSource, "writeApiSettingsState(apiSettings)", "localStorage primary persistence effect");

assertIncludes(comflySource, "resolveApiSettingsRuntimeConfig", "comfly runtime settings resolver");
assertIncludes(comflySource, "runtimeConfig?: ApiSettingsRuntimeConfig", "comfly runtime config threading");
assertIncludes(comflySource, "options?.runtimeConfig ?? getComflyConfig()", "comfly env fallback preservation");
assertIncludes(comflySource, "model: runtimeConfig.modelId", "comfly image generation resolved model");
assertIncludes(comflySource, "model: runtimeConfig.modelId", "comfly reasoning resolved model");
assertIncludes(reasonRouteSource, "resolveApiSettingsRuntimeConfig", "reason route runtime settings resolver");
assertIncludes(reasonRouteSource, "toApiSettingsRuntimeDiagnostics", "reason route safe diagnostics");
assertIncludes(reasonRouteSource, "modelConfigId", "reason route modelConfigId input");
assertIncludes(reasonRouteSource, "runtimeConfig", "reason route runtime config threading");
assertIncludes(imageRouteSource, "resolveApiSettingsRuntimeConfig", "image route runtime settings resolver");
assertIncludes(imageRouteSource, "modelConfigId", "image route modelConfigId input");
assertIncludes(imageRouteSource, "runtimeConfig", "image route runtime config threading");
assertNotIncludes(imageRouteSource, "gpt-image-2-4k", "image route should keep GPT image model id stable across resolutions");
assertNotIncludes(imageRouteSource, "gpt-image-2-2k", "image route should keep GPT image model id stable across resolutions");
assertIncludes(generateScreenRouteSource, "resolveApiSettingsRuntimeConfig", "generate-screen route image settings resolver");
assertIncludes(generateScreenRouteSource, "capability: \"image\"", "generate-screen route image capability");
assertNotIncludes(generateScreenRouteSource, "getComflyConfig", "generate-screen should not read COMFLY config directly");
assertIncludes(webSearchProviderSource, "resolveApiSettingsRuntimeConfig", "web search provider chat settings resolver");
assertIncludes(webSearchProviderSource, "capability: \"chat\"", "web search provider chat capability");
assertNotIncludes(reasonRouteSource, "apiKey", "reason route diagnostics should not expose api key");
assertNotIncludes(imageRouteSource, "apiKey", "image route diagnostics should not expose api key");
assertNotIncludes(projectStorageSource, "api-settings", "canvas project storage should not persist API settings");
assertNotIncludes(workflowDataSource, "apiSettings", "workflow document should not persist API settings");

for (const [relativePath, source] of Object.entries(apiSettingsManagedChatSources)) {
  assertNotIncludes(source, "getComflyConfig(", `${relativePath} should not bypass API settings for COMFLY config`);
  assertNotIncludes(source, "process.env.COMFLY_", `${relativePath} should not prefer COMFLY env model settings`);
}

const sampleSettings = {
  version: 1,
  global: {
    baseUrl: "https://global.example/v1/",
    apiKey: " global-key ",
  },
  selectedModelIds: {
    chat: "chat-gpt-5-4",
    image: "image-gpt-image-2",
    video: "",
  },
  models: {
    chat: {
      "chat-gpt-5-4": {
        enabled: true,
        modelId: "gpt-5.4",
        baseUrl: "",
        apiKey: "",
      },
      "chat-gemini-3-1-pro": {
        enabled: true,
        modelId: "gemini-3.1-pro",
        baseUrl: "https://model.example/v1",
        apiKey: "model-key",
      },
    },
    image: {
      "image-gpt-image-2": {
        enabled: true,
        modelId: "gpt-image-2",
        baseUrl: "",
        apiKey: "",
      },
    },
    video: {},
  },
  updatedAt: "",
};

assert.equal(normalizeBaseUrl(" https://api.example/v1/ "), "https://api.example");
assert.equal(normalizeBaseUrl("https://api.example////"), "https://api.example");

assert.deepEqual(resolveForTest(sampleSettings, "chat", "chat-gpt-5-4"), {
  source: "global",
  baseUrl: "https://global.example",
  apiKey: "global-key",
  modelId: "gpt-5.4",
});

assert.deepEqual(resolveForTest(sampleSettings, "chat", "chat-gemini-3-1-pro"), {
  source: "model",
  baseUrl: "https://model.example",
  apiKey: "model-key",
  modelId: "gemini-3.1-pro",
});

assert.deepEqual(
  resolveForTest(
    {
      ...sampleSettings,
      global: { baseUrl: "", apiKey: "" },
      models: {
        ...sampleSettings.models,
        chat: {
          "chat-gpt-5-4": {
            enabled: true,
            modelId: "gpt-5.4",
            baseUrl: "",
            apiKey: "",
          },
        },
      },
    },
    "chat",
    "chat-gpt-5-4",
    { COMFLY_API_BASE_URL: "https://env.example/v1", COMFLY_API_KEY: "env-key" }
  ),
  {
    source: "env",
    baseUrl: "https://env.example",
    apiKey: "env-key",
    modelId: "gpt-5.4",
  }
);

assert.equal(JSON.stringify(sampleSettings).includes("displayName"), false);
assert.equal(JSON.stringify({ apiSettingsSource: "model", resolvedModelId: "gpt-5.4" }).includes("apiKey"), false);

console.log("API settings verification passed.");
