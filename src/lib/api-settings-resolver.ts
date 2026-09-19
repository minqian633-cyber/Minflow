import { API_SETTINGS_DEFAULT_MODELS, type ApiSettingsDefaultModel, type ApiSettingsTab } from "./api-settings-defaults";
import type { ImageGenerationCustomSizeMap, ImageGenerationProfileId } from "./api-settings-image-profiles";
import type { ApiSettingsProviderProtocol } from "./api-settings-providers";
import { normalizeApiSettingsBaseUrl, readApiSettingsFile, type ApiSettingsFile, type ApiSettingsStoredModel } from "./api-settings-store";

export type ApiSettingsRuntimeSource = "provider" | "model" | "global" | "env";
export type ApiSettingsRuntimeResolveFailureStatus = "missing_config" | "missing_model" | "unsupported";

export type ApiSettingsRuntimeResolveInput = {
  capability: ApiSettingsTab;
  providerId?: string;
  modelConfigId?: string;
  requestedModelId?: string;
  allowEnvFallback?: boolean;
};

export type ApiSettingsRuntimeConfig = {
  ok: true;
  source: ApiSettingsRuntimeSource;
  capability: ApiSettingsTab;
  providerId?: string;
  modelConfigId?: string;
  protocol: ApiSettingsProviderProtocol;
  modelId: string;
  imageProfileId?: ImageGenerationProfileId;
  imageSizeOverrides?: ImageGenerationCustomSizeMap;
  baseUrl: string;
  apiKey: string;
};

export type ApiSettingsRuntimeResolveFailure = {
  ok: false;
  status: ApiSettingsRuntimeResolveFailureStatus;
  message: string;
};

export type ApiSettingsRuntimeResolveResult = ApiSettingsRuntimeConfig | ApiSettingsRuntimeResolveFailure;

function getDefaultModels(capability: ApiSettingsTab) {
  return API_SETTINGS_DEFAULT_MODELS[capability];
}

function getDefaultModel(capability: ApiSettingsTab, modelConfigId: string | undefined) {
  if (!modelConfigId) return undefined;
  return getDefaultModels(capability).find((model) => model.id === modelConfigId);
}

function getFirstDefaultModel(capability: ApiSettingsTab) {
  return getDefaultModels(capability)[0];
}

function normalizeModelId(value: string | undefined) {
  return value?.trim() ?? "";
}

function findDefaultModelByRequestedModel(capability: ApiSettingsTab, requestedModelId: string | undefined) {
  const normalized = normalizeModelId(requestedModelId).toLowerCase();
  if (!normalized) return undefined;

  return getDefaultModels(capability).find((model) => {
    return (
      model.id.toLowerCase() === normalized ||
      model.defaultModelId.toLowerCase() === normalized ||
      model.displayName.toLowerCase() === normalized
    );
  });
}

function readStoredModel(settings: ApiSettingsFile, capability: ApiSettingsTab, modelConfigId: string | undefined) {
  if (!modelConfigId) return undefined;
  return settings.models[capability][modelConfigId];
}

function hasKnownModel(settings: ApiSettingsFile, capability: ApiSettingsTab, modelConfigId: string | undefined) {
  return Boolean(getDefaultModel(capability, modelConfigId) || readStoredModel(settings, capability, modelConfigId));
}

