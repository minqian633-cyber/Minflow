import { API_SETTINGS_DEFAULT_MODELS, API_SETTINGS_TABS, type ApiSettingsTab } from "@/lib/api-settings-defaults";
import {
  hasApiSettingsProviderCredentialValue,
  normalizeApiSettingsProviderCredentials,
  type ApiSettingsProviderCredentials,
} from "@/lib/api-settings-credentials";
import {
  createDefaultApiSettingsProviders,
  normalizeApiSettingsProviders,
  type ApiSettingsProvider,
  type ApiSettingsProviderSeed,
} from "@/lib/api-settings-providers";

export type ApiSettingsModel = {
  id: string;
  displayName: string;
  modelId: string;
  typeLabel: string;
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
};

export type ApiSettingsState = {
  selectedModelIds: Record<ApiSettingsTab, string>;
  globalBaseUrl: string;
  globalApiKey: string;
  models: Record<ApiSettingsTab, ApiSettingsModel[]>;
  providers: ApiSettingsProvider[];
  providerCredentials: ApiSettingsProviderCredentials;
};

export type ApiSettingsNotice = {
  tone: "info" | "success" | "warning" | "error";
  text: string;
} | null;

export type ApiSettingsSaveState = "idle" | "saving" | "saved" | "error";

export type ApiSettingsTestState = {
  status: "idle" | "testing" | "success" | "failure";
  message?: string;
};

export type ApiSettingsSection = string;

export const apiSettingsTabs = API_SETTINGS_TABS;
export const apiSettingsModelDefaults = API_SETTINGS_DEFAULT_MODELS;

const API_SETTINGS_STORAGE_KEY = "minflow.workflow.apiSettings.v1";

type ApiSettingsDefaultModel = (typeof API_SETTINGS_DEFAULT_MODELS)[ApiSettingsTab][number];

export function getApiSettingsTypeLabel(tab: ApiSettingsTab) {
  return apiSettingsTabs.find((item) => item.id === tab)?.label ?? tab;
}

export function getDefaultApiSettingsModel(tab: ApiSettingsTab, modelId: string) {
  return apiSettingsModelDefaults[tab].find((model) => model.id === modelId);
}

export function getApiSettingsModelKey(tab: ApiSettingsTab, modelId: string) {
  return `${tab}:${modelId}`;
}

function createApiSettingsModel(tab: ApiSettingsTab, defaultModel: ApiSettingsDefaultModel): ApiSettingsModel {
  return {
    id: defaultModel.id,
    displayName: defaultModel.displayName,
    modelId: defaultModel.defaultModelId,
    typeLabel: getApiSettingsTypeLabel(tab),
    enabled: true,
    apiKey: "",
    baseUrl: "",
  };
}

