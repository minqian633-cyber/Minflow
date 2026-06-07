import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeApiSettingsProviderCredentials, type ApiSettingsProviderCredentials } from "./api-settings-credentials";
import { API_SETTINGS_DEFAULT_MODELS, type ApiSettingsTab } from "./api-settings-defaults";
import { createDefaultApiSettingsProviders, normalizeApiSettingsProviders, type ApiSettingsProvider } from "./api-settings-providers";
import { getMinflowDataRoot } from "./minflow-data-root";

export type ApiSettingsStoredModel = {
  enabled: boolean;
  modelId: string;
  baseUrl: string;
  apiKey: string;
};

export type ApiSettingsFile = {
  version: 1;
  global: {
    baseUrl: string;
    apiKey: string;
  };
  selectedModelIds: Record<ApiSettingsTab, string>;
  models: Record<ApiSettingsTab, Record<string, ApiSettingsStoredModel>>;
  providers: ApiSettingsProvider[];
  providerCredentials: ApiSettingsProviderCredentials;
  updatedAt: string;
};

export type ApiSettingsReadDiagnostic = {
  code: "missing" | "invalid_json" | "invalid_shape" | "read_error";
  message: string;
};

export type ApiSettingsReadResult = {
  settings: ApiSettingsFile;
  diagnostic?: ApiSettingsReadDiagnostic;
};

const API_SETTINGS_VERSION = 1;
const API_SETTINGS_DIR_NAME = "settings";
const API_SETTINGS_FILE_NAME = "api-settings.json";
const emptyModelsByTab = {
  chat: {},
  image: {},
  video: {},
} satisfies Record<ApiSettingsTab, Record<string, ApiSettingsStoredModel>>;

let apiSettingsWriteQueue = Promise.resolve();

export function normalizeApiSettingsBaseUrl(value: string | undefined) {
  const trimmed = value?.trim().replace(/\/+$/, "") ?? "";
  if (!trimmed) return "";

  return trimmed.replace(/\/v1$/i, "");
}

function createEmptyModelsByTab(): Record<ApiSettingsTab, Record<string, ApiSettingsStoredModel>> {
  return {
    chat: { ...emptyModelsByTab.chat },
    image: { ...emptyModelsByTab.image },
    video: { ...emptyModelsByTab.video },
  };
}

export function createEmptyApiSettings(): ApiSettingsFile {
  const settings: ApiSettingsFile = {
    version: API_SETTINGS_VERSION,
    global: {
      baseUrl: "",
      apiKey: "",
    },
    selectedModelIds: {
      chat: "",
      image: "",
      video: "",
    },
    models: createEmptyModelsByTab(),
    providers: [],
    providerCredentials: {},
    updatedAt: "",
  };

  return {
    ...settings,
    providers: createDefaultApiSettingsProviders({
      global: settings.global,
      models: settings.models,
    }),
  };
}