function selectModel(input: {
  settings: ApiSettingsFile;
  capability: ApiSettingsTab;
  modelConfigId?: string;
  requestedModelId?: string;
}): {
  modelConfigId?: string;
  defaultModel?: ApiSettingsDefaultModel;
  storedModel?: ApiSettingsStoredModel;
  customRequestedModelId?: string;
  explicitModelConfigMissing: boolean;
} {
  const requestedModel = normalizeModelId(input.requestedModelId);

  if (input.modelConfigId) {
    const modelConfigId = input.modelConfigId.trim();
    return {
      modelConfigId,
      defaultModel: getDefaultModel(input.capability, modelConfigId),
      storedModel: readStoredModel(input.settings, input.capability, modelConfigId),
      explicitModelConfigMissing: !hasKnownModel(input.settings, input.capability, modelConfigId),
    };
  }

  const matchedDefaultModel = findDefaultModelByRequestedModel(input.capability, requestedModel);
  if (matchedDefaultModel) {
    return {
      modelConfigId: matchedDefaultModel.id,
      defaultModel: matchedDefaultModel,
      storedModel: readStoredModel(input.settings, input.capability, matchedDefaultModel.id),
      explicitModelConfigMissing: false,
    };
  }

  const selectedModelId = input.settings.selectedModelIds[input.capability]?.trim();
  if (selectedModelId && hasKnownModel(input.settings, input.capability, selectedModelId)) {
    return {
      modelConfigId: selectedModelId,
      defaultModel: getDefaultModel(input.capability, selectedModelId),
      storedModel: readStoredModel(input.settings, input.capability, selectedModelId),
      customRequestedModelId: requestedModel || undefined,
      explicitModelConfigMissing: false,
    };
  }

  const firstDefaultModel = getFirstDefaultModel(input.capability);
  if (firstDefaultModel) {
    return {
      modelConfigId: firstDefaultModel.id,
      defaultModel: firstDefaultModel,
      storedModel: readStoredModel(input.settings, input.capability, firstDefaultModel.id),
      customRequestedModelId: requestedModel || undefined,
      explicitModelConfigMissing: false,
    };
  }

  return {
    customRequestedModelId: requestedModel || undefined,
    explicitModelConfigMissing: false,
  };
}

function getEnvModelId(capability: ApiSettingsTab) {
  if (capability === "chat") return process.env.COMFLY_REASONING_MODEL?.trim() || "gpt-5.5";
  if (capability === "image") return process.env.COMFLY_IMAGE_MODEL?.trim() || "gpt-image-2";
  return "";
}

function resolveEnvFallback(input: {
  capability: ApiSettingsTab;
  requestedModelId?: string;
  allowEnvFallback: boolean;
}): ApiSettingsRuntimeResolveResult {
  if (!input.allowEnvFallback) {
    return {
      ok: false,
      status: "missing_config",
      message: "缺少 API 地址、API Key 或模型 ID。",
    };
  }

  const baseUrl = normalizeApiSettingsBaseUrl(process.env.COMFLY_API_BASE_URL);
  const apiKey = process.env.COMFLY_API_KEY?.trim() || "";
  const modelId = input.requestedModelId?.trim() || getEnvModelId(input.capability);

  if (!baseUrl || !apiKey || !modelId) {
    return {
      ok: false,
      status: "missing_config",
      message: "缺少 API 地址、API Key 或模型 ID。",
    };
  }

  return {
    ok: true,
    source: "env",
    capability: input.capability,
    protocol: "openai",
    modelId,
    baseUrl,
    apiKey,
  };
}

function getProviderApiKey(settings: ApiSettingsFile, providerId: string) {
  const credential = settings.providerCredentials[providerId];
  if (!credential) return "";
  if (providerId === "runninghub") return credential.apiKey.trim() || credential.walletApiKey.trim();
  return credential.apiKey.trim();
}

function resolveProviderRuntimeConfig(input: {
  settings: ApiSettingsFile;
  capability: ApiSettingsTab;
  providerId: string;
  requestedModelId?: string;
}): ApiSettingsRuntimeResolveResult | null {
  const providerId = input.providerId.trim();
  if (!providerId) return null;

  const provider = input.settings.providers.find((item) => item.id === providerId && item.enabled !== false);
  if (!provider) {
    return {
      ok: false,
      status: "missing_model",
      message: "找不到当前 API 平台。",
    };
  }

  const modelId = normalizeModelId(input.requestedModelId) || provider.modelGroups[input.capability][0]?.trim() || "";
  const imageProfileId = input.capability === "image" && modelId ? provider.imageModelProfiles[modelId] : undefined;
  const imageSizeOverrides = input.capability === "image" && modelId ? provider.imageModelSizeOverrides[modelId] : undefined;
  const baseUrl = normalizeApiSettingsBaseUrl(provider.baseUrl);
  const apiKey = getProviderApiKey(input.settings, provider.id);

  if (!modelId || !baseUrl || !apiKey) {
    return {
      ok: false,
      status: "missing_config",
      message: "当前 API 平台缺少 API 地址、API Key 或模型 ID。",
    };
  }

  return {
    ok: true,
    source: "provider",
    capability: input.capability,
    providerId: provider.id,
    protocol: provider.protocol,
    modelId,
    ...(imageProfileId ? { imageProfileId } : {}),
    ...(imageSizeOverrides ? { imageSizeOverrides } : {}),
    baseUrl,
    apiKey,
  };
}