export function createDefaultApiSettingsState(): ApiSettingsState {
  const settings = {
    selectedModelIds: {
      chat: apiSettingsModelDefaults.chat[0]?.id ?? "",
      image: apiSettingsModelDefaults.image[0]?.id ?? "",
      video: "",
    },
    globalBaseUrl: "",
    globalApiKey: "",
    models: {
      chat: apiSettingsModelDefaults.chat.map((model) => createApiSettingsModel("chat", model)),
      image: apiSettingsModelDefaults.image.map((model) => createApiSettingsModel("image", model)),
      video: apiSettingsModelDefaults.video.map((model) => createApiSettingsModel("video", model)),
    },
  };

  return {
    ...settings,
    providers: createSyncedApiSettingsProviders([], createProviderSeedFromStateParts(settings.globalBaseUrl, settings.models)),
    providerCredentials: {},
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStringField(source: Record<string, unknown>, key: string, fallback: string) {
  const value = source[key];
  return typeof value === "string" ? value.trim() : fallback;
}

function readBooleanField(source: Record<string, unknown>, key: string, fallback: boolean) {
  const value = source[key];
  return typeof value === "boolean" ? value : fallback;
}

function normalizeApiSettingsBaseUrlForClient(value: string | undefined) {
  const trimmed = value?.trim().replace(/\/+$/, "") ?? "";
  if (!trimmed) return "";

  return trimmed.replace(/\/v1$/i, "");
}

function normalizeLoadedApiSettingsModelId(value: unknown, defaultModel: ApiSettingsDefaultModel) {
  const modelId = typeof value === "string" ? value.trim() : "";
  if (!modelId || modelId === defaultModel.displayName) return defaultModel.defaultModelId;

  return modelId;
}

function createProviderSeedFromStateParts(globalBaseUrl: string, models: Record<ApiSettingsTab, ApiSettingsModel[]>): ApiSettingsProviderSeed {
  return {
    global: {
      baseUrl: globalBaseUrl,
    },
    models: {
      chat: Object.fromEntries(models.chat.map((model) => [model.id, { modelId: model.modelId, enabled: model.enabled }])),
      image: Object.fromEntries(models.image.map((model) => [model.id, { modelId: model.modelId, enabled: model.enabled }])),
      video: Object.fromEntries(models.video.map((model) => [model.id, { modelId: model.modelId, enabled: model.enabled }])),
    },
  };
}

function createProviderSeedFromServerParts(
  global: Record<string, unknown>,
  models: Record<ApiSettingsTab, Record<string, { modelId: string; enabled: boolean }>>
): ApiSettingsProviderSeed {
  return {
    global: {
      baseUrl: readStringField(global, "baseUrl", ""),
    },
    models,
  };
}

function createSyncedApiSettingsProviders(value: unknown, seed: ApiSettingsProviderSeed): ApiSettingsProvider[] {
  const normalized = normalizeApiSettingsProviders(value, seed);
  const syncedMinflowProvider = createDefaultApiSettingsProviders(seed).find((provider) => provider.id === "minflow");
  if (!syncedMinflowProvider) return normalized;

  const storedMinflowProvider = normalized.find((provider) => provider.id === "minflow");
  return [
    {
      ...syncedMinflowProvider,
      enabled: storedMinflowProvider?.enabled ?? syncedMinflowProvider.enabled,
    },
    ...normalized.filter((provider) => provider.id !== "minflow"),
  ];
}

function normalizeCredentialsForProviders(value: unknown, providers: ApiSettingsProvider[]) {
  return normalizeApiSettingsProviderCredentials(
    value,
    providers.map((provider) => provider.id)
  );
}

function normalizeLegacyApiSettingsModels(value: unknown, tab: ApiSettingsTab): ApiSettingsModel[] {
  const storedModels = isPlainObject(value) && Array.isArray(value[tab]) ? value[tab] : [];
  return apiSettingsModelDefaults[tab].map((defaultModel, index) => {
    const storedById = storedModels.find((item) => isPlainObject(item) && item.id === defaultModel.id);
    const storedModel = isPlainObject(storedById) ? storedById : isPlainObject(storedModels[index]) ? storedModels[index] : null;
    const baseModel = createApiSettingsModel(tab, defaultModel);
    if (!storedModel) return baseModel;
    return {
      ...baseModel,
      enabled: readBooleanField(storedModel, "enabled", true),
      modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
      apiKey: readStringField(storedModel, "apiKey", ""),
      baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
    };
  });
}

function normalizeLocalApiSettingsState(value: unknown): ApiSettingsState {
  const fallback = createDefaultApiSettingsState();
  if (!isPlainObject(value)) return fallback;

  const selectedModelIdsSource = isPlainObject(value.selectedModelIds) ? value.selectedModelIds : {};
  const models = {
    chat: normalizeLegacyApiSettingsModels(value.models, "chat"),
    image: normalizeLegacyApiSettingsModels(value.models, "image"),
    video: normalizeLegacyApiSettingsModels(value.models, "video"),
  };
  const selectedModelIds = {
    chat: readStringField(selectedModelIdsSource, "chat", fallback.selectedModelIds.chat),
    image: readStringField(selectedModelIdsSource, "image", fallback.selectedModelIds.image),
    video: readStringField(selectedModelIdsSource, "video", fallback.selectedModelIds.video),
  };
  const globalBaseUrl = normalizeApiSettingsBaseUrlForClient(readStringField(value, "globalBaseUrl", ""));
  const providers = createSyncedApiSettingsProviders(value.providers, createProviderSeedFromStateParts(globalBaseUrl, models));

  return {
    selectedModelIds: {
      chat: models.chat.some((model) => model.id === selectedModelIds.chat) ? selectedModelIds.chat : fallback.selectedModelIds.chat,
      image: models.image.some((model) => model.id === selectedModelIds.image) ? selectedModelIds.image : fallback.selectedModelIds.image,
      video: models.video.some((model) => model.id === selectedModelIds.video) ? selectedModelIds.video : fallback.selectedModelIds.video,
    },
    globalBaseUrl,
    globalApiKey: readStringField(value, "globalApiKey", ""),
    models,
    providers,
    providerCredentials: normalizeCredentialsForProviders(value.providerCredentials, providers),
  };
}

function readServerApiSettingsModel(modelsSource: Record<string, unknown>, tab: ApiSettingsTab, modelId: string) {
  const tabModels = isPlainObject(modelsSource[tab]) ? modelsSource[tab] : {};
  const storedModel = tabModels[modelId];
  return isPlainObject(storedModel) ? storedModel : {};
}

export function apiSettingsStateFromServerSettings(value: unknown): ApiSettingsState {
  const fallback = createDefaultApiSettingsState();
  if (!isPlainObject(value)) return fallback;

  const global = isPlainObject(value.global) ? value.global : {};
  const selectedModelIdsSource = isPlainObject(value.selectedModelIds) ? value.selectedModelIds : {};
  const modelsSource = isPlainObject(value.models) ? value.models : {};
  const models = {
    chat: apiSettingsModelDefaults.chat.map((defaultModel) => {
      const storedModel = readServerApiSettingsModel(modelsSource, "chat", defaultModel.id);
      return {
        ...createApiSettingsModel("chat", defaultModel),
        enabled: readBooleanField(storedModel, "enabled", true),
        modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
        baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
        apiKey: readStringField(storedModel, "apiKey", ""),
      };
    }),
    image: apiSettingsModelDefaults.image.map((defaultModel) => {
      const storedModel = readServerApiSettingsModel(modelsSource, "image", defaultModel.id);
      return {
        ...createApiSettingsModel("image", defaultModel),
        enabled: readBooleanField(storedModel, "enabled", true),
        modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
        baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
        apiKey: readStringField(storedModel, "apiKey", ""),
      };
    }),
    video: apiSettingsModelDefaults.video.map((defaultModel) => {
      const storedModel = readServerApiSettingsModel(modelsSource, "video", defaultModel.id);
      return {
        ...createApiSettingsModel("video", defaultModel),
        enabled: readBooleanField(storedModel, "enabled", true),
        modelId: normalizeLoadedApiSettingsModelId(storedModel.modelId, defaultModel),
        baseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(storedModel, "baseUrl", "")),
        apiKey: readStringField(storedModel, "apiKey", ""),
      };
    }),
  };
  const serverModels = {
    chat: Object.fromEntries(models.chat.map((model) => [model.id, { modelId: model.modelId, enabled: model.enabled }])),
    image: Object.fromEntries(models.image.map((model) => [model.id, { modelId: model.modelId, enabled: model.enabled }])),
    video: Object.fromEntries(models.video.map((model) => [model.id, { modelId: model.modelId, enabled: model.enabled }])),
  };
  const selectedModelIds = {
    chat: readStringField(selectedModelIdsSource, "chat", fallback.selectedModelIds.chat),
    image: readStringField(selectedModelIdsSource, "image", fallback.selectedModelIds.image),
    video: readStringField(selectedModelIdsSource, "video", fallback.selectedModelIds.video),
  };
  const providers = createSyncedApiSettingsProviders(value.providers, createProviderSeedFromServerParts(global, serverModels));

  return {
    selectedModelIds: {
      chat: models.chat.some((model) => model.id === selectedModelIds.chat) ? selectedModelIds.chat : fallback.selectedModelIds.chat,
      image: models.image.some((model) => model.id === selectedModelIds.image) ? selectedModelIds.image : fallback.selectedModelIds.image,
      video: models.video.some((model) => model.id === selectedModelIds.video) ? selectedModelIds.video : fallback.selectedModelIds.video,
    },
    globalBaseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(global, "baseUrl", "")),
    globalApiKey: readStringField(global, "apiKey", ""),
    models,
    providers,
    providerCredentials: normalizeCredentialsForProviders(value.providerCredentials, providers),
  };
}

