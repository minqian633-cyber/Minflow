"use client";

import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { Bell, ChevronDown, Eye, EyeOff, Link2, Settings2, Share2, UserCircle, X } from "lucide-react";
import { API_SETTINGS_DEFAULT_MODELS, API_SETTINGS_TABS, type ApiSettingsTab } from "@/lib/api-settings-defaults";

export type TopBarProps = {
  workflowName: string;
  lastSavedAt: string | null;
  onNameChange: (name: string) => void;
  onToggleAssistant: () => void;
  onOpenProjects: () => void;
  onCreateProject: () => void;
  onDeleteProject: () => void;
  canDeleteProject: boolean;
};

type ApiSettingsModel = {
  id: string;
  displayName: string;
  modelId: string;
  typeLabel: string;
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
};

type ApiSettingsState = {
  selectedModelIds: Record<ApiSettingsTab, string>;
  globalBaseUrl: string;
  globalApiKey: string;
  models: Record<ApiSettingsTab, ApiSettingsModel[]>;
};

type ApiSettingsNotice = {
  tone: "info" | "success" | "warning" | "error";
  text: string;
} | null;

type ApiSettingsSaveState = "idle" | "saving" | "saved" | "error";

type ApiSettingsTestState = {
  status: "idle" | "testing" | "success" | "failure";
  message?: string;
};

const API_SETTINGS_STORAGE_KEY = "minflow.workflow.apiSettings.v1";

const apiSettingsTabs = API_SETTINGS_TABS;
const apiSettingsModelDefaults = API_SETTINGS_DEFAULT_MODELS;

function getApiSettingsTypeLabel(tab: ApiSettingsTab) {
  return apiSettingsTabs.find((item) => item.id === tab)?.label ?? tab;
}

function getDefaultApiSettingsModel(tab: ApiSettingsTab, modelId: string) {
  return apiSettingsModelDefaults[tab].find((model) => model.id === modelId);
}

