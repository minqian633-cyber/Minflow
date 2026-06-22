import { API_SETTINGS_DEFAULT_MODELS, type ApiSettingsTab } from "./api-settings-defaults";
import {
  normalizeImageGenerationCustomSizeMap,
  normalizeImageGenerationProfileId,
  type ImageGenerationCustomSizeMap,
  type ImageGenerationProfileId,
} from "./api-settings-image-profiles";

export type ApiSettingsProviderProtocol =
  | "openai"
  | "gemini"
  | "grsai_nano_banana"
  | "apimart"
  | "runninghub"
  | "volcengine"
  | "jimeng";
export type ApiSettingsProviderCapability = ApiSettingsTab | "lora" | "workflow" | "asset" | "cli";
export type ApiSettingsProviderSource = "system" | "custom";

export type ApiSettingsProviderModelGroups = Record<ApiSettingsTab, string[]>;
export type ApiSettingsProviderImageModelProfiles = Record<string, ImageGenerationProfileId>;
export type ApiSettingsProviderImageModelSizeOverrides = Record<string, ImageGenerationCustomSizeMap>;

export type ApiSettingsProviderLora = {
  id: string;
  name: string;
  targetModel: string;
  strength: number;
  enabled: boolean;
  note: string;
};

export type ApiSettingsRunningHubEntry = {
  id: string;
  title: string;
  note: string;
  thumbnail: string;
  enabled: boolean;
};

export type ApiSettingsProvider = {
  id: string;
  name: string;
  mark: string;
  enabled: boolean;
  primary: boolean;
  baseUrl: string;
  protocol: ApiSettingsProviderProtocol;
  keyLabel: string;
  tags: string[];
  capabilities: ApiSettingsProviderCapability[];
  modelGroups: ApiSettingsProviderModelGroups;
  modelProtocols: Record<string, ApiSettingsProviderProtocol>;
  imageModelProfiles: ApiSettingsProviderImageModelProfiles;
  imageModelSizeOverrides: ApiSettingsProviderImageModelSizeOverrides;
  loras: ApiSettingsProviderLora[];
  runningHub: {
    apps: ApiSettingsRunningHubEntry[];
    workflows: ApiSettingsRunningHubEntry[];
  };
  volcengine: {
    projectName: string;
    region: string;
  };
  jimeng: {
    localSession: boolean;
  };
  source: ApiSettingsProviderSource;
};

export type ApiSettingsProviderSeed = {
  global?: {
    baseUrl?: string;
  };
  models?: Partial<Record<ApiSettingsTab, Record<string, { modelId?: string; enabled?: boolean }>>>;
};

const providerProtocols = new Set<ApiSettingsProviderProtocol>([
  "openai",
  "gemini",
  "grsai_nano_banana",
  "apimart",
  "runninghub",
  "volcengine",
  "jimeng",
]);
const providerCapabilities = new Set<ApiSettingsProviderCapability>(["chat", "image", "video", "lora", "workflow", "asset", "cli"]);