export function apiSettingsStateToServerSettings(settings: ApiSettingsState) {
  const models = {
    chat: Object.fromEntries(
      settings.models.chat.map((model) => [
        model.id,
        {
          enabled: model.enabled,
          modelId: model.modelId.trim(),
          baseUrl: normalizeApiSettingsBaseUrlForClient(model.baseUrl),
          apiKey: model.apiKey.trim(),
        },
      ])
    ),
    image: Object.fromEntries(
      settings.models.image.map((model) => [
        model.id,
        {
          enabled: model.enabled,
          modelId: model.modelId.trim(),
          baseUrl: normalizeApiSettingsBaseUrlForClient(model.baseUrl),
          apiKey: model.apiKey.trim(),
        },
      ])
    ),
    video: Object.fromEntries(
      settings.models.video.map((model) => [
        model.id,
        {
          enabled: model.enabled,
          modelId: model.modelId.trim(),
          baseUrl: normalizeApiSettingsBaseUrlForClient(model.baseUrl),
          apiKey: model.apiKey.trim(),
        },
      ])
    ),
  };
  const providerSeed = {
    global: {
      baseUrl: normalizeApiSettingsBaseUrlForClient(settings.globalBaseUrl),
    },
    models,
  };
  const providers = createSyncedApiSettingsProviders(settings.providers, providerSeed);

  return {
    version: 1,
    global: {
      baseUrl: normalizeApiSettingsBaseUrlForClient(settings.globalBaseUrl),
      apiKey: settings.globalApiKey.trim(),
    },
    selectedModelIds: settings.selectedModelIds,
    models,
    providers,
    providerCredentials: normalizeCredentialsForProviders(settings.providerCredentials, providers),
    updatedAt: "",
  };
}