export function getApiSettingsFilePath() {
  return path.join(getMinflowDataRoot(), API_SETTINGS_DIR_NAME, API_SETTINGS_FILE_NAME);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function readEnabled(value: unknown) {
  return typeof value === "boolean" ? value : true;
}

function normalizeStoredModel(value: unknown, defaultModelId = ""): ApiSettingsStoredModel {
  const source = isPlainObject(value) ? value : {};

  return {
    enabled: readEnabled(source.enabled),
    modelId: readString(source.modelId) || defaultModelId,
    baseUrl: normalizeApiSettingsBaseUrl(readString(source.baseUrl)),
    apiKey: readString(source.apiKey),
  };
}

function normalizeModels(value: unknown): Record<ApiSettingsTab, Record<string, ApiSettingsStoredModel>> {
  const source = isPlainObject(value) ? value : {};
  const models = createEmptyModelsByTab();

  for (const tab of Object.keys(models) as ApiSettingsTab[]) {
    const tabSource = isPlainObject(source[tab]) ? source[tab] : {};

    for (const [modelConfigId, rawModel] of Object.entries(tabSource)) {
      const safeModelConfigId = modelConfigId.trim();
      if (!safeModelConfigId) continue;
      models[tab][safeModelConfigId] = normalizeStoredModel(rawModel);
    }
  }

  return models;
}

function ensureDefaultModelIds(settings: ApiSettingsFile): ApiSettingsFile {
  const models = createEmptyModelsByTab();

  for (const tab of Object.keys(models) as ApiSettingsTab[]) {
    models[tab] = { ...settings.models[tab] };

    for (const defaultModel of API_SETTINGS_DEFAULT_MODELS[tab]) {
      const storedModel = models[tab][defaultModel.id];
      if (!storedModel) continue;
      models[tab][defaultModel.id] = {
        ...storedModel,
        modelId: storedModel.modelId || defaultModel.defaultModelId,
      };
    }
  }

  return { ...settings, models };
}

export function normalizeApiSettings(value: unknown): ApiSettingsFile {
  const source = isPlainObject(value) ? value : {};
  const globalSource = isPlainObject(source.global) ? source.global : {};
  const selectedModelIdsSource = isPlainObject(source.selectedModelIds) ? source.selectedModelIds : {};
  const settingsWithoutProviders: ApiSettingsFile = {
    version: API_SETTINGS_VERSION,
    global: {
      baseUrl: normalizeApiSettingsBaseUrl(readString(globalSource.baseUrl)),
      apiKey: readString(globalSource.apiKey),
    },
    selectedModelIds: {
      chat: readString(selectedModelIdsSource.chat),
      image: readString(selectedModelIdsSource.image),
      video: readString(selectedModelIdsSource.video),
    },
    models: normalizeModels(source.models),
    providers: [],
    providerCredentials: {},
    updatedAt: readString(source.updatedAt),
  };
  const settings = ensureDefaultModelIds(settingsWithoutProviders);
  const providers = normalizeApiSettingsProviders(source.providers, {
    global: settings.global,
    models: settings.models,
  });

  return {
    ...settings,
    providers,
    providerCredentials: normalizeApiSettingsProviderCredentials(
      source.providerCredentials,
      providers.map((provider) => provider.id)
    ),
  };
}

export function resolveApiSettingsModelForTest(input: {
  settings: ApiSettingsFile;
  tab: ApiSettingsTab;
  modelConfigId: string;
}) {
  const model = input.settings.models[input.tab][input.modelConfigId];
  const defaultModel = API_SETTINGS_DEFAULT_MODELS[input.tab].find((item) => item.id === input.modelConfigId);
  const modelId = model?.modelId.trim() || defaultModel?.defaultModelId.trim() || "";
  const modelBaseUrl = normalizeApiSettingsBaseUrl(model?.baseUrl);
  const globalBaseUrl = normalizeApiSettingsBaseUrl(input.settings.global.baseUrl);
  const envBaseUrl = normalizeApiSettingsBaseUrl(process.env.COMFLY_API_BASE_URL);
  const baseUrl = modelBaseUrl || globalBaseUrl || envBaseUrl;
  const apiKey = model?.apiKey.trim() || input.settings.global.apiKey.trim() || process.env.COMFLY_API_KEY?.trim() || "";

  return {
    baseUrl,
    apiKey,
    modelId,
    source: {
      baseUrl: modelBaseUrl ? "model" : globalBaseUrl ? "global" : envBaseUrl ? "env" : "missing",
      apiKey: model?.apiKey.trim() ? "model" : input.settings.global.apiKey.trim() ? "global" : process.env.COMFLY_API_KEY?.trim() ? "env" : "missing",
      modelId: model?.modelId.trim() ? "model" : defaultModel?.defaultModelId.trim() ? "default" : "missing",
    },
  };
}

export async function readApiSettingsFile(): Promise<ApiSettingsReadResult> {
  const filePath = getApiSettingsFilePath();

  try {
    const raw = await readFile(filePath, "utf8");
    try {
      return { settings: normalizeApiSettings(JSON.parse(raw)) };
    } catch {
      return {
        settings: createEmptyApiSettings(),
        diagnostic: {
          code: "invalid_json",
          message: "API settings file is not valid JSON.",
        },
      };
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return {
        settings: createEmptyApiSettings(),
        diagnostic: {
          code: "missing",
          message: "API settings file does not exist yet.",
        },
      };
    }

    return {
      settings: createEmptyApiSettings(),
      diagnostic: {
        code: "read_error",
        message: "Failed to read API settings file.",
      },
    };
  }
}

export async function writeApiSettingsFile(input: unknown) {
  const settings = normalizeApiSettings(input);
  const filePath = getApiSettingsFilePath();
  const settingsDir = path.dirname(filePath);
  const settingsToWrite: ApiSettingsFile = {
    ...settings,
    updatedAt: new Date().toISOString(),
  };

  apiSettingsWriteQueue = apiSettingsWriteQueue
    .catch(() => undefined)
    .then(async () => {
      await mkdir(settingsDir, { recursive: true });
      const tempFilePath = path.join(settingsDir, `${API_SETTINGS_FILE_NAME}.${process.pid}.${Date.now()}.tmp`);
      await writeFile(tempFilePath, `${JSON.stringify(settingsToWrite, null, 2)}\n`, "utf8");
      await rename(tempFilePath, filePath);
    });

  await apiSettingsWriteQueue;
  return settingsToWrite;
}