function createEmptyModelGroups(): ApiSettingsProviderModelGroups {
  return {
    chat: [],
    image: [],
    video: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readObject(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function readString(value: unknown, fallback = "") {
  return typeof value === "string" ? value.trim() || fallback : fallback;
}

function readBoolean(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function readNumber(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function normalizeStringList(value: unknown, fallback: string[] = []) {
  const source = Array.isArray(value) ? value : fallback;
  return Array.from(new Set(source.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []))));
}

function normalizeProtocol(value: unknown, fallback: ApiSettingsProviderProtocol): ApiSettingsProviderProtocol {
  const protocol = readString(value).toLowerCase();
  return providerProtocols.has(protocol as ApiSettingsProviderProtocol) ? (protocol as ApiSettingsProviderProtocol) : fallback;
}

function normalizeCapabilities(value: unknown, fallback: ApiSettingsProviderCapability[]) {
  const source = normalizeStringList(value, fallback);
  const capabilities = source.filter((item): item is ApiSettingsProviderCapability => providerCapabilities.has(item as ApiSettingsProviderCapability));
  return capabilities.length > 0 ? capabilities : fallback;
}

function normalizeModelGroups(value: unknown, fallback: ApiSettingsProviderModelGroups) {
  const source = readObject(value);
  return {
    chat: normalizeStringList(source.chat, fallback.chat),
    image: normalizeStringList(source.image, fallback.image),
    video: normalizeStringList(source.video, fallback.video),
  };
}

function normalizeModelProtocols(value: unknown, fallback: Record<string, ApiSettingsProviderProtocol>) {
  const source = readObject(value);
  const entries = Object.entries(source).flatMap(([modelId, protocol]) => {
    const safeModelId = modelId.trim();
    if (!safeModelId) return [];
    return [[safeModelId, normalizeProtocol(protocol, fallback[safeModelId] ?? "openai")] as const];
  });
  return entries.length > 0 ? Object.fromEntries(entries) : { ...fallback };
}

function normalizeImageModelProfiles(
  value: unknown,
  fallback: ApiSettingsProviderImageModelProfiles,
  imageModels: string[]
): ApiSettingsProviderImageModelProfiles {
  const source = readObject(value);
  const allowedModels = new Set(imageModels.map((model) => model.trim()).filter(Boolean));
  const entries = Object.entries(source).flatMap(([modelId, profileId]) => {
    const safeModelId = modelId.trim();
    if (!safeModelId || (allowedModels.size > 0 && !allowedModels.has(safeModelId))) return [];
    const safeProfileId = normalizeImageGenerationProfileId(profileId);
    return safeProfileId ? ([[safeModelId, safeProfileId]] as const) : [];
  });

  if (entries.length > 0) return Object.fromEntries(entries);

  return Object.fromEntries(
    Object.entries(fallback).filter(([modelId]) => allowedModels.size === 0 || allowedModels.has(modelId))
  );
}

function normalizeImageModelSizeOverrides(
  value: unknown,
  fallback: ApiSettingsProviderImageModelSizeOverrides,
  imageModels: string[]
): ApiSettingsProviderImageModelSizeOverrides {
  const source = readObject(value);
  const allowedModels = new Set(imageModels.map((model) => model.trim()).filter(Boolean));
  const entries = Object.entries(source).flatMap(([modelId, rawSizeMap]) => {
    const safeModelId = modelId.trim();
    if (!safeModelId || (allowedModels.size > 0 && !allowedModels.has(safeModelId))) return [];
    const sizeMap = normalizeImageGenerationCustomSizeMap(rawSizeMap);
    return sizeMap ? ([[safeModelId, sizeMap]] as const) : [];
  });

  if (entries.length > 0) return Object.fromEntries(entries);

  return Object.fromEntries(
    Object.entries(fallback).flatMap(([modelId, rawSizeMap]) => {
      if (allowedModels.size > 0 && !allowedModels.has(modelId)) return [];
      const sizeMap = normalizeImageGenerationCustomSizeMap(rawSizeMap);
      return sizeMap ? ([[modelId, sizeMap]] as const) : [];
    })
  );
}

function normalizeLoras(value: unknown, fallback: ApiSettingsProviderLora[] = []) {
  const source = Array.isArray(value) ? value : fallback;
  return source.flatMap((raw) => {
    const item = readObject(raw);
    const id = readString(item.id).slice(0, 180);
    if (!id) return [];

    return [
      {
        id,
        name: readString(item.name, id).slice(0, 180),
        targetModel: readString(item.targetModel, readString(item.target_model)).slice(0, 220),
        strength: Math.max(0, Math.min(2, readNumber(item.strength, 0.8))),
        enabled: readBoolean(item.enabled, true),
        note: readString(item.note).slice(0, 500),
      },
    ];
  });
}

function normalizeRunningHubEntries(value: unknown, fallback: ApiSettingsRunningHubEntry[] = []) {
  const source = Array.isArray(value) ? value : fallback;
  return source.flatMap((raw) => {
    const item = readObject(raw);
    const id = readString(item.id).slice(0, 120);
    if (!id) return [];

    return [
      {
        id,
        title: readString(item.title, id).slice(0, 180),
        note: readString(item.note).slice(0, 500),
        thumbnail: readString(item.thumbnail).slice(0, 500),
        enabled: readBoolean(item.enabled, true),
      },
    ];
  });
}

function createMinflowModelGroup(seed: ApiSettingsProviderSeed | undefined, tab: ApiSettingsTab) {
  return API_SETTINGS_DEFAULT_MODELS[tab].map((model) => {
    const storedModel = seed?.models?.[tab]?.[model.id];
    return storedModel?.modelId?.trim() || model.defaultModelId;
  });
}

function createMinflowProvider(seed?: ApiSettingsProviderSeed): ApiSettingsProvider {
  return {
    id: "minflow",
    name: "Minflow API",
    mark: "MF",
    enabled: true,
    primary: true,
    baseUrl: readString(seed?.global?.baseUrl),
    protocol: "openai",
    keyLabel: "Global API Key",
    tags: ["Image", "Chat", "Video"],
    capabilities: ["image", "chat", "video"],
    modelGroups: {
      chat: createMinflowModelGroup(seed, "chat"),
      image: createMinflowModelGroup(seed, "image"),
      video: createMinflowModelGroup(seed, "video"),
    },
    modelProtocols: {},
    imageModelProfiles: {},
    imageModelSizeOverrides: {},
    loras: [],
    runningHub: {
      apps: [],
      workflows: [],
    },
    volcengine: {
      projectName: "",
      region: "",
    },
    jimeng: {
      localSession: false,
    },
    source: "system",
  };
}

export const API_SETTINGS_REFERENCE_PROVIDERS: ApiSettingsProvider[] = [
  {
    id: "modelscope",
    name: "ModelScope",
    mark: "MS",
    enabled: true,
    primary: false,
    baseUrl: "https://api-inference.modelscope.cn/v1",
    protocol: "openai",
    keyLabel: "ModelScope Token",
    tags: ["Image", "Chat", "LoRA"],
    capabilities: ["image", "chat", "lora"],
    modelGroups: {
      image: ["Tongyi-MAI/Z-Image-Turbo", "Qwen/Qwen-Image-2512", "black-forest-labs/FLUX.2-klein-9B"],
      chat: ["Qwen/Qwen3-235B-A22B", "Qwen/Qwen3-VL-235B-A22B-Instruct"],
      video: [],
    },
    modelProtocols: {},
    imageModelProfiles: {},
    imageModelSizeOverrides: {},
    loras: [
      {
        id: "Daniel8152/film",
        name: "Z-Image Film",
        targetModel: "Tongyi-MAI/Z-Image-Turbo",
        strength: 0.8,
        enabled: true,
        note: "",
      },
      {
        id: "Daniel8152/Qwen-Image-2512-Film",
        name: "Qwen Image 2512 Film",
        targetModel: "Qwen/Qwen-Image-2512",
        strength: 0.8,
        enabled: true,
        note: "",
      },
      {
        id: "Daniel8152/Klein-enhance",
        name: "Klein enhance",
        targetModel: "black-forest-labs/FLUX.2-klein-9B",
        strength: 0.8,
        enabled: true,
        note: "",
      },
    ],
    runningHub: {
      apps: [],
      workflows: [],
    },
    volcengine: {
      projectName: "",
      region: "",
    },
    jimeng: {
      localSession: false,
    },
    source: "system",
  },
  {
    id: "runninghub",
    name: "RunningHub",
    mark: "RH",
    enabled: true,
    primary: false,
    baseUrl: "https://www.runninghub.cn",
    protocol: "runninghub",
    keyLabel: "RH Coin API Key",
    tags: ["Apps", "Workflow", "Image"],
    capabilities: ["image", "workflow"],
    modelGroups: {
      image: ["seedream-v5-lite/text-to-image", "seedream-v5-lite/image-to-image"],
      chat: [],
      video: [],
    },
    modelProtocols: {},
    imageModelProfiles: {},
    imageModelSizeOverrides: {},
    loras: [],
    runningHub: {
      apps: [],
      workflows: [],
    },
    volcengine: {
      projectName: "",
      region: "",
    },
    jimeng: {
      localSession: false,
    },
    source: "system",
  },
  {
    id: "volcengine",
    name: "Volcengine Ark",
    mark: "VE",
    enabled: true,
    primary: false,
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    protocol: "volcengine",
    keyLabel: "Ark API Key",
    tags: ["Video", "AK/SK", "Asset"],
    capabilities: ["video", "asset"],
    modelGroups: {
      image: [],
      chat: [],
      video: ["seedance-2-0-pro-250528", "seedance-2-0-lite-t2v-250428"],
    },
    modelProtocols: {},
    imageModelProfiles: {},
    imageModelSizeOverrides: {},
    loras: [],
    runningHub: {
      apps: [],
      workflows: [],
    },
    volcengine: {
      projectName: "default",
      region: "cn-beijing",
    },
    jimeng: {
      localSession: false,
    },
    source: "system",
  },
];

export function createDefaultApiSettingsProviders(seed?: ApiSettingsProviderSeed): ApiSettingsProvider[] {
  return [createMinflowProvider(seed), ...API_SETTINGS_REFERENCE_PROVIDERS.map((provider) => ({ ...provider }))];
}

export function createCustomApiSettingsProvider(existingProviders: Pick<ApiSettingsProvider, "id">[]): ApiSettingsProvider {
  const existingIds = new Set(existingProviders.map((provider) => provider.id));
  let index = 1;
  let id = `custom-provider-${index}`;
  while (existingIds.has(id)) {
    index += 1;
    id = `custom-provider-${index}`;
  }

  return {
    id,
    name: `Custom Provider ${index}`,
    mark: "CU",
    enabled: true,
    primary: false,
    baseUrl: "",
    protocol: "openai",
    keyLabel: "API Key",
    tags: ["Custom"],
    capabilities: ["image", "chat"],
    modelGroups: createEmptyModelGroups(),
    modelProtocols: {},
    imageModelProfiles: {},
    imageModelSizeOverrides: {},
    loras: [],
    runningHub: {
      apps: [],
      workflows: [],
    },
    volcengine: {
      projectName: "",
      region: "",
    },
    jimeng: {
      localSession: false,
    },
    source: "custom",
  };
}

function normalizeProvider(value: unknown, fallback: ApiSettingsProvider): ApiSettingsProvider {
  const source = readObject(value);
  const runningHubSource = readObject(source.runningHub);
  const volcengineSource = readObject(source.volcengine);
  const jimengSource = readObject(source.jimeng);
  const modelGroups = normalizeModelGroups(source.modelGroups, fallback.modelGroups);

  return {
    id: readString(source.id, fallback.id).slice(0, 80),
    name: readString(source.name, fallback.name).slice(0, 120),
    mark: readString(source.mark, fallback.mark).slice(0, 8),
    enabled: readBoolean(source.enabled, fallback.enabled),
    primary: readBoolean(source.primary, fallback.primary),
    baseUrl: readString(source.baseUrl, fallback.baseUrl).slice(0, 500),
    protocol: normalizeProtocol(source.protocol, fallback.protocol),
    keyLabel: readString(source.keyLabel, fallback.keyLabel).slice(0, 120),
    tags: normalizeStringList(source.tags, fallback.tags).slice(0, 12),
    capabilities: normalizeCapabilities(source.capabilities, fallback.capabilities),
    modelGroups,
    modelProtocols: normalizeModelProtocols(source.modelProtocols, fallback.modelProtocols),
    imageModelProfiles: normalizeImageModelProfiles(source.imageModelProfiles, fallback.imageModelProfiles, modelGroups.image),
    imageModelSizeOverrides: normalizeImageModelSizeOverrides(
      source.imageModelSizeOverrides,
      fallback.imageModelSizeOverrides,
      modelGroups.image
    ),
    loras: normalizeLoras(source.loras, fallback.loras),
    runningHub: {
      apps: normalizeRunningHubEntries(runningHubSource.apps, fallback.runningHub.apps),
      workflows: normalizeRunningHubEntries(runningHubSource.workflows, fallback.runningHub.workflows),
    },
    volcengine: {
      projectName: readString(volcengineSource.projectName, fallback.volcengine.projectName).slice(0, 120),
      region: readString(volcengineSource.region, fallback.volcengine.region).slice(0, 80),
    },
    jimeng: {
      localSession: readBoolean(jimengSource.localSession, fallback.jimeng.localSession),
    },
    source: readString(source.source, fallback.source) === "custom" ? "custom" : "system",
  };
}

export function normalizeApiSettingsProviders(value: unknown, seed?: ApiSettingsProviderSeed): ApiSettingsProvider[] {
  const defaults = createDefaultApiSettingsProviders(seed);
  const source = Array.isArray(value) ? value : [];
  const sourceById = new Map(
    source.flatMap((raw) => {
      const id = readString(readObject(raw).id);
      return id ? ([[id, raw]] as const) : [];
    })
  );
  const normalizedDefaults = defaults.map((fallback) => normalizeProvider(sourceById.get(fallback.id), fallback));
  const defaultIds = new Set(defaults.map((provider) => provider.id));
  const customProviders = source.flatMap((raw) => {
    const sourceObject = readObject(raw);
    const id = readString(sourceObject.id).slice(0, 80);
    if (!id || defaultIds.has(id)) return [];
    const fallback: ApiSettingsProvider = {
      ...createMinflowProvider(seed),
      id,
      name: id,
      mark: id.slice(0, 2).toUpperCase(),
      primary: false,
      baseUrl: "",
      keyLabel: "API Key",
      tags: ["Custom"],
      capabilities: ["image", "chat"],
      modelGroups: createEmptyModelGroups(),
      modelProtocols: {},
      imageModelProfiles: {},
      imageModelSizeOverrides: {},
      loras: [],
      runningHub: {
        apps: [],
        workflows: [],
      },
      volcengine: {
        projectName: "",
        region: "",
      },
      jimeng: {
        localSession: false,
      },
      source: "custom",
    };
    return [normalizeProvider(sourceObject, fallback)];
  });

  return [...normalizedDefaults, ...customProviders];
}