function stringifyProviderModelGroups(provider: ApiSettingsProvider) {
  return JSON.stringify(provider.modelGroups);
}

function stringifyProviderImageModelProfiles(provider: ApiSettingsProvider) {
  return JSON.stringify(provider.imageModelProfiles);
}

function stringifyProviderImageModelSizeOverrides(provider: ApiSettingsProvider) {
  return JSON.stringify(provider.imageModelSizeOverrides);
}

function hasMeaningfulProviderList(providers: ApiSettingsProvider[], defaultProviders: ApiSettingsProvider[]) {
  const defaultById = new Map(defaultProviders.map((provider) => [provider.id, provider]));

  for (const provider of providers) {
    if (provider.id === "minflow") continue;
    const defaultProvider = defaultById.get(provider.id);
    if (!defaultProvider || provider.source === "custom") return true;
    if (provider.enabled !== defaultProvider.enabled) return true;
    if (provider.name !== defaultProvider.name) return true;
    if (provider.mark !== defaultProvider.mark) return true;
    if (provider.baseUrl !== defaultProvider.baseUrl) return true;
    if (provider.protocol !== defaultProvider.protocol) return true;
    if (provider.keyLabel !== defaultProvider.keyLabel) return true;
    if (JSON.stringify(provider.tags) !== JSON.stringify(defaultProvider.tags)) return true;
    if (JSON.stringify(provider.capabilities) !== JSON.stringify(defaultProvider.capabilities)) return true;
    if (stringifyProviderModelGroups(provider) !== stringifyProviderModelGroups(defaultProvider)) return true;
    if (stringifyProviderImageModelProfiles(provider) !== stringifyProviderImageModelProfiles(defaultProvider)) return true;
    if (stringifyProviderImageModelSizeOverrides(provider) !== stringifyProviderImageModelSizeOverrides(defaultProvider)) return true;
  }

  return false;
}