function createApiSettingsModel(tab: ApiSettingsTab, defaultModel: (typeof API_SETTINGS_DEFAULT_MODELS)[ApiSettingsTab][number]): ApiSettingsModel {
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

function createDefaultApiSettingsState(): ApiSettingsState {
  return {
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
}

function getApiSettingsModelKey(tab: ApiSettingsTab, modelId: string) {
  return `${tab}:${modelId}`;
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

function normalizeLoadedApiSettingsModelId(value: unknown, defaultModel: (typeof API_SETTINGS_DEFAULT_MODELS)[ApiSettingsTab][number]) {
  const modelId = typeof value === "string" ? value.trim() : "";
  if (!modelId || modelId === defaultModel.displayName) return defaultModel.defaultModelId;

  return modelId;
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

  return {
    selectedModelIds: {
      chat: models.chat.some((model) => model.id === selectedModelIds.chat) ? selectedModelIds.chat : fallback.selectedModelIds.chat,
      image: models.image.some((model) => model.id === selectedModelIds.image) ? selectedModelIds.image : fallback.selectedModelIds.image,
      video: models.video.some((model) => model.id === selectedModelIds.video) ? selectedModelIds.video : fallback.selectedModelIds.video,
    },
    globalBaseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(value, "globalBaseUrl", "")),
    globalApiKey: readStringField(value, "globalApiKey", ""),
    models,
  };
}

function readServerApiSettingsModel(modelsSource: Record<string, unknown>, tab: ApiSettingsTab, modelId: string) {
  const tabModels = isPlainObject(modelsSource[tab]) ? modelsSource[tab] : {};
  const storedModel = tabModels[modelId];
  return isPlainObject(storedModel) ? storedModel : {};
}

function apiSettingsStateFromServerSettings(value: unknown): ApiSettingsState {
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
  const selectedModelIds = {
    chat: readStringField(selectedModelIdsSource, "chat", fallback.selectedModelIds.chat),
    image: readStringField(selectedModelIdsSource, "image", fallback.selectedModelIds.image),
    video: readStringField(selectedModelIdsSource, "video", fallback.selectedModelIds.video),
  };

  return {
    selectedModelIds: {
      chat: models.chat.some((model) => model.id === selectedModelIds.chat) ? selectedModelIds.chat : fallback.selectedModelIds.chat,
      image: models.image.some((model) => model.id === selectedModelIds.image) ? selectedModelIds.image : fallback.selectedModelIds.image,
      video: models.video.some((model) => model.id === selectedModelIds.video) ? selectedModelIds.video : fallback.selectedModelIds.video,
    },
    globalBaseUrl: normalizeApiSettingsBaseUrlForClient(readStringField(global, "baseUrl", "")),
    globalApiKey: readStringField(global, "apiKey", ""),
    models,
  };
}

function apiSettingsStateToServerSettings(settings: ApiSettingsState) {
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

  return {
    version: 1,
    global: {
      baseUrl: normalizeApiSettingsBaseUrlForClient(settings.globalBaseUrl),
      apiKey: settings.globalApiKey.trim(),
    },
    selectedModelIds: settings.selectedModelIds,
    models,
    updatedAt: "",
  };
}

function hasMeaningfulServerApiSettings(value: unknown) {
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

  return false;
}

function hasMeaningfulApiSettingsState(settings: ApiSettingsState) {
  if (settings.globalBaseUrl.trim() || settings.globalApiKey.trim()) return true;

  for (const tab of apiSettingsTabs) {
    const defaultSelectedModelId = createDefaultApiSettingsState().selectedModelIds[tab.id];
    if (settings.selectedModelIds[tab.id] && settings.selectedModelIds[tab.id] !== defaultSelectedModelId) return true;

    for (const model of settings.models[tab.id]) {
      const defaultModel = getDefaultApiSettingsModel(tab.id, model.id);
      const defaultModelId = defaultModel?.defaultModelId ?? "";
      if (model.baseUrl.trim() || model.apiKey.trim()) return true;
      if (model.modelId.trim() && model.modelId.trim() !== defaultModelId && model.modelId.trim() !== defaultModel?.displayName) return true;
    }
  }

  return false;
}

function readLocalApiSettingsDraft() {
  if (typeof localStorage === "undefined") return null;

  try {
    const raw = localStorage.getItem(API_SETTINGS_STORAGE_KEY);
    return raw ? normalizeLocalApiSettingsState(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeLocalApiSettingsDraft(settings: ApiSettingsState) {
  if (typeof localStorage === "undefined") return;

  try {
    localStorage.setItem(API_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Local draft writes are best-effort and must not block the settings UI.
  }
}

function removeLocalApiSettingsDraft() {
  if (typeof localStorage === "undefined") return;

  try {
    localStorage.removeItem(API_SETTINGS_STORAGE_KEY);
  } catch {
    // Ignore storage failures; the server-side settings file is the source of truth.
  }
}

function ApiSettingsModal({
  settings,
  onSettingsChange,
  notice,
  saveState,
  testStates,
  onSave,
  onTestConnection,
  onResetTestState,
  onClose,
}: {
  settings: ApiSettingsState;
  onSettingsChange: Dispatch<SetStateAction<ApiSettingsState>>;
  notice: ApiSettingsNotice;
  saveState: ApiSettingsSaveState;
  testStates: Record<string, ApiSettingsTestState>;
  onSave: () => void;
  onTestConnection: (tab: ApiSettingsTab, modelId: string) => void;
  onResetTestState: (tab?: ApiSettingsTab, modelId?: string) => void;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<ApiSettingsTab>("chat");
  const [expandedModels, setExpandedModels] = useState<Record<string, boolean>>({
    [getApiSettingsModelKey("chat", apiSettingsModelDefaults.chat[0]?.id ?? "")]: true,
    [getApiSettingsModelKey("image", apiSettingsModelDefaults.image[0]?.id ?? "")]: true,
  });
  const [globalApiKeyVisible, setGlobalApiKeyVisible] = useState(false);
  const [modelApiKeyVisible, setModelApiKeyVisible] = useState<Record<string, boolean>>({});
  const models = settings.models[activeTab];

  const updateModel = useCallback(
    (tab: ApiSettingsTab, modelId: string, changes: Partial<Pick<ApiSettingsModel, "modelId" | "apiKey" | "baseUrl">>) => {
      onResetTestState(tab, modelId);
      onSettingsChange((current) => ({
        ...current,
        models: {
          ...current.models,
          [tab]: current.models[tab].map((model) => (model.id === modelId ? { ...model, ...changes } : model)),
        },
      }));
    },
    [onResetTestState, onSettingsChange]
  );

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-black/40 px-4 pt-[54px] backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="mf-api-settings-dialog flex h-[min(650px,calc(100vh-78px))] w-[min(760px,calc(100vw-32px))] flex-col overflow-hidden rounded-xl border text-[var(--mf-text)] shadow-[0_28px_90px_rgba(0,0,0,0.56)]"
        style={{ borderColor: "var(--mf-panel-border)" }}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="模型接口配置"
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b px-5" style={{ borderColor: "var(--mf-panel-border)" }}>
          <div className="text-[15px] font-semibold">模型接口配置</div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
            aria-label="关闭 API 设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex h-12 shrink-0 items-end gap-2 border-b px-5" style={{ borderColor: "var(--mf-panel-border)" }}>
          {apiSettingsTabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={[
                  "flex h-9 items-center gap-2 rounded-t-lg px-3 text-[13px] transition",
                  active
                    ? "border-b-2 border-[#5aa7ff] bg-white/[0.06] text-[#71b7ff]"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100",
                ].join(" ")}
              >
                <span>{tab.label}</span>
                <span className={active ? "rounded bg-[#245594] px-1.5 py-0.5 text-[10px] text-[#d7ecff]" : "rounded bg-white/8 px-1.5 py-0.5 text-[10px] text-zinc-500"}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {notice ? (
            <div
              className={[
                "mb-3 rounded-lg border px-3 py-2 text-[12px]",
                notice.tone === "error"
                  ? "border-red-400/30 bg-red-500/10 text-red-200"
                  : notice.tone === "warning"
                    ? "border-amber-300/30 bg-amber-500/10 text-amber-100"
                    : notice.tone === "success"
                      ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-100"
                      : "border-sky-300/30 bg-sky-500/10 text-sky-100",
              ].join(" ")}
            >
              {notice.text}
            </div>
          ) : null}
          <div className="grid gap-3">
            <label className="grid gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.04em] text-zinc-500">GLOBAL BASE URL（全局 API 地址）</span>
              <div className="mf-api-settings-input flex h-10 items-center rounded-lg border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                <input
                  value={settings.globalBaseUrl}
                  onChange={(event) => {
                    onResetTestState();
                    onSettingsChange((current) => ({ ...current, globalBaseUrl: event.target.value }));
                  }}
                  placeholder="请输入 API 地址"
                  className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-[var(--mf-text)] outline-none"
                  aria-label="全局 API 地址"
                />
              </div>
            </label>
            <label className="grid gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.04em] text-zinc-500">GLOBAL API KEY（可选，全局默认 KEY）</span>
              <div className="mf-api-settings-input flex h-10 items-center gap-2 rounded-lg border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                <input
                  type={globalApiKeyVisible ? "text" : "password"}
                  value={settings.globalApiKey}
                  onChange={(event) => {
                    onResetTestState();
                    onSettingsChange((current) => ({ ...current, globalApiKey: event.target.value }));
                  }}
                  placeholder="请输入 API Key"
                  className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-[var(--mf-text)] outline-none"
                  aria-label="全局 API Key"
                />
                <button
                  type="button"
                  onClick={() => setGlobalApiKeyVisible((visible) => !visible)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
                  aria-label={globalApiKeyVisible ? "隐藏全局 API Key" : "显示全局 API Key"}
                >
                  {globalApiKeyVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>
          </div>

          <div className="mt-4 grid gap-3">
            {models.map((model) => {
              const modelKey = getApiSettingsModelKey(activeTab, model.id);
              const selected = settings.selectedModelIds[activeTab] === model.id;
              const expanded = expandedModels[modelKey] ?? false;
              const apiKeyVisible = modelApiKeyVisible[modelKey] ?? false;
              const testState = testStates[modelKey] ?? { status: "idle" };
              const usesIndependentChannel = Boolean(model.baseUrl.trim() || model.apiKey.trim());
              return (
                <div
                  key={model.id}
                  className={[
                    "mf-api-settings-card rounded-xl border p-4 text-left transition",
                    selected ? "border-[#52ffd5]/45 shadow-[0_0_0_1px_rgba(82,255,213,0.18)]" : "border-white/10",
                  ].join(" ")}
                >
                  <div className="flex w-full items-center gap-2 text-left">
                    <button
                      type="button"
                      onClick={() => onSettingsChange((current) => ({ ...current, selectedModelIds: { ...current.selectedModelIds, [activeTab]: model.id } }))}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left"
                      aria-pressed={selected}
                      aria-label={`选择 ${model.displayName}`}
                    >
                      <span className={selected ? "h-2.5 w-2.5 rounded-full bg-[#38f27b] shadow-[0_0_14px_rgba(56,242,123,0.65)]" : "h-2.5 w-2.5 rounded-full bg-zinc-600"} />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--mf-text)]">{model.displayName}</span>
                      <span className="rounded bg-[#173570] px-2 py-1 text-[10px] text-[#9ec5ff]">{model.typeLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSettingsChange((current) => ({ ...current, selectedModelIds: { ...current.selectedModelIds, [activeTab]: model.id } }));
                        setExpandedModels((current) => ({ ...current, [modelKey]: !(current[modelKey] ?? false) }));
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
                      aria-expanded={expanded}
                      aria-label={`${model.displayName} 展开`}
                    >
                      <ChevronDown className={["h-4 w-4 shrink-0 transition", expanded ? "rotate-0" : "-rotate-90"].join(" ")} />
                    </button>
                  </div>

                  {expanded ? (
                    <div className="mt-3 grid gap-2">
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span className="text-right text-[10px] uppercase text-zinc-500">MODEL ID</span>
                        <div className="mf-api-settings-input flex h-8 items-center rounded-md border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                          <input
                            value={model.modelId}
                            onChange={(event) => updateModel(activeTab, model.id, { modelId: event.target.value })}
                            placeholder="Model ID"
                            className="min-w-0 flex-1 bg-transparent text-[12px] font-medium text-[var(--mf-text)] outline-none"
                            aria-label={`${model.displayName} Model ID`}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span className="text-right text-[10px] uppercase text-zinc-500">API KEY</span>
                        <div className="mf-api-settings-input flex h-8 items-center gap-2 rounded-md border px-2" style={{ borderColor: "var(--mf-panel-border)" }}>
                          <input
                            type={apiKeyVisible ? "text" : "password"}
                            value={model.apiKey}
                            onChange={(event) => updateModel(activeTab, model.id, { apiKey: event.target.value })}
                            placeholder="请输入 API Key"
                            className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--mf-text)] outline-none"
                            aria-label={`${model.displayName} API Key`}
                          />
                          <button
                            type="button"
                            onClick={() => setModelApiKeyVisible((current) => ({ ...current, [modelKey]: !(current[modelKey] ?? false) }))}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-500 transition hover:bg-white/8 hover:text-zinc-100"
                            aria-label={apiKeyVisible ? `隐藏 ${model.displayName} API Key` : `显示 ${model.displayName} API Key`}
                          >
                            {apiKeyVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span className="text-right text-[10px] uppercase text-zinc-500">BASE URL</span>
                        <div className="mf-api-settings-input flex h-8 items-center rounded-md border px-3" style={{ borderColor: "var(--mf-panel-border)" }}>
                          <input
                            value={model.baseUrl}
                            onChange={(event) => updateModel(activeTab, model.id, { baseUrl: event.target.value })}
                            placeholder="请输入 API 地址"
                            className="min-w-0 flex-1 bg-transparent text-[12px] font-medium text-[var(--mf-text)] outline-none"
                            aria-label={`${model.displayName} API 地址`}
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                        <span />
                        <span className={usesIndependentChannel ? "text-[11px] text-[#80e6cf]" : "text-[11px] text-zinc-500"}>
                          {usesIndependentChannel ? "使用独立通道，未填写项继承全局配置" : "继承全局 API 地址 / Key"}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-end border-t pt-2" style={{ borderColor: "var(--mf-panel-border)" }}>
                        <button
                          type="button"
                          onClick={() => onTestConnection(activeTab, model.id)}
                          disabled={testState.status === "testing"}
                          className={[
                            "flex items-center gap-1 text-[12px] transition disabled:cursor-wait",
                            testState.status === "success"
                              ? "text-emerald-300 hover:text-emerald-200"
                              : testState.status === "failure"
                                ? "text-red-300 hover:text-red-200"
                                : "text-zinc-500 hover:text-zinc-300",
                          ].join(" ")}
                          title={testState.message}
                          aria-label={`测试 ${model.displayName} 连接`}
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>
                            {testState.status === "testing"
                              ? "测试中"
                              : testState.status === "success"
                                ? "连接成功"
                                : testState.status === "failure"
                                  ? "连接失败"
                                  : "测试连接"}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
            {models.length === 0 ? (
              <div className="flex min-h-[220px] items-center justify-center rounded-xl border border-dashed border-white/12 bg-white/[0.025] text-sm text-zinc-500">
                Video 模型配置暂未添加
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex h-[68px] shrink-0 items-center justify-between gap-3 border-t px-5" style={{ borderColor: "var(--mf-panel-border)" }}>
          <div className="min-w-0 text-[12px] text-zinc-500">
            {saveState === "saving"
              ? "正在保存到本地配置文件"
              : saveState === "saved"
                ? "已保存到本地配置文件"
                : saveState === "error"
                  ? "保存失败，已保留为临时草稿"
                  : "配置会保存到 .minflow-data/settings/api-settings.json"}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onSave}
              disabled={saveState === "saving"}
              className="h-10 rounded-lg bg-[#2f6fed] px-5 text-[13px] font-medium text-white transition hover:bg-[#367cff] disabled:cursor-wait disabled:bg-[#2f6fed]/60"
            >
              {saveState === "saving" ? "保存中" : "保存"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg bg-white/10 px-6 text-[13px] font-medium text-[var(--mf-text)] transition hover:bg-white/14"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TopBar({
  workflowName,
  lastSavedAt,
  onNameChange,
  onToggleAssistant,
  onOpenProjects,
  onCreateProject,
  onDeleteProject,
  canDeleteProject,
}: TopBarProps) {
  const [logoMenuOpen, setLogoMenuOpen] = useState(false);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [apiSettings, setApiSettings] = useState<ApiSettingsState>(() => createDefaultApiSettingsState());
  const [apiSettingsNotice, setApiSettingsNotice] = useState<ApiSettingsNotice>(null);
  const [apiSettingsSaveState, setApiSettingsSaveState] = useState<ApiSettingsSaveState>("idle");
  const [apiSettingsTestStates, setApiSettingsTestStates] = useState<Record<string, ApiSettingsTestState>>({});

  const saveApiSettingsToServer = useCallback(async (settingsSnapshot: ApiSettingsState, options?: { silent?: boolean }) => {
    if (!options?.silent) {
      setApiSettingsSaveState("saving");
      setApiSettingsNotice({ tone: "info", text: "正在保存 API 设置。" });
    }

    try {
      const response = await fetch("/api/api-settings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({ settings: apiSettingsStateToServerSettings(settingsSnapshot) }),
      });
      const payload = (await response.json().catch(() => ({}))) as { settings?: unknown; error?: unknown };

      if (!response.ok || !payload.settings) {
        throw new Error(typeof payload.error === "string" ? payload.error : "Failed to save API settings.");
      }

      const savedState = apiSettingsStateFromServerSettings(payload.settings);
      setApiSettings(savedState);
      setApiSettingsSaveState("saved");
      removeLocalApiSettingsDraft();
      if (!options?.silent) {
        setApiSettingsNotice({ tone: "success", text: "API 设置已保存到本地配置文件。" });
      }
      return true;
    } catch {
      writeLocalApiSettingsDraft(settingsSnapshot);
      setApiSettingsSaveState("error");
      if (!options?.silent) {
        setApiSettingsNotice({ tone: "error", text: "本地配置保存失败，当前改动已保留为临时草稿。" });
      }
      return false;
    }
  }, []);

  useEffect(() => {
    if (!logoMenuOpen) return;

    const closeMenu = () => setLogoMenuOpen(false);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, [logoMenuOpen]);

  useEffect(() => {
    if (!apiSettingsOpen) return;

    let cancelled = false;

    const loadSettings = async () => {
      setApiSettingsNotice({ tone: "info", text: "正在读取本地 API 设置。" });
      setApiSettingsSaveState("idle");
      setApiSettingsTestStates({});

      try {
        const response = await fetch("/api/api-settings", { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as { settings?: unknown; diagnostic?: { code?: unknown } };

        if (!response.ok || !payload.settings) {
          throw new Error("Failed to load API settings.");
        }

        const serverSettings = payload.settings;
        const localDraft = readLocalApiSettingsDraft();
        const shouldMigrateLocalDraft =
          !hasMeaningfulServerApiSettings(serverSettings) &&
          localDraft &&
          hasMeaningfulApiSettingsState(localDraft);

        if (shouldMigrateLocalDraft) {
          if (cancelled) return;
          setApiSettings(localDraft);
          setApiSettingsNotice({ tone: "info", text: "检测到旧版浏览器 API 设置，正在迁移到本地配置文件。" });
          const migrated = await saveApiSettingsToServer(localDraft, { silent: true });
          if (cancelled) return;
          setApiSettingsNotice(
            migrated
              ? { tone: "success", text: "旧版 API 设置已迁移到本地配置文件。" }
              : { tone: "warning", text: "旧版 API 设置迁移失败，当前为临时草稿，保存后会写入本地配置文件。" }
          );
          return;
        }

        if (cancelled) return;
        setApiSettings(apiSettingsStateFromServerSettings(serverSettings));
        setApiSettingsNotice(
          payload.diagnostic?.code === "invalid_json"
            ? { tone: "warning", text: "本地 API 配置文件损坏，已使用安全空配置。" }
            : null
        );
      } catch {
        const localDraft = readLocalApiSettingsDraft();
        if (cancelled) return;
        setApiSettings(localDraft ?? createDefaultApiSettingsState());
        setApiSettingsSaveState("error");
        setApiSettingsNotice({ tone: "warning", text: "本地配置读取失败，当前为临时草稿，保存后会写入本地配置文件。" });
      }
    };

    void loadSettings();

    return () => {
      cancelled = true;
    };
  }, [apiSettingsOpen, saveApiSettingsToServer]);

  const resetApiSettingsTestState = useCallback((tab?: ApiSettingsTab, modelId?: string) => {
    if (!tab || !modelId) {
      setApiSettingsTestStates({});
      return;
    }

    const modelKey = getApiSettingsModelKey(tab, modelId);
    setApiSettingsTestStates((current) => {
      if (!current[modelKey]) return current;
      const next = { ...current };
      delete next[modelKey];
      return next;
    });
  }, []);

  const testApiSettingsConnection = useCallback(
    async (tab: ApiSettingsTab, modelId: string) => {
      const modelKey = getApiSettingsModelKey(tab, modelId);
      setApiSettingsTestStates((current) => ({ ...current, [modelKey]: { status: "testing" } }));

      const saved = await saveApiSettingsToServer(apiSettings, { silent: true });
      if (!saved) {
        setApiSettingsTestStates((current) => ({
          ...current,
          [modelKey]: { status: "failure", message: "保存配置失败，未执行连接测试。" },
        }));
        return;
      }

      try {
        const response = await fetch("/api/api-settings/test", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          cache: "no-store",
          body: JSON.stringify({ tab, modelConfigId: modelId }),
        });
        const payload = (await response.json().catch(() => ({}))) as { ok?: unknown; message?: unknown };
        const ok = response.ok && payload.ok === true;
        setApiSettingsTestStates((current) => ({
          ...current,
          [modelKey]: {
            status: ok ? "success" : "failure",
            message: typeof payload.message === "string" ? payload.message : ok ? "连接成功。" : "连接失败。",
          },
        }));
      } catch {
        setApiSettingsTestStates((current) => ({
          ...current,
          [modelKey]: { status: "failure", message: "连接测试请求失败。" },
        }));
      }
    },
    [apiSettings, saveApiSettingsToServer]
  );

  const updateApiSettingsDraft: Dispatch<SetStateAction<ApiSettingsState>> = useCallback((update) => {
    setApiSettings((current) => (typeof update === "function" ? update(current) : update));
    setApiSettingsSaveState("idle");
  }, []);

  return (
    <>
      <header
        className="mf-topbar absolute right-0 top-0 z-30 flex h-10 items-center justify-between px-4 text-zinc-200 transition-[left] duration-500"
        style={{ left: "calc(var(--mf-canvas-studio-sidebar-width, 80px) + 12px)" }}
      >
        <div className="flex items-center gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setLogoMenuOpen((open) => !open);
              }}
              className="mf-canvas-logo-button flex h-[26px] items-center gap-1 whitespace-nowrap rounded-md border border-white/8 bg-[#202126]/90 px-2 text-[10px] font-black text-white shadow-[0_10px_32px_rgba(0,0,0,0.28)] backdrop-blur transition hover:bg-white/10"
              aria-label="打开我的画布菜单"
            >
              <span className="relative flex h-3.5 w-4 items-center justify-center">
                <span className="mf-canvas-logo-mark absolute h-2.5 w-3.5 -skew-x-12 rounded-sm border-2 border-white" />
                <span className="absolute right-0 top-0 h-1 w-1 rounded-sm bg-[#52ffd5]" />
              </span>
              <span>我的画布</span>
            </button>

            {logoMenuOpen ? (
              <div
                className="absolute left-0 top-8 z-50 w-36 overflow-hidden rounded-lg border border-white/10 bg-[#2f2f2f]/98 py-1 text-[11px] font-bold text-white shadow-[0_18px_64px_rgba(0,0,0,0.58)] backdrop-blur-xl"
                onClick={(event) => event.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onOpenProjects();
                  }}
                  className="block w-full px-3 py-2 text-left hover:bg-white/8"
                >
                  全部项目
                </button>
                <div className="my-1 h-px bg-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onCreateProject();
                  }}
                  className="block w-full px-3 py-2 text-left hover:bg-white/8"
                >
                  创建新项目
                </button>
                <button
                  type="button"
                  disabled={!canDeleteProject}
                  onClick={() => {
                    setLogoMenuOpen(false);
                    onDeleteProject();
                  }}
                  className="block w-full px-3 py-2 text-left hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-500 disabled:hover:bg-transparent"
                >
                  删除项目
                </button>
              </div>
            ) : null}
          </div>
          <input
            value={workflowName}
            onChange={(event) => onNameChange(event.target.value)}
            className="w-[144px] bg-transparent text-[15px] font-semibold tracking-normal text-white outline-none placeholder:text-zinc-600"
            placeholder="Untitled"
            aria-label="工作流名称"
          />
          {lastSavedAt ? <span className="hidden text-[10px] text-zinc-500 md:inline">已自动保存 {lastSavedAt}</span> : null}
        </div>

        <div className="flex items-center gap-1.5">
          <button type="button" className="relative rounded-md bg-[#202126] p-1 text-zinc-300 hover:bg-white/10" title="通知">
            <Bell className="h-3 w-3" />
            <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-red-500" />
          </button>
          <button
            type="button"
            onClick={() => setApiSettingsOpen(true)}
            className="flex h-[26px] items-center gap-1 rounded-md bg-[#202126] px-2.5 text-[11px] text-zinc-200 hover:bg-white/10"
            title="API 设置"
            aria-label="API 设置"
          >
            <Settings2 className="h-3 w-3" />
            <span>API 设置</span>
          </button>
          <button type="button" className="flex items-center gap-1 rounded-md bg-[#202126] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10">
            <Share2 className="h-3 w-3" />
            分享
          </button>
          <button
            type="button"
            onClick={onToggleAssistant}
            className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-blue-500/70 bg-[#202126] text-blue-300 shadow-[0_0_14px_rgba(70,120,255,0.45)]"
            title="AI 助手"
          >
            <UserCircle className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>
      {apiSettingsOpen ? (
        <ApiSettingsModal
          settings={apiSettings}
          onSettingsChange={updateApiSettingsDraft}
          notice={apiSettingsNotice}
          saveState={apiSettingsSaveState}
          testStates={apiSettingsTestStates}
          onSave={() => {
            void saveApiSettingsToServer(apiSettings);
          }}
          onTestConnection={testApiSettingsConnection}
          onResetTestState={resetApiSettingsTestState}
          onClose={() => setApiSettingsOpen(false)}
        />
      ) : null}
    </>
  );
}
