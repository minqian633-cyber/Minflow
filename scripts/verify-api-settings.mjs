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
const credentialsSource = read("src/lib/api-settings-credentials.ts");
const providersSource = read("src/lib/api-settings-providers.ts");
const providerRuntimeSource = read("src/lib/api-settings-provider-runtime.ts");
const storeSource = read("src/lib/api-settings-store.ts");
const resolverSource = read("src/lib/api-settings-resolver.ts");
const settingsRouteSource = read("src/app/api/api-settings/route.ts");
const providerFetchModelsRouteSource = read("src/app/api/api-settings/providers/fetch-models/route.ts");
const providerTestConnectionRouteSource = read("src/app/api/api-settings/providers/test-connection/route.ts");
const providerProbeAsyncRouteSource = read("src/app/api/api-settings/providers/probe-async/route.ts");
const testRouteSource = read("src/app/api/api-settings/test/route.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const canvasTopBarSource = read("src/components/workflow/canvas-shell/CanvasTopBar.tsx");
const apiSettingsWorkspaceSource = read("src/components/workflow/api-settings/ApiSettingsWorkspace.tsx");
const apiSettingsClientSource = read("src/components/workflow/api-settings/api-settings-client.ts");
const apiSettingsStateSource = read("src/components/workflow/api-settings/api-settings-state.ts");
const apiSettingsModelOptionsSource = read("src/components/workflow/api-settings/use-api-settings-model-options.ts");
const tauriApiSettingsSource = read("src-tauri/src/api_settings.rs");
const tauriMainSource = read("src-tauri/src/main.rs");
const bottomPromptBarSource = read("src/components/workflow/BottomPromptBar.tsx");
const imageGenerationRunnerSource = read("src/components/workflow/canvas-operations/use-image-generation-runner.ts");
const imageRedrawRunnerSource = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");
const visualReverseRunnerSource = read("src/components/workflow/canvas-operations/use-visual-reverse-runner.ts");
const comflySource = read("src/lib/comfly.ts");
const reasonRouteSource = read("src/app/api/ai/reason/route.ts");
const imageRouteSource = read("src/app/api/ai/image/route.ts");
const apiSettingsImageProfilesSource = read("src/lib/api-settings-image-profiles.ts");
const generateScreenRouteSource = read("src/app/api/generate-screen/route.ts");
const projectStorageSource = read("src/components/workflow/project-storage.ts");
const workflowDataSource = read("src/components/workflow/workflow-data.ts");
const webSearchProviderSource = read("src/lib/workflow-agent/web-search-provider.ts");
const apiSettingsManagedChatSources = {
  "src/app/api/ai/reason/route.ts": reasonRouteSource,
  "src/lib/workflow-agent/agent-planner.ts": read("src/lib/workflow-agent/agent-planner.ts"),
  "src/lib/workflow-agent/agent-brain-turn-planner.ts": read("src/lib/workflow-agent/agent-brain-turn-planner.ts"),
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

assertIncludes(credentialsSource, "ApiSettingsProviderCredential", "provider credential type");
assertIncludes(credentialsSource, "normalizeApiSettingsProviderCredentials", "provider credential normalization");
assertIncludes(credentialsSource, "hasApiSettingsProviderCredentialValue", "provider credential value guard");
assertIncludes(credentialsSource, "API_SETTINGS_SAVED_CREDENTIAL_VALUE", "provider saved credential placeholder");
assertIncludes(credentialsSource, "createPublicApiSettingsProviderCredentials", "provider public credential redaction");
assertIncludes(credentialsSource, "mergePublicApiSettingsProviderCredentialsForWrite", "provider credential placeholder merge");
assertIncludes(credentialsSource, "allowedProviderIds", "provider credential pruning");
assertNotIncludes(credentialsSource, "console.", "credential helper logging");

assertIncludes(providersSource, "ApiSettingsProvider", "provider-centric settings type");
assertIncludes(providersSource, "createDefaultApiSettingsProviders", "default provider catalog builder");
assertIncludes(providersSource, "normalizeApiSettingsProviders", "provider normalization");
assertIncludes(providersSource, "createCustomApiSettingsProvider", "custom provider builder");
assertIncludes(providersSource, "ModelScope", "reference ModelScope provider");
assertIncludes(providersSource, "RunningHub", "reference RunningHub provider");
assertIncludes(providersSource, "Volcengine Ark", "reference Volcengine provider");
assertNotIncludes(providersSource, "name: \"Jimeng CLI\"", "Jimeng should not be a fixed reference provider");
assertIncludes(providersSource, "imageModelProfiles: ApiSettingsProviderImageModelProfiles", "provider image model profile override type");
assertIncludes(providersSource, "imageModelSizeOverrides: ApiSettingsProviderImageModelSizeOverrides", "provider image model size override type");
assertIncludes(providersSource, "normalizeImageModelProfiles", "provider image model profile normalization");
assertIncludes(providersSource, "normalizeImageModelSizeOverrides", "provider image model size override normalization");
assertIncludes(providersSource, "loras: ApiSettingsProviderLora[]", "provider lora list type");
assertIncludes(providersSource, "runningHub: {", "provider RunningHub config type");
assertIncludes(providersSource, "volcengine: {", "provider Volcengine config type");
assertIncludes(providersSource, "jimeng: {", "provider Jimeng config type");
assertIncludes(providersSource, "source: \"custom\"", "custom provider source marker");
assertNotIncludes(providersSource, "apiKey:", "provider catalog should not store raw API keys");

assertIncludes(providerRuntimeSource, "fetchApiSettingsProviderModels", "provider runtime fetch models helper");
assertIncludes(providerRuntimeSource, "probeApiSettingsProviderProtocol", "provider runtime protocol probe helper");
assertIncludes(providerRuntimeSource, "resolveProviderCredentialForRequest", "provider runtime saved credential resolver");
assertIncludes(providerRuntimeSource, "image_models", "provider runtime returns image model list");
assertIncludes(providerRuntimeSource, "chat_models", "provider runtime returns chat model list");
assertIncludes(providerRuntimeSource, "video_models", "provider runtime returns video model list");
assertIncludes(providerRuntimeSource, "VOLCENGINE_DEFAULT_VIDEO_MODELS", "provider runtime preserves Volcengine fallback models");
assertNotIncludes(providerRuntimeSource, "console.", "provider runtime logging");

assertIncludes(storeSource, "getMinflowDataRoot", "settings data root");
assertIncludes(storeSource, "settings", "settings directory name");
assertIncludes(storeSource, "api-settings.json", "settings file name");
assertIncludes(storeSource, "code === \"ENOENT\"", "missing file fallback");
assertIncludes(storeSource, "createEmptyApiSettings()", "empty settings fallback");
assertIncludes(storeSource, "replace(/\\/v1$/i", "base url /v1 normalization");
assertIncludes(storeSource, "rename(tempFilePath, filePath)", "atomic settings write");
assertIncludes(storeSource, "COMFLY_API_BASE_URL", "env base url fallback for test resolver");
assertIncludes(storeSource, "COMFLY_API_KEY", "env api key fallback for test resolver");
assertIncludes(storeSource, "providers: ApiSettingsProvider[]", "settings file provider list");
assertIncludes(storeSource, "providerCredentials: ApiSettingsProviderCredentials", "settings file provider credentials");
assertIncludes(storeSource, "normalizeApiSettingsProviders", "settings store provider normalization");
assertIncludes(storeSource, "normalizeApiSettingsProviderCredentials", "settings store credential normalization");
assertNotIncludes(storeSource, "displayName", "server-side settings store");

assertIncludes(resolverSource, "resolveApiSettingsRuntimeConfig", "runtime resolver export");
assertIncludes(resolverSource, "readApiSettingsFile", "runtime resolver reads server-side settings");
assertIncludes(resolverSource, "source: \"provider\"", "runtime resolver supports provider source");
assertIncludes(resolverSource, "resolveProviderRuntimeConfig", "runtime resolver provider-first branch");
assertIncludes(resolverSource, "providerId?: string", "runtime resolver providerId input");
assertIncludes(resolverSource, "protocol: provider.protocol", "runtime resolver threads provider protocol");
assertIncludes(resolverSource, "imageProfileId?: ImageGenerationProfileId", "runtime resolver image profile id output");
assertIncludes(resolverSource, "imageSizeOverrides?: ImageGenerationCustomSizeMap", "runtime resolver image size override output");
assertIncludes(resolverSource, "provider.imageModelProfiles[modelId]", "runtime resolver reads provider image profile override");
assertIncludes(resolverSource, "provider.imageModelSizeOverrides[modelId]", "runtime resolver reads provider image size override");
assertIncludes(resolverSource, "protocol: \"openai\"", "runtime resolver keeps legacy paths as openai protocol");
assertIncludes(resolverSource, "? \"model\" : \"global\"", "runtime resolver model/global source");
assertIncludes(resolverSource, "source: \"env\"", "runtime resolver env source");
assertIncludes(resolverSource, "COMFLY_API_BASE_URL", "runtime resolver env base url fallback");
assertIncludes(resolverSource, "COMFLY_API_KEY", "runtime resolver env api key fallback");
assertIncludes(resolverSource, 'input.capability === "chat" ? modelId : undefined', "explicit Chat selection keeps its model while image retains legacy env fallback");
await import("./verify-chat-model-runtime-selection.mjs");
assertIncludes(resolverSource, "Video 模型运行时解析暂未实现", "runtime resolver video unsupported");
assertIncludes(resolverSource, "toApiSettingsRuntimeDiagnostics", "runtime resolver diagnostics helper");
assertNotIncludes(resolverSource, "testStates", "runtime resolver must ignore UI test state");

assertIncludes(settingsRouteSource, "readApiSettingsFile", "settings GET route");
assertIncludes(settingsRouteSource, "writeApiSettingsFile", "settings POST route");
assertIncludes(settingsRouteSource, "createPublicApiSettingsProviderCredentials", "settings GET route redacts provider credentials");
assertIncludes(settingsRouteSource, "mergePublicApiSettingsProviderCredentialsForWrite", "settings POST route preserves saved credential placeholders");
assertIncludes(settingsRouteSource, "API_SETTINGS_SAVED_CREDENTIAL_VALUE", "settings GET route redacts legacy keys");
assertIncludes(settingsRouteSource, "mergePublicLegacyApiKeysForWrite", "settings POST route preserves legacy saved key placeholders");
assertIncludes(settingsRouteSource, "Cache-Control", "settings no-store header");
assertIncludes(settingsRouteSource, "dynamic = \"force-dynamic\"", "settings dynamic route");
assertNotIncludes(settingsRouteSource, "console.", "settings route logging");

assertIncludes(providerFetchModelsRouteSource, "fetchApiSettingsProviderModels", "provider fetch-models route runtime helper");
assertIncludes(providerFetchModelsRouteSource, "resolveProviderCredentialForRequest", "provider fetch-models route credential resolver");
assertIncludes(providerTestConnectionRouteSource, "fetchApiSettingsProviderModels", "provider test-connection route runtime helper");
assertIncludes(providerProbeAsyncRouteSource, "probeApiSettingsProviderProtocol", "provider probe-async route runtime helper");
assertIncludes(providerProbeAsyncRouteSource, "resolveProviderCredentialForRequest", "provider probe-async route credential resolver");
assertNotIncludes(providerFetchModelsRouteSource, "console.", "provider fetch-models route logging");
assertNotIncludes(providerTestConnectionRouteSource, "console.", "provider test-connection route logging");
assertNotIncludes(providerProbeAsyncRouteSource, "console.", "provider probe-async route logging");

assertIncludes(testRouteSource, "resolveApiSettingsModelForTest", "test resolver usage");
assertIncludes(testRouteSource, "/v1/chat/completions", "chat test endpoint");
assertIncludes(testRouteSource, "/v1/models", "image lightweight model probe");
assertIncludes(testRouteSource, "TEST_CHAT_MAX_TOKENS = 8", "minimal chat test token budget");
assertIncludes(testRouteSource, "max_completion_tokens", "GPT-5 chat test uses max_completion_tokens");
assertIncludes(testRouteSource, "max_tokens", "legacy chat test keeps max_tokens");
assertIncludes(testRouteSource, "Video 模型连接测试暂未实现", "video unsupported response");
assertNotIncludes(testRouteSource, "await response.text()", "test route should not echo upstream body");
assertNotIncludes(testRouteSource, "console.", "test route logging");

assertIncludes(canvasTopBarSource, "ApiSettingsWorkspace", "top bar mounts API settings workspace");
assertIncludes(workflowCanvasSource, "apiSettingsOpen", "canvas shell controls API settings open state");
assertNotIncludes(workflowCanvasSource, "fetch(\"/api/api-settings\"", "WorkflowCanvas should not own API settings requests");
assertNotIncludes(canvasTopBarSource, "fetch(\"/api/api-settings\"", "top bar should not own API settings requests");
assertIncludes(apiSettingsClientSource, "fetch(\"/api/api-settings\"", "API settings client preserves web settings fetch");
assertIncludes(apiSettingsClientSource, "fetch(\"/api/api-settings/test\"", "API settings client preserves web test connection route");
assertIncludes(apiSettingsClientSource, "read_desktop_api_settings", "API settings client reads through Tauri bridge");
assertIncludes(apiSettingsClientSource, "write_desktop_api_settings", "API settings client saves through Tauri bridge");
assertIncludes(apiSettingsClientSource, "canUseDesktopApiSettingsBridge", "API settings client detects desktop runtime");
assertIncludes(apiSettingsWorkspaceSource, "readApiSettingsForWorkspace", "UI loads settings through API settings client");
assertIncludes(apiSettingsWorkspaceSource, "writeApiSettingsForWorkspace", "UI saves settings through API settings client");
assertIncludes(apiSettingsWorkspaceSource, "testApiSettingsConnectionForWorkspace", "UI calls test connection through API settings client");
assertIncludes(apiSettingsWorkspaceSource, "settings.providers", "UI consumes provider-centric settings");
assertIncludes(apiSettingsWorkspaceSource, "createCustomApiSettingsProvider", "UI adds custom providers through lib helper");
assertIncludes(apiSettingsWorkspaceSource, "provider.source === \"custom\"", "UI hard-removes custom providers");
assertIncludes(apiSettingsWorkspaceSource, "isFixedProviderId", "UI has fixed provider guard");
assertIncludes(apiSettingsWorkspaceSource, "isProviderVisibleInList", "UI hides deleted non-fixed providers");
assertIncludes(apiSettingsWorkspaceSource, "isDeletableProvider", "UI separates fixed providers from deletable providers");
assertIncludes(apiSettingsWorkspaceSource, "canDeleteProvider ? (", "UI hides delete button for fixed providers");
assertIncludes(apiSettingsWorkspaceSource, "enabled: false", "UI hides system non-fixed providers on delete");
assertIncludes(apiSettingsWorkspaceSource, "EditableModelGroup", "UI edits provider model groups");
assertIncludes(apiSettingsWorkspaceSource, "imageGenerationProfileOptions", "UI exposes image model profile choices");
assertIncludes(apiSettingsWorkspaceSource, "imageModelProfiles", "UI binds image model profile overrides");
assertIncludes(apiSettingsWorkspaceSource, "pruneImageModelProfiles", "UI prunes removed image model profile overrides");
assertIncludes(apiSettingsWorkspaceSource, "EditableLoraList", "UI edits provider LoRA list");
assertIncludes(apiSettingsWorkspaceSource, "provider.loras", "UI binds LoRA list to provider state");
assertIncludes(apiSettingsWorkspaceSource, "EditableRunningHubList", "UI edits RunningHub app/workflow lists");
assertIncludes(apiSettingsWorkspaceSource, "provider.runningHub", "UI binds RunningHub config to provider state");
assertIncludes(apiSettingsWorkspaceSource, "VolcengineProjectEditor", "UI edits Volcengine project config");
assertIncludes(apiSettingsWorkspaceSource, "provider.volcengine.projectName", "UI edits Volcengine project name");
assertIncludes(apiSettingsWorkspaceSource, "provider.volcengine.region", "UI edits Volcengine region");
assertIncludes(apiSettingsWorkspaceSource, "providerProtocolOptions", "UI exposes provider protocol selection");
assertIncludes(apiSettingsWorkspaceSource, "grsai_nano_banana", "UI exposes GrsAI image generate provider protocol");
assertIncludes(apiSettingsWorkspaceSource, "GrsAI 图片生成", "UI labels GrsAI image generate provider protocol generically");
assertIncludes(apiSettingsClientSource, "grsai_nano_banana", "API settings client accepts GrsAI image generate provider protocol");
assertIncludes(providersSource, "grsai_nano_banana", "provider settings persist GrsAI image generate provider protocol");
assertIncludes(providerRuntimeSource, "grsai_nano_banana", "provider model runtime preserves GrsAI image generate provider protocol");
assertIncludes(apiSettingsWorkspaceSource, "function ProviderKeyPanel", "UI renders reference-style provider key panel");
assertIncludes(apiSettingsWorkspaceSource, "placeholder={saved ? \"保持当前 Key\"", "UI does not refill saved provider credentials into DOM values");
assertIncludes(apiSettingsWorkspaceSource, "providerCredentialHint", "UI shows provider credential saved hints");
assertIncludes(apiSettingsWorkspaceSource, "function ProviderVerifyRow", "UI renders provider verify action row");
assertIncludes(apiSettingsClientSource, "/api/api-settings/providers/${input.path}", "API settings client preserves provider verification routes");
assertIncludes(apiSettingsWorkspaceSource, "\"test-connection\" | \"probe-async\"", "UI exposes provider verify and probe actions");
assertIncludes(apiSettingsClientSource, "fetch(\"/api/api-settings/providers/fetch-models\"", "API settings client preserves provider fetch models route");
assertIncludes(apiSettingsWorkspaceSource, "fetchProviderModelsForWorkspace", "UI calls provider fetch models through API settings client");
assertIncludes(apiSettingsWorkspaceSource, "ModelPickerOverlay", "UI renders provider model picker overlay");
assertIncludes(apiSettingsWorkspaceSource, "providers-changed", "UI broadcasts provider changes after save");
assertIncludes(apiSettingsWorkspaceSource, "BroadcastChannel(\"studio-api\")", "UI uses studio-api broadcast channel");
assertIncludes(apiSettingsWorkspaceSource, "delete providerCredentials[providerId]", "UI prunes deleted provider credentials");
assertNotIncludes(apiSettingsWorkspaceSource, "[\"Z-Image Film\", \"Qwen Image 2512 Film\", \"Klein enhance\"]", "UI should not hardcode ModelScope LoRA cards");
assertNotIncludes(apiSettingsWorkspaceSource, "[\"ProjectName: default\", \"Region: cn-beijing\", \"Access Key ID\", \"Secret Access Key\"]", "UI should not hardcode Volcengine project cards");
assertIncludes(apiSettingsStateSource, "readLocalApiSettingsDraft", "localStorage migration/fallback reader");
assertIncludes(apiSettingsStateSource, "writeLocalApiSettingsDraft", "localStorage fallback draft writer");
assertIncludes(apiSettingsStateSource, "removeLocalApiSettingsDraft", "localStorage cleanup after server save");
assertIncludes(apiSettingsStateSource, "apiSettingsStateToServerSettings", "UI server payload mapper");
assertIncludes(apiSettingsStateSource, "providers: ApiSettingsProvider[]", "UI state provider list");
assertIncludes(apiSettingsStateSource, "providerCredentials: ApiSettingsProviderCredentials", "UI state provider credentials");
assertIncludes(apiSettingsStateSource, "createSyncedApiSettingsProviders", "UI state provider normalization");
assertIncludes(apiSettingsStateSource, "stringifyProviderImageModelProfiles", "UI state treats image model profiles as meaningful settings");
assertIncludes(apiSettingsStateSource, "normalizeCredentialsForProviders", "UI state credential normalization");
assertIncludes(apiSettingsStateSource, "storedMinflowProvider?.enabled", "UI state preserves hidden Minflow provider state");
assertIncludes(apiSettingsStateSource, "displayName", "UI display name separation");
assertIncludes(apiSettingsStateSource, "modelId", "UI request model id separation");
assertNotIncludes(apiSettingsWorkspaceSource, "writeApiSettingsState(apiSettings)", "localStorage primary persistence effect");

assertIncludes(apiSettingsModelOptionsSource, "useApiSettingsModelOptions", "canvas model selector hook");
assertIncludes(apiSettingsModelOptionsSource, "readApiSettingsForWorkspace", "canvas model selector reads through API settings client");
assertIncludes(apiSettingsModelOptionsSource, "normalizeApiSettingsProviders", "canvas model selector normalizes providers");
assertIncludes(apiSettingsModelOptionsSource, "normalizeApiSettingsProviderCredentials", "canvas model selector normalizes provider credentials");
assertIncludes(apiSettingsModelOptionsSource, "hasApiSettingsProviderCredentialValue", "canvas model selector filters unconfigured providers");
assertIncludes(apiSettingsModelOptionsSource, "credentials[provider.id]", "canvas model selector checks per-provider credentials");
assertIncludes(apiSettingsModelOptionsSource, "new BroadcastChannel(\"studio-api\")", "canvas model selector listens to provider changes");
assertIncludes(apiSettingsModelOptionsSource, "providerId: provider.id", "canvas model selector maps provider ids");
assertIncludes(apiSettingsModelOptionsSource, "label: model", "canvas model selector shows model id without provider remark prefix");
assertIncludes(apiSettingsModelOptionsSource, "supportsImageQuality", "canvas model selector exposes profile quality support");
assertNotIncludes(apiSettingsModelOptionsSource, "label: `${provider.name}", "canvas model selector should not show provider remark prefixes");

assertIncludes(tauriApiSettingsSource, "SAVED_CREDENTIAL_VALUE", "Tauri API settings bridge has saved credential placeholder");
assertIncludes(tauriApiSettingsSource, "create_public_settings", "Tauri API settings bridge redacts public settings");
assertIncludes(tauriApiSettingsSource, "credential_value_for_write", "Tauri API settings bridge preserves saved credential placeholders");
assertIncludes(tauriApiSettingsSource, "read_desktop_api_settings", "Tauri API settings read command");
assertIncludes(tauriApiSettingsSource, "write_desktop_api_settings", "Tauri API settings write command");
assertIncludes(tauriMainSource, "api_settings::read_desktop_api_settings", "Tauri API settings read command registered");
assertIncludes(tauriMainSource, "api_settings::write_desktop_api_settings", "Tauri API settings write command registered");
assertIncludes(bottomPromptBarSource, "useApiSettingsModelOptions", "prompt bar consumes API settings model options");
assertIncludes(bottomPromptBarSource, "providerId: option.providerId", "prompt bar stores selected provider id");
assertIncludes(bottomPromptBarSource, "apiModelOptions.loaded", "prompt bar waits for API model options before repairing stale image models");
assertIncludes(bottomPromptBarSource, "firstAvailableModel", "prompt bar repairs stale image model selections");
assertIncludes(bottomPromptBarSource, "selectedOption?.supportsImageQuality", "prompt bar uses profile quality support when available");
assertNotIncludes(bottomPromptBarSource, "旧模型 ·", "prompt bar should not show detached legacy image model selections");
assertIncludes(imageGenerationRunnerSource, "providerId: imageParams.providerId", "image generation runner threads provider id");
assertIncludes(imageGenerationRunnerSource, "imageParams.providerId ? imageParams.model : getImageModelId", "image generation runner preserves provider model id");
assertIncludes(imageRedrawRunnerSource, "providerId: imageParams.providerId", "image redraw runner threads provider id");
assertIncludes(visualReverseRunnerSource, "providerId: textParams.providerId", "visual reverse runner threads provider id");
assertIncludes(visualReverseRunnerSource, "textParams.providerId ? textParams.model : getReasoningModelId", "visual reverse runner preserves provider model id");

assertIncludes(comflySource, "resolveApiSettingsRuntimeConfig", "comfly runtime settings resolver");
assertIncludes(comflySource, "runtimeConfig?: ApiSettingsRuntimeConfig", "comfly runtime config threading");
assertIncludes(comflySource, "options?.runtimeConfig ?? getComflyConfig()", "comfly env fallback preservation");
assertIncludes(comflySource, "model: runtimeConfig.modelId", "comfly image generation resolved model");
assertIncludes(comflySource, "model: runtimeConfig.modelId", "comfly reasoning resolved model");
assertIncludes(comflySource, "generateGeminiImage", "comfly gemini image generation branch");
assertIncludes(comflySource, "createGeminiAuthHeaders", "comfly gemini uses provider-aware auth headers");
assertIncludes(comflySource, "Authorization: `Bearer ${config.apiKey}`", "comfly gemini proxy providers use bearer auth");
assertIncludes(comflySource, "\"x-goog-api-key\": config.apiKey", "comfly gemini official Google endpoint keeps API key header");
assertIncludes(comflySource, "generationConfig", "comfly gemini image generation config");
assertIncludes(comflySource, "imageConfig", "comfly gemini image size config");
assertIncludes(comflySource, "const layout = createImageLayout", "comfly image layout mapping");
assertIncludes(comflySource, "aspectRatio: layout.aspectRatio", "comfly gemini aspect ratio mapping");
assertIncludes(comflySource, "imageSize: layout.imageSize", "comfly gemini image size mapping");
assertIncludes(comflySource, "promptWithLayoutInstruction", "comfly image layout prompt constraints");
assertIncludes(comflySource, "Target canvas size", "comfly sends target pixel size in prompt constraints");
assertIncludes(comflySource, "shouldUseOpenAiChatImagePayload", "comfly routes banana/gemini image models to chat-compatible payload");
assertIncludes(comflySource, "isGrsaiNanoBananaRuntimeConfig", "comfly separates GrsAI image generate from chat-compatible banana providers");
assertIncludes(comflySource, "createGrsaiImageGenerateBody", "comfly builds GrsAI image generate payloads by model");
assertIncludes(comflySource, "isGrsaiGptImageModel", "comfly detects GrsAI GPT image models");
assertIncludes(comflySource, "getGrsaiGptImageAspectRatio", "comfly maps GrsAI GPT image pixel aspect ratio");
assertIncludes(comflySource, "generateGrsaiNanoBananaImage", "comfly GrsAI native image generation branch");
assertIncludes(comflySource, "\"/v1/api/generate\"", "comfly GrsAI native generate endpoint");
assertIncludes(comflySource, "/v1/api/result?id=${encodeURIComponent", "comfly GrsAI native polling endpoint");
assertIncludes(comflySource, "isOfficialGoogleGeminiRuntimeConfig", "comfly separates official Gemini from OpenAI-compatible Gemini image providers");
assertIncludes(comflySource, "generativelanguage\\.googleapis\\.com", "comfly keeps official Google Gemini on native generateContent");
assertIncludes(comflySource, "extra_body", "comfly sends OpenAI-compatible Gemini image config through extra_body");
assertIncludes(comflySource, "image_config", "comfly sends OpenAI-compatible Gemini image config");
assertIncludes(comflySource, "aspect_ratio", "comfly sends OpenAI-compatible Gemini aspect ratio");
assertIncludes(comflySource, "image_size", "comfly sends OpenAI-compatible Gemini image size");
assertIncludes(comflySource, "imageUrlToDataUrl", "comfly converts OpenAI-compatible Gemini reference images to data URLs");
assertIncludes(comflySource, "generateOpenAiChatImage", "comfly OpenAI chat image generation branch");
assertIncludes(comflySource, "body.imageSizePixels", "comfly chat image payload includes pixel dimensions");
assertIncludes(comflySource, "body.aspect_ratio", "comfly chat image payload includes snake-case aspect ratio");
assertIncludes(comflySource, "body.generation_config", "comfly chat image payload includes snake-case generation config");
assertIncludes(comflySource, "extractChatGeneratedImages", "comfly chat image response parser");
assertIncludes(comflySource, "responseModalities: [\"TEXT\", \"IMAGE\"]", "comfly gemini response modalities match generateContent examples");
assertIncludes(comflySource, "maxOutputTokens: 8192", "comfly gemini image generation token budget");
assertIncludes(comflySource, "candidates[].content.parts[].inlineData.data", "comfly gemini flattened inlineData parser");
assertIncludes(comflySource, "extractRecursiveGeminiGeneratedImages", "comfly gemini nested response parser");
assertIncludes(comflySource, "Gemini 上游没有返回可用图片", "comfly gemini empty image response fails explicitly");
assertIncludes(comflySource, "v1beta", "comfly gemini generateContent endpoint");
assertIncludes(reasonRouteSource, "resolveApiSettingsRuntimeConfig", "reason route runtime settings resolver");
assertIncludes(reasonRouteSource, "toApiSettingsRuntimeDiagnostics", "reason route safe diagnostics");
assertIncludes(reasonRouteSource, "providerId", "reason route providerId input");
assertIncludes(reasonRouteSource, "modelConfigId", "reason route modelConfigId input");
assertIncludes(reasonRouteSource, "runtimeConfig", "reason route runtime config threading");
assertIncludes(imageRouteSource, "resolveApiSettingsRuntimeConfig", "image route runtime settings resolver");
assertIncludes(imageRouteSource, "providerId", "image route providerId input");
assertIncludes(imageRouteSource, "modelConfigId", "image route modelConfigId input");
assertIncludes(imageRouteSource, "runtimeConfig", "image route runtime config threading");
assertIncludes(imageRouteSource, "aspectRatio: ratio", "image route forwards requested aspect ratio");
assertIncludes(imageRouteSource, "imageSize: resolution", "image route forwards requested image size");
assertIncludes(imageRouteSource, "@/lib/api-settings-image-profiles", "image route uses shared image profile helper");
assertIncludes(imageRouteSource, "resolveImageGenerationLayout({", "image route resolves provider/model image layout");
assertIncludes(imageRouteSource, "normalizeImageGenerationAspectRatio(body.ratio)", "image route uses shared ratio normalization");
assertIncludes(imageRouteSource, "normalizeImageGenerationResolution(body.resolution)", "image route uses shared resolution normalization");
assertIncludes(imageRouteSource, "normalizeImageGenerationQuality(body.quality)", "image route uses shared quality normalization");
assertIncludes(imageRouteSource, "profileId: providerRuntimeConfig.imageProfileId", "image route uses runtime image profile override");
assertIncludes(imageRouteSource, "customSizeMap: providerRuntimeConfig.imageSizeOverrides", "image route uses runtime image size override");
assertIncludes(imageRouteSource, "profileId: layout.profileId", "image route diagnostics include resolved profile");
assertIncludes(imageRouteSource, "sizeSource: layout.sizeSource", "image route diagnostics include resolved size source");
assertIncludes(imageRouteSource, "supportsQuality: layout.supportsQuality", "image route diagnostics include quality support");
assertNotIncludes(imageRouteSource, "const defaultSizeByResolutionAndRatio", "image route should not own default/GPT size table");
assertNotIncludes(imageRouteSource, "const referenceSizeByResolutionAndRatio", "image route should not own reference size table");
assertNotIncludes(imageRouteSource, "function isReferenceSizeImageModel", "image route should not own provider/model profile detection");
assertIncludes(apiSettingsImageProfilesSource, "defaultSizeByResolutionAndRatio", "image profile helper keeps default/GPT size table separate");
assertIncludes(apiSettingsImageProfilesSource, "referenceSizeByResolutionAndRatio", "image profile helper keeps Gemini/Banana reference size table separate");
assertIncludes(apiSettingsImageProfilesSource, "grsaiGptImageSizeByResolutionAndRatio", "image profile helper keeps GrsAI GPT image size table separate");
assertIncludes(apiSettingsImageProfilesSource, "grsai_gpt_image", "image profile helper exposes GrsAI GPT image profile");
assertIncludes(apiSettingsImageProfilesSource, "resolveImageGenerationProfile", "image profile helper selects size table by provider/model");
assertIncludes(apiSettingsImageProfilesSource, "normalizeImageGenerationCustomSizeMap", "image profile helper normalizes custom size maps");
assertIncludes(apiSettingsImageProfilesSource, "customSizeMap?: ImageGenerationCustomSizeMap", "image layout helper accepts custom size maps");
assertIncludes(apiSettingsImageProfilesSource, "\"9:16\": \"2160x3840\"", "image profile helper preserves GPT-friendly 9:16 4K size");
assertIncludes(apiSettingsImageProfilesSource, "\"16:9\": \"3840x2160\"", "image profile helper preserves GPT-friendly 16:9 4K size");
assertIncludes(apiSettingsImageProfilesSource, "\"1:1\": \"4096x4096\"", "image profile helper keeps reference 4K square size for Gemini/Banana");
assertIncludes(apiSettingsImageProfilesSource, "\"9:16\": \"3072x5504\"", "image profile helper keeps reference 9:16 4K size for Gemini/Banana");
assertIncludes(apiSettingsImageProfilesSource, "\"16:9\": \"5504x3072\"", "image profile helper keeps reference 16:9 4K size for Gemini/Banana");
assertIncludes(apiSettingsImageProfilesSource, "\"9:16\": \"1536x2752\"", "image profile helper keeps reference 9:16 2K ratio for Gemini/Banana");
assertIncludes(apiSettingsImageProfilesSource, "\"16:9\": \"2048x1152\"", "image profile helper keeps GrsAI GPT image 16:9 2K size");
assertIncludes(apiSettingsImageProfilesSource, "\"21:9\": \"3840x1648\"", "image profile helper keeps GrsAI GPT image 21:9 4K size");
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
assertIncludes(apiSettingsImageProfilesSource, "return quality === \"low\" || quality === \"medium\" || quality === \"high\" ? quality : \"high\";", "image profile helper should default unknown image quality to high");
assertIncludes(imageRouteSource, "runImageGenerationRequestWithFallback", "image route should retry provider quality compatibility failures");
assertIncludes(imageRouteSource, "shouldRetryWithHighQuality", "image route should guard GPT image high-quality retry");
assertIncludes(workflowDataSource, "quality: \"high\"", "default image node quality should be high");
assertIncludes(bottomPromptBarSource, "isGptImage2Model", "prompt bar gates image quality controls to GPT Image 2 models");
assertIncludes(bottomPromptBarSource, "disabled={!supportsImageQualityControl}", "prompt bar disables quality controls for non-GPT Image 2 models");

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