function hasMeaningfulProviderCredentials(credentials: ApiSettingsProviderCredentials) {
  return Object.values(credentials).some((credential) => hasApiSettingsProviderCredentialValue(credential));
}

export function hasMeaningfulServerApiSettings(value: unknown) {
  if (!isPlainObject(value)) return false;

  const global = isPlainObject(value.global) ? value.global : {};
  if (readStringField(global, "baseUrl", "") || readStringField(global, "apiKey", "")) return true;

  const selectedModelIds = isPlainObject(value.selectedModelIds) ? value.selectedModelIds : {};
  if (
    readStringField(selectedModelIds, "chat", "") ||
    readStringField(selectedModelIds, "image", "") ||
    readStringField(selectedModelIds, "video", "")
  ) {
    return true;
  }

  const models = isPlainObject(value.models) ? value.models : {};
  for (const tab of apiSettingsTabs) {
    const tabModelsCandidate = models[tab.id];
    const tabModels: Record<string, unknown> = isPlainObject(tabModelsCandidate) ? tabModelsCandidate : {};
    for (const storedModel of Object.values(tabModels)) {
      if (!isPlainObject(storedModel)) continue;
      if (
        readStringField(storedModel, "modelId", "") ||
        readStringField(storedModel, "baseUrl", "") ||
        readStringField(storedModel, "apiKey", "")
      ) {
        return true;
      }
    }
  }

  const defaultProviders = createDefaultApiSettingsState().providers;
  if (hasMeaningfulProviderList(normalizeApiSettingsProviders(value.providers), defaultProviders)) return true;
  if (hasMeaningfulProviderCredentials(normalizeApiSettingsProviderCredentials(value.providerCredentials))) return true;

  return false;
}

export function hasMeaningfulApiSettingsState(settings: ApiSettingsState) {
  const defaultState = createDefaultApiSettingsState();
  if (settings.globalBaseUrl.trim() || settings.globalApiKey.trim()) return true;

  for (const tab of apiSettingsTabs) {
    const defaultSelectedModelId = defaultState.selectedModelIds[tab.id];
    if (settings.selectedModelIds[tab.id] && settings.selectedModelIds[tab.id] !== defaultSelectedModelId) return true;

    for (const model of settings.models[tab.id]) {
      const defaultModel = getDefaultApiSettingsModel(tab.id, model.id);
      const defaultModelId = defaultModel?.defaultModelId ?? "";
      if (model.baseUrl.trim() || model.apiKey.trim()) return true;
      if (model.modelId.trim() && model.modelId.trim() !== defaultModelId && model.modelId.trim() !== defaultModel?.displayName) return true;
    }
  }

  if (hasMeaningfulProviderList(settings.providers, defaultState.providers)) return true;
  if (hasMeaningfulProviderCredentials(settings.providerCredentials)) return true;

  return false;
}

export function readLocalApiSettingsDraft() {
  if (typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(API_SETTINGS_STORAGE_KEY);
    return raw ? normalizeLocalApiSettingsState(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeLocalApiSettingsDraft(settings: ApiSettingsState) {
  if (typeof localStorage === "undefined") return;

  try {
    localStorage.setItem(API_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Local draft writes are best-effort and must not block the settings UI.
  }
}

export function removeLocalApiSettingsDraft() {
  if (typeof localStorage === "undefined") return;

  try {
    localStorage.removeItem(API_SETTINGS_STORAGE_KEY);
  } catch {
    // Ignore storage failures; the server-side settings file is the source of truth.
  }
}