export async function resolveApiSettingsRuntimeConfig(
  input: ApiSettingsRuntimeResolveInput
): Promise<ApiSettingsRuntimeResolveResult> {
  if (input.capability === "video" && input.providerId) {
    const { settings } = await readApiSettingsFile();
    const providerResolved = resolveProviderRuntimeConfig({
      settings,
      capability: input.capability,
      providerId: input.providerId,
      requestedModelId: input.requestedModelId,
    });
    if (providerResolved) return providerResolved;
  }

  if (input.capability === "video") {
    return {
      ok: false,
      status: "unsupported",
      message: "Video 模型运行时解析暂未实现。",
    };
  }

  const { settings } = await readApiSettingsFile();
  const allowEnvFallback = input.allowEnvFallback !== false;
  const providerResolved = input.providerId
    ? resolveProviderRuntimeConfig({
        settings,
        capability: input.capability,
        providerId: input.providerId,
        requestedModelId: input.requestedModelId,
      })
    : null;
  if (providerResolved) return providerResolved;

  const selectedModel = selectModel({
    settings,
    capability: input.capability,
    modelConfigId: input.modelConfigId,
    requestedModelId: input.requestedModelId,
  });

  if (selectedModel.explicitModelConfigMissing) {
    return {
      ok: false,
      status: "missing_model",
      message: "找不到当前模型配置。",
    };
  }

  const modelId =
    selectedModel.customRequestedModelId ||
    selectedModel.storedModel?.modelId.trim() ||
    selectedModel.defaultModel?.defaultModelId.trim() ||
    normalizeModelId(input.requestedModelId);
  const modelBaseUrl = normalizeApiSettingsBaseUrl(selectedModel.storedModel?.baseUrl);
  const modelApiKey = selectedModel.storedModel?.apiKey.trim() || "";
  const globalBaseUrl = normalizeApiSettingsBaseUrl(settings.global.baseUrl);
  const globalApiKey = settings.global.apiKey.trim();
  const baseUrl = modelBaseUrl || globalBaseUrl;
  const apiKey = modelApiKey || globalApiKey;

  if (baseUrl && apiKey && modelId) {
    return {
      ok: true,
      source: modelBaseUrl || modelApiKey ? "model" : "global",
      capability: input.capability,
      ...(selectedModel.modelConfigId ? { modelConfigId: selectedModel.modelConfigId } : {}),
      protocol: "openai",
      modelId,
      baseUrl,
      apiKey,
    };
  }

  const envFallback = resolveEnvFallback({
    capability: input.capability,
    requestedModelId: input.modelConfigId
      ? input.capability === "chat" ? modelId : undefined
      : normalizeModelId(input.requestedModelId),
    allowEnvFallback,
  });

  if (envFallback.ok && selectedModel.modelConfigId) {
    return {
      ...envFallback,
      modelConfigId: selectedModel.modelConfigId,
    };
  }

  return envFallback;
}

export function toApiSettingsRuntimeDiagnostics(config: ApiSettingsRuntimeConfig) {
  return {
    apiSettingsSource: config.source,
    resolvedModelId: config.modelId,
    protocol: config.protocol,
    ...(config.imageProfileId ? { imageProfileId: config.imageProfileId } : {}),
    ...(config.imageSizeOverrides ? { hasImageSizeOverrides: true } : {}),
    ...(config.providerId ? { providerId: config.providerId } : {}),
    ...(config.modelConfigId ? { modelConfigId: config.modelConfigId } : {}),
  };
}
