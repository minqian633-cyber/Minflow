"use client";

import { useCallback, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { Check, CheckCircle2, ChevronDown, Coins, Eye, EyeOff, Globe2, GripVertical, KeyRound, Link2, Plus, Radar, Save, Sparkles, Trash2, WalletCards, X } from "lucide-react";
import type { ApiSettingsTab } from "@/lib/api-settings-defaults";
import {
  imageGenerationProfileOptions,
  normalizeImageGenerationCustomSizeMap,
  normalizeImageGenerationProfileId,
  type ImageGenerationCustomSizeMap,
  type ImageGenerationProfileId,
} from "@/lib/api-settings-image-profiles";
import {
  createEmptyApiSettingsProviderCredential,
  hasApiSettingsProviderCredentialValue,
  type ApiSettingsProviderCredential,
} from "@/lib/api-settings-credentials";
import {
  createCustomApiSettingsProvider,
  type ApiSettingsProvider,
  type ApiSettingsProviderLora,
  type ApiSettingsProviderProtocol,
  type ApiSettingsRunningHubEntry,
} from "@/lib/api-settings-providers";
import {
  apiSettingsModelDefaults,
  apiSettingsStateFromServerSettings,
  apiSettingsStateToServerSettings,
  apiSettingsTabs,
  createDefaultApiSettingsState,
  getApiSettingsModelKey,
  hasMeaningfulApiSettingsState,
  hasMeaningfulServerApiSettings,
  readLocalApiSettingsDraft,
  removeLocalApiSettingsDraft,
  writeLocalApiSettingsDraft,
  type ApiSettingsModel,
  type ApiSettingsNotice,
  type ApiSettingsSaveState,
  type ApiSettingsSection,
  type ApiSettingsState,
  type ApiSettingsTestState,
} from "./api-settings-state";
import {
  fetchProviderModelsForWorkspace,
  isApiSettingsProviderProtocol,
  readApiSettingsForWorkspace,
  testApiSettingsConnectionForWorkspace,
  verifyProviderForWorkspace,
  writeApiSettingsForWorkspace,
} from "./api-settings-client";

type ApiSettingsWorkspaceProps = {
  open: boolean;
  onClose: () => void;
};

type ProviderCard = {
  id: string;
  name: string;
  meta: string;
  badge: string;
  mark: string;
  configured: boolean;
  protocol: ApiSettingsProviderProtocol;
  banner: boolean;
};

const providerProtocolOptions: { value: ApiSettingsProviderProtocol; label: string }[] = [
  { value: "openai", label: "OpenAI 直连" },
  { value: "apimart", label: "异步协议" },
  { value: "gemini", label: "Gemini 协议" },
  { value: "grsai_nano_banana", label: "GrsAI Nano Banana" },
  { value: "volcengine", label: "方舟/Ark 任务协议" },
  { value: "jimeng", label: "即梦 CLI" },
  { value: "runninghub", label: "RunningHub" },
];

const emptyTestState: ApiSettingsTestState = { status: "idle" };
const fixedProviderOrder = ["modelscope", "runninghub", "volcengine"];

function isFixedProviderId(providerId: string | null | undefined) {
  return Boolean(providerId && fixedProviderOrder.includes(providerId));
}

function isProviderVisibleInList(provider: ApiSettingsProvider) {
  if (provider.id === "minflow") return false;
  return isFixedProviderId(provider.id) || provider.enabled !== false;
}

function isDeletableProvider(provider: ApiSettingsProvider | null) {
  return Boolean(provider && !isFixedProviderId(provider.id));
}

function displayProviderName(provider: Pick<ApiSettingsProvider, "id" | "name"> | null | undefined) {
  if (!provider) return "平台";
  if (provider.id === "volcengine") return "火山引擎";
  if (provider.id === "minflow") return "API";
  return provider.name;
}

function formatProviderPill(protocol: ApiSettingsProviderProtocol) {
  if (protocol === "openai") return "OPENAI";
  if (protocol === "gemini") return "GEMINI";
  if (protocol === "grsai_nano_banana") return "GRSAI";
  if (protocol === "apimart") return "ASYNC";
  if (protocol === "runninghub") return "RH";
  if (protocol === "volcengine") return "ARK";
  return "CLI";
}

function hasConfiguredSettings(settings: ApiSettingsState) {
  if (settings.globalBaseUrl.trim() || settings.globalApiKey.trim()) return true;
  return apiSettingsTabs.some((tab) => settings.models[tab.id].some((model) => model.baseUrl.trim() || model.apiKey.trim()));
}

function selectedModelName(settings: ApiSettingsState, tab: ApiSettingsTab) {
  const selectedId = settings.selectedModelIds[tab];
  return settings.models[tab].find((model) => model.id === selectedId)?.displayName ?? "未选择";
}

function modelCount(settings: ApiSettingsState) {
  return apiSettingsTabs.reduce((total, tab) => total + settings.models[tab.id].length, 0);
}

function providerModelCount(provider: ApiSettingsProvider) {
  return apiSettingsTabs.reduce((total, tab) => total + provider.modelGroups[tab.id].length, 0);
}

function createProviderCards(settings: ApiSettingsState): ProviderCard[] {
  const sortedProviders = settings.providers.filter(isProviderVisibleInList).sort((a, b) => {
    const aFixed = fixedProviderOrder.indexOf(a.id);
    const bFixed = fixedProviderOrder.indexOf(b.id);
    if (aFixed >= 0 || bFixed >= 0) {
      if (aFixed < 0) return 1;
      if (bFixed < 0) return -1;
      return aFixed - bFixed;
    }
    if (a.id === "minflow" && b.id !== "minflow") return -1;
    if (b.id === "minflow" && a.id !== "minflow") return 1;
    return 0;
  });

  return sortedProviders.map((provider) => {
    const isMinflow = provider.id === "minflow";
    const count = providerModelCount(provider);
    return {
      id: provider.id,
      name: displayProviderName(provider),
      meta: isMinflow ? settings.globalBaseUrl || "未配置地址" : provider.baseUrl || "未配置地址",
      badge: isMinflow ? `${modelCount(settings)} models` : provider.enabled ? `${count} models` : "Disabled",
      mark: provider.mark || provider.name.slice(0, 2).toUpperCase(),
      configured: isMinflow ? hasConfiguredSettings(settings) : provider.source === "custom" && Boolean(provider.baseUrl.trim() || count > 0),
      protocol: provider.protocol,
      banner: isFixedProviderId(provider.id),
    };
  });
}

function ProviderBannerLogo({ id }: { id: string }) {
  if (id === "modelscope") {
    return (
      <span className="flex items-center justify-center gap-2">
        <span className="grid h-5 w-8 grid-cols-4 grid-rows-3 gap-0.5" aria-hidden="true">
          {Array.from({ length: 12 }).map((_, index) => (
            <span
              key={index}
              className={[
                "rounded-[1px]",
                [0, 1, 4, 7, 10, 11].includes(index) ? "bg-[#7367ff]" : [2, 5, 6, 9].includes(index) ? "bg-[#44d7ff]" : "bg-transparent",
              ].join(" ")}
            />
          ))}
        </span>
        <span className="font-black tracking-tight text-slate-800">ModelScope</span>
      </span>
    );
  }

  if (id === "runninghub") {
    return <span className="font-black tracking-tight text-slate-950">RunningHub</span>;
  }

  if (id === "volcengine") {
    return (
      <span className="flex items-center justify-center gap-2">
        <span className="relative h-7 w-7" aria-hidden="true">
          <span className="absolute bottom-0 left-0 h-6 w-2 skew-x-[-18deg] rounded-sm bg-[#00a3ff]" />
          <span className="absolute bottom-0 left-2 h-7 w-2 skew-x-[-18deg] rounded-sm bg-[#22d3ee]" />
          <span className="absolute bottom-0 left-4 h-5 w-2 skew-x-[-18deg] rounded-sm bg-[#2563eb]" />
        </span>
        <span className="font-black tracking-tight text-slate-900">火山引擎</span>
      </span>
    );
  }

  return null;
}

function NoticeBanner({ notice }: { notice: ApiSettingsNotice }) {
  if (!notice) return null;

  return (
    <div
      className={[
        "mb-4 rounded-lg border px-3 py-2 text-[12px] font-semibold",
        notice.tone === "error"
          ? "border-red-200 bg-red-50 text-red-700"
          : notice.tone === "warning"
            ? "border-amber-200 bg-amber-50 text-amber-700"
            : notice.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-sky-200 bg-sky-50 text-sky-700",
      ].join(" ")}
    >
      {notice.text}
    </div>
  );
}

function ProviderList({
  items,
  activeProvider,
  onSelectProvider,
  onAddProvider,
}: {
  items: ProviderCard[];
  activeProvider: ApiSettingsSection;
  onSelectProvider: (provider: ApiSettingsSection) => void;
  onAddProvider: () => void;
}) {
  return (
    <aside className="sticky top-8 flex max-h-[calc(100vh-64px)] min-h-[500px] flex-col rounded-2xl border border-[#dfe6ef] bg-white p-4 shadow-none">
      <div className="px-1 pb-3 text-[10px] font-black uppercase text-slate-400">平台列表</div>
      <div className="min-h-0 flex-1 overflow-y-auto border-b border-[#e3e8ef] pb-2">
        {items.map((item) => {
          const active = item.id === activeProvider;
          if (item.banner) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectProvider(item.id)}
                className={[
                  "mb-1 flex min-h-11 w-full items-center justify-center rounded-xl border border-transparent px-3 text-[19px] transition",
                  active ? "bg-[#eef2f7] text-slate-950" : "bg-transparent text-slate-600 hover:bg-[#f3f5f8] hover:text-slate-950",
                ].join(" ")}
              >
                <ProviderBannerLogo id={item.id} />
              </button>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
                onClick={() => onSelectProvider(item.id)}
                className={[
                "group mb-1 grid min-h-12 w-full grid-cols-[16px_32px_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-transparent px-2 py-2 text-left transition",
                active ? "bg-[#eef2f7] text-slate-950" : "text-slate-500 hover:bg-[#f3f5f8] hover:text-slate-950",
              ].join(" ")}
            >
              <GripVertical className="h-4 w-4 text-slate-300 transition group-hover:text-slate-400" />
              <span className={["flex h-8 w-8 items-center justify-center rounded-lg text-slate-500", active ? "bg-white" : "bg-[#f3f5f8]"].join(" ")}>
                {item.id === "minflow" ? <Link2 className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-black text-slate-950">{item.name}</span>
                <span className="mt-0.5 block truncate text-[11px] font-bold text-slate-400">{item.meta}</span>
              </span>
              <span className="max-w-[72px] truncate rounded-full bg-[#f3f5f8] px-2 py-1 text-[9px] font-black text-slate-500">
                {formatProviderPill(item.protocol)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 grid gap-3">
        <button
          type="button"
          onClick={onAddProvider}
          className="flex h-10 items-center justify-center gap-2 rounded-xl border border-dashed border-[#d7deea] bg-[#f8fafc] text-[12px] font-black text-slate-500 transition hover:border-slate-400 hover:text-slate-900"
        >
          <Plus className="h-4 w-4" />
          <span>新增平台</span>
        </button>
        <button
          type="button"
          disabled
          className="flex h-10 items-center justify-center gap-2 rounded-xl bg-[#334155] text-[12px] font-black text-white transition disabled:opacity-100"
        >
          <Sparkles className="h-4 w-4" />
          <span>推荐API</span>
        </button>
      </div>
    </aside>
  );
}

function FieldShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-12 items-center gap-2 rounded-xl border border-[#dbe3ee] bg-[#f8fafc] px-4">
      {children}
    </div>
  );
}

function CurrentProviderEditor({
  settings,
  onSettingsChange,
  onResetTestState,
  onTestConnection,
  testStates,
}: {
  settings: ApiSettingsState;
  onSettingsChange: Dispatch<SetStateAction<ApiSettingsState>>;
  onResetTestState: (tab?: ApiSettingsTab, modelId?: string) => void;
  onTestConnection: (tab: ApiSettingsTab, modelId: string) => void;
  testStates: Record<string, ApiSettingsTestState>;
}) {
  const [activeTab, setActiveTab] = useState<ApiSettingsTab>("image");
  const [globalApiKeyVisible, setGlobalApiKeyVisible] = useState(false);
  const [globalApiKeyEdited, setGlobalApiKeyEdited] = useState(false);
  const [modelApiKeyVisible, setModelApiKeyVisible] = useState<Record<string, boolean>>({});
  const [modelApiKeyEdited, setModelApiKeyEdited] = useState<Record<string, boolean>>({});
  const [expandedModels, setExpandedModels] = useState<Record<string, boolean>>({
    [getApiSettingsModelKey("chat", apiSettingsModelDefaults.chat[0]?.id ?? "")]: true,
    [getApiSettingsModelKey("image", apiSettingsModelDefaults.image[0]?.id ?? "")]: true,
  });
  const models = settings.models[activeTab];
  const selectedModelId = settings.selectedModelIds[activeTab];

  const updateModel = useCallback(
    (tab: ApiSettingsTab, modelId: string, changes: Partial<Pick<ApiSettingsModel, "modelId" | "apiKey" | "baseUrl" | "enabled">>) => {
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

  return (
    <div className="grid gap-5">
      <section className="rounded-lg border bg-white/[0.02] p-4" style={{ borderColor: "var(--mf-panel-border)" }}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[12px] font-black uppercase tracking-[0.08em] text-[var(--mf-text)]">基本信息</div>
            <div className="mt-1 text-[11px] font-semibold text-zinc-500">Minflow 当前使用的 OpenAI 兼容通道</div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" disabled className="h-8 rounded-lg border border-white/10 px-3 text-[11px] font-bold text-zinc-600">
              删除
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <label className="grid gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">平台名称</span>
            <FieldShell>
              <input value="Minflow API" readOnly className="min-w-0 flex-1 bg-transparent text-[13px] font-bold text-[var(--mf-text)] outline-none" />
            </FieldShell>
          </label>
          <label className="grid gap-1.5">
            <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">平台 ID</span>
            <FieldShell>
              <input value="minflow-current" readOnly className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-zinc-500 outline-none" />
            </FieldShell>
          </label>
          <label className="grid gap-1.5 lg:col-span-2">
            <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">Base URL</span>
            <FieldShell>
              <input
                value={settings.globalBaseUrl}
                onChange={(event) => {
                  onResetTestState();
                  onSettingsChange((current) => ({ ...current, globalBaseUrl: event.target.value }));
                }}
                placeholder="https://api.example.com"
                className="min-w-0 flex-1 bg-transparent text-[13px] font-semibold text-[var(--mf-text)] outline-none"
                aria-label="全局 API 地址"
              />
            </FieldShell>
          </label>
          <label className="grid gap-1.5 lg:col-span-2">
            <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">API Key</span>
            <FieldShell>
              <KeyRound className="h-4 w-4 shrink-0 text-zinc-500" />
              <input
                type={globalApiKeyVisible ? "text" : "password"}
                value={globalApiKeyEdited ? settings.globalApiKey : ""}
                onChange={(event) => {
                  setGlobalApiKeyEdited(true);
                  onResetTestState();
                  onSettingsChange((current) => ({ ...current, globalApiKey: event.target.value }));
                }}
                placeholder={settings.globalApiKey ? "已保存，输入新 Key 可替换" : "sk-..."}
                className="min-w-0 flex-1 bg-transparent text-[13px] font-semibold text-[var(--mf-text)] outline-none"
                aria-label="全局 API Key"
              />
              <button
                type="button"
                onClick={() => setGlobalApiKeyVisible((visible) => !visible)}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-[var(--mf-text)]"
                aria-label={globalApiKeyVisible ? "隐藏全局 API Key" : "显示全局 API Key"}
              >
                {globalApiKeyVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </FieldShell>
          </label>
          <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
            <button
              type="button"
              onClick={() => {
                const modelId = selectedModelId || models[0]?.id;
                if (modelId) onTestConnection(activeTab, modelId);
              }}
              disabled={!selectedModelId && models.length === 0}
              className="flex h-9 items-center gap-2 rounded-lg border border-[var(--mf-panel-border)] bg-[var(--mf-button-bg)] px-3 text-[12px] font-bold text-[var(--mf-text)] transition hover:bg-[var(--mf-button-hover)] disabled:cursor-not-allowed disabled:text-zinc-600"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>验证地址</span>
            </button>
            <FieldShell>
              <select
                value="openai"
                disabled
                className="h-8 min-w-[150px] bg-transparent text-[12px] font-bold text-zinc-500 outline-none"
                aria-label="协议"
              >
                <option value="openai">OpenAI 直连</option>
              </select>
            </FieldShell>
          </div>
        </div>
      </section>

      <section className="rounded-lg border bg-white/[0.02] p-4" style={{ borderColor: "var(--mf-panel-border)" }}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12px] font-black uppercase tracking-[0.08em] text-[var(--mf-text)]">模型列表</div>
            <div className="mt-1 truncate text-[11px] font-semibold text-zinc-500">当前选择：{selectedModelName(settings, activeTab)}</div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" disabled className="h-8 rounded-lg border border-white/10 bg-white/[0.03] px-3 text-[11px] font-bold text-zinc-600">
              拉取模型
            </button>
            <button type="button" disabled className="h-8 rounded-lg border border-dashed border-white/12 px-3 text-[11px] font-bold text-zinc-600">
              新增模型
            </button>
          </div>
        </div>
        <div className="mb-4 flex w-fit gap-1 rounded-lg border border-[var(--mf-panel-border)] bg-[var(--mf-button-bg)] p-1">
          {apiSettingsTabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={[
                  "flex h-8 items-center gap-2 rounded-md px-3 text-[11px] font-black transition",
                  active ? "bg-[var(--mf-panel-bg)] text-[var(--mf-text)] shadow-sm" : "text-zinc-500 hover:text-[var(--mf-text)]",
                ].join(" ")}
              >
                <span>{tab.label}</span>
                <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px]">{settings.models[tab.id].length}</span>
              </button>
            );
          })}
        </div>
        <div className="grid gap-2">
          {models.map((model) => {
            const modelKey = getApiSettingsModelKey(activeTab, model.id);
            const selected = settings.selectedModelIds[activeTab] === model.id;
            const expanded = expandedModels[modelKey] ?? false;
            const apiKeyVisible = modelApiKeyVisible[modelKey] ?? false;
            const apiKeyEdited = modelApiKeyEdited[modelKey] ?? false;
            const testState = testStates[modelKey] ?? emptyTestState;
            const usesIndependentChannel = Boolean(model.baseUrl.trim() || model.apiKey.trim());
            return (
              <div
                key={model.id}
                className={[
                  "rounded-lg border p-3 transition",
                  selected ? "border-[#52ffd5]/45 bg-[#52ffd5]/[0.06]" : "border-[var(--mf-panel-border)] bg-[var(--mf-button-bg)]",
                ].join(" ")}
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSettingsChange((current) => ({ ...current, selectedModelIds: { ...current.selectedModelIds, [activeTab]: model.id } }))}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left"
                    aria-pressed={selected}
                  >
                    <span className={selected ? "h-2.5 w-2.5 rounded-full bg-[#38f27b]" : "h-2.5 w-2.5 rounded-full bg-zinc-600"} />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-extrabold text-[var(--mf-text)]">{model.displayName}</span>
                    <span className="rounded bg-white/8 px-2 py-1 text-[10px] font-black text-zinc-500">{model.typeLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedModels((current) => ({ ...current, [modelKey]: !(current[modelKey] ?? false) }))}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-[var(--mf-text)]"
                    aria-expanded={expanded}
                    aria-label={`${model.displayName} 展开`}
                  >
                    <ChevronDown className={["h-4 w-4 transition", expanded ? "rotate-0" : "-rotate-90"].join(" ")} />
                  </button>
                </div>
                {expanded ? (
                  <div className="mt-3 grid gap-2">
                    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
                      <span className="text-right text-[10px] font-black uppercase text-zinc-500">Model ID</span>
                      <FieldShell>
                        <input
                          value={model.modelId}
                          onChange={(event) => updateModel(activeTab, model.id, { modelId: event.target.value })}
                          className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                          aria-label={`${model.displayName} Model ID`}
                        />
                      </FieldShell>
                    </div>
                    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
                      <span className="text-right text-[10px] font-black uppercase text-zinc-500">API Key</span>
                      <FieldShell>
                        <input
                          type={apiKeyVisible ? "text" : "password"}
                          value={apiKeyEdited ? model.apiKey : ""}
                          onChange={(event) => {
                            setModelApiKeyEdited((current) => ({ ...current, [modelKey]: true }));
                            updateModel(activeTab, model.id, { apiKey: event.target.value });
                          }}
                          placeholder={model.apiKey ? "已保存，输入新 Key 可替换" : "继承全局 Key"}
                          className="min-w-0 flex-1 bg-transparent text-[12px] text-[var(--mf-text)] outline-none"
                          aria-label={`${model.displayName} API Key`}
                        />
                        <button
                          type="button"
                          onClick={() => setModelApiKeyVisible((current) => ({ ...current, [modelKey]: !(current[modelKey] ?? false) }))}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-500 transition hover:bg-white/8 hover:text-[var(--mf-text)]"
                          aria-label={apiKeyVisible ? `隐藏 ${model.displayName} API Key` : `显示 ${model.displayName} API Key`}
                        >
                          {apiKeyVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </FieldShell>
                    </div>
                    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
                      <span className="text-right text-[10px] font-black uppercase text-zinc-500">Base URL</span>
                      <FieldShell>
                        <input
                          value={model.baseUrl}
                          onChange={(event) => updateModel(activeTab, model.id, { baseUrl: event.target.value })}
                          placeholder="继承全局地址"
                          className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                          aria-label={`${model.displayName} API 地址`}
                        />
                      </FieldShell>
                    </div>
                    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2">
                      <span />
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2" style={{ borderColor: "var(--mf-panel-border)" }}>
                        <span className={usesIndependentChannel ? "text-[11px] font-semibold text-[#80e6cf]" : "text-[11px] font-semibold text-zinc-500"}>
                          {usesIndependentChannel ? "独立通道" : "继承全局通道"}
                        </span>
                        <button
                          type="button"
                          onClick={() => onTestConnection(activeTab, model.id)}
                          disabled={testState.status === "testing"}
                          className={[
                            "flex items-center gap-1 text-[12px] font-bold transition disabled:cursor-wait",
                            testState.status === "success"
                              ? "text-emerald-300 hover:text-emerald-200"
                              : testState.status === "failure"
                                ? "text-red-300 hover:text-red-200"
                                : "text-zinc-500 hover:text-zinc-300",
                          ].join(" ")}
                          title={testState.message}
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
                  </div>
                ) : null}
              </div>
            );
          })}
          {models.length === 0 ? (
            <div className="flex min-h-[180px] items-center justify-center rounded-lg border border-dashed border-white/12 bg-white/[0.025] text-sm font-semibold text-zinc-500">
              Video 模型配置暂未添加
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

type ProviderEditorProps = {
  provider: ApiSettingsProvider;
  credential: ApiSettingsProviderCredential;
  onProviderChange: (updater: (provider: ApiSettingsProvider) => ApiSettingsProvider) => void;
  onCredentialChange: (field: keyof ApiSettingsProviderCredential, value: string) => void;
  onCredentialSave: (changes: Partial<ApiSettingsProviderCredential>) => void;
  onDeleteProvider: () => void;
};

type RunningHubCollection = "apps" | "workflows";
type ProviderModelPickerCategory = "all" | ApiSettingsTab;
type ProviderModelPickerState = {
  category: Record<string, ApiSettingsTab>;
  selected: Record<string, boolean>;
};
type ProviderFetchedModels = {
  all: string[];
  image: Set<string>;
  chat: Set<string>;
  video: Set<string>;
};

const providerModelPickerCategories: Array<{ id: ProviderModelPickerCategory; label: string }> = [
  { id: "all", label: "全部" },
  { id: "image", label: "生图" },
  { id: "chat", label: "LLM" },
  { id: "video", label: "视频" },
];

function createUniqueDraftId(prefix: string, existingIds: string[]) {
  const existing = new Set(existingIds);
  let index = existingIds.length + 1;
  let id = `${prefix}-${index}`;
  while (existing.has(id)) {
    index += 1;
    id = `${prefix}-${index}`;
  }
  return id;
}

function clampLoraStrength(value: number) {
  if (!Number.isFinite(value)) return 0.8;
  return Math.max(0, Math.min(2, value));
}

function pruneImageModelProfiles(profiles: ApiSettingsProvider["imageModelProfiles"], imageModels: string[]) {
  const allowedModels = new Set(imageModels.map((model) => model.trim()).filter(Boolean));
  return Object.fromEntries(Object.entries(profiles).filter(([model]) => allowedModels.has(model)));
}

function pruneImageModelSizeOverrides(overrides: ApiSettingsProvider["imageModelSizeOverrides"], imageModels: string[]) {
  const allowedModels = new Set(imageModels.map((model) => model.trim()).filter(Boolean));
  return Object.fromEntries(Object.entries(overrides).filter(([model]) => allowedModels.has(model)));
}

function imageProfileSelectValue(value: unknown): ImageGenerationProfileId | "auto" {
  return normalizeImageGenerationProfileId(value) ?? "auto";
}

function formatImageModelSizeOverride(value: ImageGenerationCustomSizeMap | undefined) {
  return value ? JSON.stringify(value, null, 2) : "";
}

function parseImageModelSizeOverride(value: string): ImageGenerationCustomSizeMap | undefined | null {
  const draft = value.trim();
  if (!draft) return undefined;
  try {
    return normalizeImageGenerationCustomSizeMap(JSON.parse(draft)) ?? null;
  } catch {
    return null;
  }
}

const imageModelSizeOverridePlaceholder = `{
  "1K": {
    "1:1": "1024x1024",
    "3:4": "896x1200"
  },
  "2K": {
    "16:9": "2752x1536"
  }
}`;

function ImageModelSizeOverrideEditor({
  model,
  value,
  onChange,
}: {
  model: string;
  value: ImageGenerationCustomSizeMap | undefined;
  onChange: (value: ImageGenerationCustomSizeMap | undefined) => void;
}) {
  const [draft, setDraft] = useState(() => formatImageModelSizeOverride(value));
  const [error, setError] = useState("");

  const applyDraft = useCallback(() => {
    const parsed = parseImageModelSizeOverride(draft);
    if (parsed === null) {
      setError("Invalid size map");
      return;
    }
    setError("");
    onChange(parsed);
  }, [draft, onChange]);

  return (
    <details className="col-span-full rounded-lg border border-dashed border-[#dbe3ee] bg-white/70 px-2 py-1.5">
      <summary className="cursor-pointer select-none text-[11px] font-black text-slate-500">Custom size map</summary>
      <div className="mt-2 grid gap-2">
        <textarea
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) setError("");
          }}
          placeholder={imageModelSizeOverridePlaceholder}
          disabled={!model.trim()}
          spellCheck={false}
          className="min-h-[118px] resize-y rounded-lg border border-[#dbe3ee] bg-[#f8fafc] p-2 font-mono text-[11px] font-bold text-slate-700 outline-none placeholder:text-slate-300 disabled:cursor-not-allowed disabled:text-slate-300"
          aria-label={`${model || "image model"} custom size map`}
        />
        <div className="flex items-center justify-between gap-2">
          <div className="min-h-4 text-[11px] font-bold text-red-500">{error}</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft("");
                setError("");
                onChange(undefined);
              }}
              disabled={!model.trim() || !draft.trim()}
              className="h-7 rounded-md px-2 text-[11px] font-black text-slate-400 transition hover:bg-[#f1f5f9] hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={applyDraft}
              disabled={!model.trim()}
              className="flex h-7 items-center gap-1 rounded-md bg-slate-900 px-2 text-[11px] font-black text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Apply</span>
            </button>
          </div>
        </div>
      </div>
    </details>
  );
}

function EditableModelGroup({
  tab,
  provider,
  onProviderChange,
}: {
  tab: ApiSettingsTab;
  provider: ApiSettingsProvider;
  onProviderChange: ProviderEditorProps["onProviderChange"];
}) {
  const models = provider.modelGroups[tab];
  const tabLabel = apiSettingsTabs.find((item) => item.id === tab)?.label ?? tab;
  const isImageTab = tab === "image";

  const updateModels = useCallback(
    (
      nextModels: string[],
      nextImageModelProfiles?: ApiSettingsProvider["imageModelProfiles"],
      nextImageModelSizeOverrides?: ApiSettingsProvider["imageModelSizeOverrides"]
    ) => {
      onProviderChange((current) => ({
        ...current,
        modelGroups: {
          ...current.modelGroups,
          [tab]: nextModels,
        },
        ...(tab === "image"
          ? {
              imageModelProfiles: pruneImageModelProfiles(nextImageModelProfiles ?? current.imageModelProfiles, nextModels),
              imageModelSizeOverrides: pruneImageModelSizeOverrides(
                nextImageModelSizeOverrides ?? current.imageModelSizeOverrides,
                nextModels
              ),
            }
          : {}),
      }));
    },
    [onProviderChange, tab]
  );

  const updateModelAt = useCallback(
    (index: number, value: string) => {
      const nextModels = [...models];
      const previousModel = nextModels[index]?.trim() ?? "";
      const nextModel = value.trim();
      nextModels[index] = value;

      if (!isImageTab || !previousModel || !nextModel || previousModel === nextModel) {
        updateModels(nextModels);
        return;
      }

      const nextProfiles = { ...provider.imageModelProfiles };
      const nextSizeOverrides = { ...provider.imageModelSizeOverrides };
      if (nextProfiles[previousModel] && !nextProfiles[nextModel]) {
        nextProfiles[nextModel] = nextProfiles[previousModel];
      }
      if (nextSizeOverrides[previousModel] && !nextSizeOverrides[nextModel]) {
        nextSizeOverrides[nextModel] = nextSizeOverrides[previousModel];
      }
      delete nextProfiles[previousModel];
      delete nextSizeOverrides[previousModel];
      updateModels(nextModels, nextProfiles, nextSizeOverrides);
    },
    [isImageTab, models, provider.imageModelProfiles, provider.imageModelSizeOverrides, updateModels]
  );

  const updateImageModelProfile = useCallback(
    (model: string, value: ImageGenerationProfileId | "auto") => {
      const modelId = model.trim();
      if (!modelId) return;
      onProviderChange((current) => {
        const nextProfiles = { ...current.imageModelProfiles };
        if (value === "auto") {
          delete nextProfiles[modelId];
        } else {
          nextProfiles[modelId] = value;
        }
        return {
          ...current,
          imageModelProfiles: pruneImageModelProfiles(nextProfiles, current.modelGroups.image),
        };
      });
    },
    [onProviderChange]
  );

  const updateImageModelSizeOverride = useCallback(
    (model: string, value: ImageGenerationCustomSizeMap | undefined) => {
      const modelId = model.trim();
      if (!modelId) return;
      onProviderChange((current) => {
        const nextOverrides = { ...current.imageModelSizeOverrides };
        if (value) {
          nextOverrides[modelId] = value;
        } else {
          delete nextOverrides[modelId];
        }
        return {
          ...current,
          imageModelSizeOverrides: pruneImageModelSizeOverrides(nextOverrides, current.modelGroups.image),
        };
      });
    },
    [onProviderChange]
  );

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[13px] font-black text-slate-950">{tabLabel}</div>
        <button
          type="button"
          onClick={() => updateModels([...models, ""])}
          className="flex h-9 items-center gap-1 rounded-lg border border-[#dbe3ee] bg-[#f8fafc] px-3 text-[12px] font-black text-slate-500 transition hover:border-slate-400 hover:text-slate-900"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>模型</span>
        </button>
      </div>
      <div className="grid gap-1.5">
        {models.length > 0 ? (
          models.map((model, index) => (
            <div
              key={`${provider.id}-${tab}-${index}`}
              className={[
                "grid items-center gap-1.5 rounded-xl border border-[#dbe3ee] bg-[#f8fafc] px-3 py-2",
                isImageTab ? "grid-cols-[minmax(0,1fr)_180px_28px]" : "grid-cols-[minmax(0,1fr)_28px]",
              ].join(" ")}
            >
              <input
                value={model}
                onChange={(event) => updateModelAt(index, event.target.value)}
                placeholder={`${tabLabel} model id`}
                className="min-w-0 flex-1 bg-transparent font-mono text-[12px] font-bold text-slate-900 outline-none placeholder:text-slate-400"
                aria-label={`${provider.name} ${tabLabel} model ${index + 1}`}
              />
              {isImageTab ? (
                <select
                  value={imageProfileSelectValue(provider.imageModelProfiles[model.trim()])}
                  onChange={(event) => updateImageModelProfile(model, event.target.value as ImageGenerationProfileId | "auto")}
                  disabled={!model.trim()}
                  className="h-8 min-w-0 rounded-lg border border-[#dbe3ee] bg-white px-2 text-[11px] font-black text-slate-600 outline-none disabled:cursor-not-allowed disabled:text-slate-300"
                  aria-label={`${model || tabLabel} image profile`}
                >
                  <option value="auto">Auto profile</option>
                  {imageGenerationProfileOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                type="button"
                onClick={() => updateModels(models.filter((_, itemIndex) => itemIndex !== index))}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-red-500"
                aria-label={`删除 ${model || tabLabel}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              {isImageTab ? (
                <ImageModelSizeOverrideEditor
                  key={`${model.trim()}-${formatImageModelSizeOverride(provider.imageModelSizeOverrides[model.trim()])}`}
                  model={model}
                  value={provider.imageModelSizeOverrides[model.trim()]}
                  onChange={(value) => updateImageModelSizeOverride(model, value)}
                />
              ) : null}
            </div>
          ))
        ) : (
            <button
              type="button"
              onClick={() => updateModels([""])}
              className="flex min-h-[64px] items-center justify-center rounded-xl border border-dashed border-[#dbe3ee] bg-[#fbfcfe] px-3 py-2 text-[12px] font-bold text-slate-400 transition hover:border-slate-400 hover:text-slate-700"
            >
              暂无模型
            </button>
        )}
      </div>
    </div>
  );
}

function EditableLoraList({ provider, onProviderChange }: { provider: ApiSettingsProvider; onProviderChange: ProviderEditorProps["onProviderChange"] }) {
  const loras = provider.loras;
  const firstImageModel = provider.modelGroups.image[0] ?? "";

  const updateLoras = useCallback(
    (nextLoras: ApiSettingsProviderLora[]) => {
      onProviderChange((current) => ({
        ...current,
        loras: nextLoras,
      }));
    },
    [onProviderChange]
  );

  const addLora = useCallback(() => {
    const id = createUniqueDraftId(
      "lora",
      loras.map((lora) => lora.id)
    );
    updateLoras([
      ...loras,
      {
        id,
        name: "New LoRA",
        targetModel: firstImageModel,
        strength: 0.8,
        enabled: true,
        note: "",
      },
    ]);
  }, [firstImageModel, loras, updateLoras]);

  const updateLora = useCallback(
    (index: number, changes: Partial<ApiSettingsProviderLora>) => {
      updateLoras(loras.map((lora, itemIndex) => (itemIndex === index ? { ...lora, ...changes } : lora)));
    },
    [loras, updateLoras]
  );

  return (
    <section className="rounded-lg border bg-white/[0.02] p-4" style={{ borderColor: "var(--mf-panel-border)" }}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[12px] font-black uppercase tracking-[0.08em] text-[var(--mf-text)]">LoRA</div>
          <div className="mt-1 text-[11px] font-semibold text-zinc-500">ModelScope LoRA catalog</div>
        </div>
        <button
          type="button"
          onClick={addLora}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-[#52ffd5]/35 px-3 text-[11px] font-bold text-[var(--mf-text)] transition hover:bg-[#52ffd5]/10"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>新增</span>
        </button>
      </div>
      <div className="grid gap-3">
        {loras.length > 0 ? (
          loras.map((lora, index) => (
            <div key={`${provider.id}-lora-${index}`} className="rounded-lg border border-[var(--mf-panel-border)] bg-[var(--mf-button-bg)] p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <label className="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={lora.enabled}
                    onChange={(event) => updateLora(index, { enabled: event.target.checked })}
                    className="h-4 w-4 shrink-0 accent-[#52ffd5]"
                    aria-label={`${lora.name || lora.id} enabled`}
                  />
                  <span className="truncate text-[12px] font-extrabold text-[var(--mf-text)]">{lora.name || lora.id || "Untitled LoRA"}</span>
                </label>
                <button
                  type="button"
                  onClick={() => updateLoras(loras.filter((_, itemIndex) => itemIndex !== index))}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-red-300"
                  aria-label={`删除 ${lora.name || lora.id || "LoRA"}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">名称</span>
                  <FieldShell>
                    <input
                      value={lora.name}
                      onChange={(event) => updateLora(index, { name: event.target.value })}
                      className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} LoRA name ${index + 1}`}
                    />
                  </FieldShell>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">LoRA ID</span>
                  <FieldShell>
                    <input
                      value={lora.id}
                      onChange={(event) => updateLora(index, { id: event.target.value })}
                      placeholder="namespace/lora"
                      className="min-w-0 flex-1 bg-transparent font-mono text-[11px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} LoRA id ${index + 1}`}
                    />
                  </FieldShell>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">目标模型</span>
                  <FieldShell>
                    <input
                      value={lora.targetModel}
                      onChange={(event) => updateLora(index, { targetModel: event.target.value })}
                      placeholder="base model id"
                      className="min-w-0 flex-1 bg-transparent font-mono text-[11px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} LoRA target model ${index + 1}`}
                    />
                  </FieldShell>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">强度</span>
                  <FieldShell>
                    <input
                      type="number"
                      min={0}
                      max={2}
                      step={0.05}
                      value={lora.strength}
                      onChange={(event) => updateLora(index, { strength: clampLoraStrength(event.target.valueAsNumber) })}
                      className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} LoRA strength ${index + 1}`}
                    />
                  </FieldShell>
                </label>
                <label className="grid gap-1.5 md:col-span-2">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">备注</span>
                  <FieldShell>
                    <input
                      value={lora.note}
                      onChange={(event) => updateLora(index, { note: event.target.value })}
                      placeholder="optional note"
                      className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} LoRA note ${index + 1}`}
                    />
                  </FieldShell>
                </label>
              </div>
            </div>
          ))
        ) : (
          <button
            type="button"
            onClick={addLora}
            className="rounded-lg border border-dashed border-white/12 px-3 py-3 text-left text-[12px] font-semibold text-zinc-600 transition hover:border-[#52ffd5]/35 hover:text-[var(--mf-text)]"
          >
            暂无 LoRA，点击添加
          </button>
        )}
      </div>
    </section>
  );
}

function EditableRunningHubList({
  provider,
  kind,
  title,
  onProviderChange,
}: {
  provider: ApiSettingsProvider;
  kind: RunningHubCollection;
  title: string;
  onProviderChange: ProviderEditorProps["onProviderChange"];
}) {
  const items = provider.runningHub[kind];

  const updateItems = useCallback(
    (nextItems: ApiSettingsRunningHubEntry[]) => {
      onProviderChange((current) => ({
        ...current,
        runningHub: {
          ...current.runningHub,
          [kind]: nextItems,
        },
      }));
    },
    [kind, onProviderChange]
  );

  const addItem = useCallback(() => {
    const prefix = kind === "apps" ? "app" : "workflow";
    const id = createUniqueDraftId(
      prefix,
      items.map((item) => item.id)
    );
    updateItems([
      ...items,
      {
        id,
        title: kind === "apps" ? "New App" : "New Workflow",
        note: "",
        thumbnail: "",
        enabled: true,
      },
    ]);
  }, [items, kind, updateItems]);

  const updateItem = useCallback(
    (index: number, changes: Partial<ApiSettingsRunningHubEntry>) => {
      updateItems(items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...changes } : item)));
    },
    [items, updateItems]
  );

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-black uppercase tracking-[0.08em] text-zinc-500">{title}</div>
        <button
          type="button"
          onClick={addItem}
          className="h-7 rounded-md border border-dashed border-[#52ffd5]/35 px-2 text-[10px] font-black text-[var(--mf-text)] transition hover:bg-[#52ffd5]/10"
        >
          新增
        </button>
      </div>
      <div className="grid gap-2">
        {items.length > 0 ? (
          items.map((item, index) => (
            <div key={`${provider.id}-${kind}-${index}`} className="rounded-lg border border-[var(--mf-panel-border)] bg-[var(--mf-button-bg)] p-3">
              <div className="mb-3 flex items-center justify-between gap-2">
                <label className="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(event) => updateItem(index, { enabled: event.target.checked })}
                    className="h-4 w-4 shrink-0 accent-[#52ffd5]"
                    aria-label={`${item.title || item.id} enabled`}
                  />
                  <span className="truncate text-[12px] font-extrabold text-[var(--mf-text)]">{item.title || item.id || title}</span>
                </label>
                <button
                  type="button"
                  onClick={() => updateItems(items.filter((_, itemIndex) => itemIndex !== index))}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-red-300"
                  aria-label={`删除 ${item.title || item.id || title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3">
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">标题</span>
                  <FieldShell>
                    <input
                      value={item.title}
                      onChange={(event) => updateItem(index, { title: event.target.value })}
                      className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} ${title} title ${index + 1}`}
                    />
                  </FieldShell>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">ID</span>
                  <FieldShell>
                    <input
                      value={item.id}
                      onChange={(event) => updateItem(index, { id: event.target.value })}
                      placeholder={`${kind} id`}
                      className="min-w-0 flex-1 bg-transparent font-mono text-[11px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} ${title} id ${index + 1}`}
                    />
                  </FieldShell>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">缩略图</span>
                  <FieldShell>
                    <input
                      value={item.thumbnail}
                      onChange={(event) => updateItem(index, { thumbnail: event.target.value })}
                      placeholder="https://..."
                      className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} ${title} thumbnail ${index + 1}`}
                    />
                  </FieldShell>
                </label>
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">备注</span>
                  <FieldShell>
                    <input
                      value={item.note}
                      onChange={(event) => updateItem(index, { note: event.target.value })}
                      placeholder="optional note"
                      className="min-w-0 flex-1 bg-transparent text-[12px] font-semibold text-[var(--mf-text)] outline-none"
                      aria-label={`${provider.name} ${title} note ${index + 1}`}
                    />
                  </FieldShell>
                </label>
              </div>
            </div>
          ))
        ) : (
          <button
            type="button"
            onClick={addItem}
            className="rounded-lg border border-dashed border-white/12 px-3 py-3 text-left text-[12px] font-semibold text-zinc-600 transition hover:border-[#52ffd5]/35 hover:text-[var(--mf-text)]"
          >
            暂无，点击添加
          </button>
        )}
      </div>
    </div>
  );
}

function VolcengineProjectEditor({ provider, onProviderChange }: { provider: ApiSettingsProvider; onProviderChange: ProviderEditorProps["onProviderChange"] }) {
  const updateVolcengine = useCallback(
    (changes: Partial<ApiSettingsProvider["volcengine"]>) => {
      onProviderChange((current) => ({
        ...current,
        volcengine: {
          ...current.volcengine,
          ...changes,
        },
      }));
    },
    [onProviderChange]
  );

  return (
    <div className="rounded-xl border border-[#dbe3ee] bg-[#f8fafc] p-4">
      <div className="mb-1 text-[14px] font-black text-slate-950">素材库项目</div>
      <div className="mb-4 text-[12px] font-bold text-slate-500">ProjectName 必须和视频生成 API Key 所属项目一致。</div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-2">
          <span className="text-[11px] font-black uppercase tracking-[0.08em] text-slate-500">ProjectName</span>
          <div className="flex h-10 items-center rounded-lg border border-[#dbe3ee] bg-white px-3">
            <input
              value={provider.volcengine.projectName}
              onChange={(event) => updateVolcengine({ projectName: event.target.value })}
              placeholder="default"
              className="min-w-0 flex-1 bg-transparent text-[13px] font-bold text-slate-950 outline-none placeholder:text-slate-400"
              aria-label={`${provider.name} project name`}
            />
          </div>
        </label>
        <label className="grid gap-2">
          <span className="text-[11px] font-black uppercase tracking-[0.08em] text-slate-500">Region</span>
          <div className="flex h-10 items-center rounded-lg border border-[#dbe3ee] bg-white px-3">
            <input
              value={provider.volcengine.region}
              onChange={(event) => updateVolcengine({ region: event.target.value })}
              placeholder="cn-beijing"
              className="min-w-0 flex-1 bg-transparent text-[13px] font-bold text-slate-950 outline-none placeholder:text-slate-400"
              aria-label={`${provider.name} region`}
            />
          </div>
        </label>
      </div>
    </div>
  );
}

function JimengSessionEditor({ provider, onProviderChange }: { provider: ApiSettingsProvider; onProviderChange: ProviderEditorProps["onProviderChange"] }) {
  const updateJimeng = useCallback(
    (changes: Partial<ApiSettingsProvider["jimeng"]>) => {
      onProviderChange((current) => ({
        ...current,
        jimeng: {
          ...current.jimeng,
          ...changes,
        },
      }));
    },
    [onProviderChange]
  );

  return (
    <section className="rounded-lg border bg-white/[0.02] p-4" style={{ borderColor: "var(--mf-panel-border)" }}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-[12px] font-black uppercase tracking-[0.08em] text-[var(--mf-text)]">CLI 账户</div>
        <span
          className={[
            "rounded-md border px-2 py-1 text-[10px] font-black",
            provider.jimeng.localSession ? "border-emerald-300/25 bg-emerald-500/10 text-emerald-200" : "border-white/10 bg-white/[0.03] text-zinc-600",
          ].join(" ")}
        >
          {provider.jimeng.localSession ? "已标记" : "未检测"}
        </span>
      </div>
      <div className="grid gap-3">
        <label className="grid gap-1.5">
          <span className="text-[10px] font-black uppercase tracking-[0.06em] text-zinc-500">Local Session</span>
          <FieldShell>
            <input
              type="checkbox"
              checked={provider.jimeng.localSession}
              onChange={(event) => updateJimeng({ localSession: event.target.checked })}
              className="h-4 w-4 accent-[#52ffd5]"
              aria-label={`${provider.name} local session`}
            />
            <span className="text-[12px] font-bold text-[var(--mf-text)]">{provider.jimeng.localSession ? "本地会话已标记" : "本地会话未标记"}</span>
          </FieldShell>
        </label>
        <div className="flex flex-wrap gap-2">
          {["扫码登录", "查询积分", "帮助", "退出登录"].map((item) => (
            <button key={item} type="button" disabled className="h-8 rounded-lg border border-white/10 bg-white/[0.03] px-3 text-[11px] font-bold text-zinc-600">
              {item}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function SettingsBlock({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#dfe6ef] bg-white p-6 shadow-none">
      <div className="mb-4 flex items-start justify-between gap-4 border-b border-[#e3e8ef] pb-4">
        <div className="min-w-0">
          <div className="text-[16px] font-black text-slate-950">{title}</div>
          {description ? <div className="mt-1 text-[12px] font-bold text-slate-500">{description}</div> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function OnboardingArrow() {
  return (
    <div className="flex items-center justify-center text-[#2f7cff]" aria-hidden="true">
      <span className="h-px w-12 border-t border-dashed border-[#2f7cff]" />
      <span className="-ml-0.5 text-[20px] leading-none">→</span>
    </div>
  );
}

function OnboardingSourceCard({
  label,
  primaryLabel,
  primaryHref,
  secondaryLabel,
  secondaryHref,
  primaryIcon,
}: {
  label: string;
  primaryLabel: string;
  primaryHref: string;
  secondaryLabel: string;
  secondaryHref: string;
  primaryIcon: ReactNode;
}) {
  return (
    <div className="flex min-h-[86px] flex-col justify-center rounded-xl border border-[#dbe3ee] bg-white px-4 py-3">
      <div className="mb-3 text-[12px] font-black text-slate-500">{label}</div>
      <div className="grid grid-cols-2 gap-2">
        <a
          href={primaryHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[#cbd7e6] bg-white px-3 text-[12px] font-black text-slate-950 transition hover:border-[#2f7cff]"
        >
          {primaryIcon}
          <span>{primaryLabel}</span>
        </a>
        <a
          href={secondaryHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-10 items-center justify-center gap-2 rounded-lg border border-[#cbd7e6] bg-white px-3 text-[12px] font-black text-slate-950 transition hover:border-[#2f7cff]"
        >
          <Globe2 className="h-3.5 w-3.5" />
          <span>{secondaryLabel}</span>
        </a>
      </div>
    </div>
  );
}

function OnboardingKeyField({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex min-h-[86px] flex-col justify-center rounded-xl border border-[#dbe3ee] bg-white px-4 py-3">
      <span className="mb-2 text-[12px] font-black text-slate-500">{label}</span>
      <input
        type="password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 rounded-lg border border-[#cbd7e6] bg-white px-3 text-[13px] font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:border-[#2f7cff]"
        aria-label={label}
      />
    </label>
  );
}

function ProviderOnboardingCard({
  provider,
  onCredentialSave,
}: {
  provider: ApiSettingsProvider;
  onCredentialSave: ProviderEditorProps["onCredentialSave"];
}) {
  const [apiKey, setApiKey] = useState("");
  const [walletApiKey, setWalletApiKey] = useState("");
  const isRunningHub = provider.id === "runninghub";

  const save = () => {
    if (!apiKey.trim()) return;
    onCredentialSave(isRunningHub ? { apiKey: apiKey.trim(), walletApiKey: walletApiKey.trim() } : { apiKey: apiKey.trim() });
  };

  return (
    <section className="rounded-2xl border border-[#dfe6ef] bg-white p-6 shadow-none">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[17px] font-black text-slate-950">{isRunningHub ? "RunningHub 新手引导" : "ModelScope 新手引导"}</div>
          <div className="mt-1 text-[12px] font-bold text-slate-500">
            {isRunningHub ? "RH 有 RH币和账户余额两种 Key，RH币必填，账户余额可选。" : "先获取 Token，填入 API Key 并保存后，右侧完整设置会自动显示。"}
          </div>
        </div>
        <span className="rounded-full border border-[#bfdbfe] bg-[#eff6ff] px-3 py-1 text-[10px] font-black tracking-wide text-[#2563eb]">NEW</span>
      </div>

      <div className="rounded-2xl border border-[#dbe3ee] bg-[#f6f8fb] p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="text-[14px] font-black text-slate-950">{isRunningHub ? "获取 Key 后填写并保存" : "获取 Token 后填写并保存"}</div>
          <KeyRound className="h-4 w-4 text-slate-500" />
        </div>
        <div className="grid gap-3">
          <div className="grid grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)] items-center gap-3 max-lg:grid-cols-1">
            <OnboardingSourceCard
              label={isRunningHub ? "RH币 Key" : "ModelScope Token"}
              primaryLabel={isRunningHub ? "获取 Key · 国内" : "获取 Token · 国内"}
              primaryHref={isRunningHub ? "https://www.runninghub.cn/enterprise-api/consumerApi?inviteCode=rh-v1331" : "https://www.modelscope.cn/my/access/token"}
              secondaryLabel={isRunningHub ? "获取 Key · 国外" : "获取 Token · 国外"}
              secondaryHref={isRunningHub ? "https://www.runninghub.ai/enterprise-api/consumerApi?inviteCode=rh-v1331" : "https://www.modelscope.ai/my/access/token"}
              primaryIcon={isRunningHub ? <Coins className="h-3.5 w-3.5" /> : <KeyRound className="h-3.5 w-3.5" />}
            />
            <OnboardingArrow />
            <OnboardingKeyField
              label={isRunningHub ? "RH币 API Key · 必填" : "API Key"}
              placeholder={isRunningHub ? "粘贴 RH币 API Key" : "粘贴 ModelScope Token"}
              value={apiKey}
              onChange={setApiKey}
            />
          </div>

          {isRunningHub ? (
            <div className="grid grid-cols-[minmax(0,1fr)_56px_minmax(0,1fr)] items-center gap-3 max-lg:grid-cols-1">
              <OnboardingSourceCard
                label="账户余额 Key"
                primaryLabel="获取余额 Key · 国内"
                primaryHref="https://www.runninghub.cn/enterprise-api/sharedApi?inviteCode=rh-v1331"
                secondaryLabel="获取余额 Key · 国外"
                secondaryHref="https://www.runninghub.ai/enterprise-api/sharedApi?inviteCode=rh-v1331"
                primaryIcon={<WalletCards className="h-3.5 w-3.5" />}
              />
              <OnboardingArrow />
              <OnboardingKeyField label="账户余额 API Key · 可选" placeholder="需要账户余额时再粘贴" value={walletApiKey} onChange={setWalletApiKey} />
            </div>
          ) : null}
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={save}
            disabled={!apiKey.trim()}
            className="flex h-12 min-w-[172px] items-center justify-center gap-2 rounded-xl bg-[#334155] px-5 text-[13px] font-black text-white transition hover:bg-[#475569] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            <span>保存</span>
          </button>
        </div>
      </div>
    </section>
  );
}

function providerCredentialEnvName(providerId: string, field: keyof ApiSettingsProviderCredential) {
  const providerPart = providerId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const suffix =
    field === "walletApiKey"
      ? "WALLET_KEY"
      : field === "accessKeyId"
        ? "ACCESS_KEY_ID"
        : field === "secretAccessKey"
          ? "SECRET_ACCESS_KEY"
          : "KEY";
  return `API_PROVIDER_${providerPart || "CUSTOM"}_${suffix}`;
}

function providerCredentialHint(provider: ApiSettingsProvider, field: keyof ApiSettingsProviderCredential, saved: boolean) {
  const envName = providerCredentialEnvName(provider.id, field);
  if (field === "walletApiKey") return saved ? `账户余额 Key 已保存：${envName}` : "账户余额 Key 未保存。";
  if (field === "accessKeyId") return saved ? `AK 已保存：${envName}` : "AK 未保存。";
  if (field === "secretAccessKey") return saved ? `SK 已保存：${envName}` : "SK 未保存。";
  if (provider.id === "volcengine") return saved ? `方舟 API Key 已保存：${envName}` : "还没有保存方舟 API Key。";
  if (provider.id === "runninghub") return saved ? `RH币 Key 已保存：${envName}` : "还没有保存 RH币 Key。";
  return saved ? `当前 Key 已保存：${envName}` : "还没有保存 Key。";
}

function ProviderKeyPanel({
  provider,
  credential,
  field,
  label,
  description,
  placeholder,
  onCredentialSave,
}: {
  provider: ApiSettingsProvider;
  credential: ApiSettingsProviderCredential;
  field: keyof ApiSettingsProviderCredential;
  label: string;
  description?: string;
  placeholder: string;
  onCredentialSave: ProviderEditorProps["onCredentialSave"];
}) {
  const [value, setValue] = useState("");
  const saved = Boolean(credential[field].trim());

  const saveKey = () => {
    if (!value.trim()) return;
    onCredentialSave({ [field]: value.trim() } as Partial<ApiSettingsProviderCredential>);
    setValue("");
  };

  const clearKey = () => {
    setValue("");
    onCredentialSave({ [field]: "" } as Partial<ApiSettingsProviderCredential>);
  };

  return (
    <div className="grid gap-2">
      <div className="grid gap-1">
        <div className="text-[12px] font-black text-slate-500">{label}</div>
        {description ? <div className="text-[11px] font-bold text-slate-500">{description}</div> : null}
      </div>
      <div className="rounded-xl border border-[#dbe3ee] bg-[#f8fafc] p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="flex h-11 min-w-0 items-center rounded-lg border border-[#dbe3ee] bg-white px-3">
            <input
              type="password"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={saved ? "保持当前 Key" : placeholder}
              className="min-w-0 flex-1 bg-transparent text-[13px] font-bold text-slate-950 outline-none placeholder:text-slate-400"
              aria-label={`${displayProviderName(provider)} ${label}`}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={saveKey}
              disabled={!value.trim()}
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#dbe3ee] bg-white text-slate-500 transition hover:border-slate-400 hover:text-slate-950 disabled:text-slate-300"
              aria-label={`保存 ${label}`}
            >
              <Check className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={clearKey}
              disabled={!saved && !value.trim()}
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#dbe3ee] bg-white text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:text-slate-300"
              aria-label={`清除 ${label}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      <div className="text-[12px] font-bold text-slate-500">{providerCredentialHint(provider, field, saved)}</div>
    </div>
  );
}

function ProviderVerifyRow({
  provider,
  credential,
  canEditProtocol,
  onProviderChange,
}: {
  provider: ApiSettingsProvider;
  credential: ApiSettingsProviderCredential;
  canEditProtocol: boolean;
  onProviderChange: ProviderEditorProps["onProviderChange"];
}) {
  const [verifyState, setVerifyState] = useState<{ status: "idle" | "testing" | "success" | "error"; message: string }>({
    status: "idle",
    message: "",
  });

  const requestVerify = async (path: "test-connection" | "probe-async") => {
    setVerifyState({ status: "testing", message: path === "test-connection" ? "正在验证地址..." : "正在验证协议..." });
    try {
      const payload = await verifyProviderForWorkspace({ path, providerId: provider.id, provider, credential });
      const message =
        typeof payload.message === "string"
          ? payload.message
          : typeof payload.error === "string"
            ? payload.error
            : payload.ok !== false
              ? "验证完成。"
              : "验证失败。";
      if (payload.ok !== false) {
        const nextProtocol = payload.protocol;
        if (canEditProtocol && isApiSettingsProviderProtocol(nextProtocol)) {
          onProviderChange((current) => ({ ...current, protocol: nextProtocol }));
        }
        setVerifyState({ status: "success", message });
        return;
      }
      setVerifyState({ status: "error", message });
    } catch {
      setVerifyState({ status: "error", message: "验证请求失败。" });
    }
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void requestVerify("test-connection")}
          disabled={verifyState.status === "testing"}
          className="flex h-9 items-center gap-2 rounded-lg border border-[#dbe3ee] bg-white px-3 text-[12px] font-black text-slate-600 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-wait disabled:opacity-60"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>{verifyState.status === "testing" ? "验证中" : "验证地址"}</span>
        </button>
        {canEditProtocol ? (
          <>
            <button
              type="button"
              onClick={() => void requestVerify("probe-async")}
              disabled={verifyState.status === "testing"}
              className="flex h-9 items-center gap-2 rounded-lg border border-[#dbe3ee] bg-white px-3 text-[12px] font-black text-slate-600 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-wait disabled:opacity-60"
            >
              <Radar className="h-3.5 w-3.5" />
              <span>验证协议</span>
            </button>
            <div className="flex h-9 min-w-[160px] items-center rounded-lg border border-[#dbe3ee] bg-white px-3">
              <select
                value={provider.protocol}
                onChange={(event) => onProviderChange((current) => ({ ...current, protocol: event.target.value as ApiSettingsProviderProtocol }))}
                className="h-8 min-w-0 flex-1 bg-transparent text-[12px] font-black text-slate-950 outline-none"
                aria-label={`${displayProviderName(provider)} 协议`}
              >
                {providerProtocolOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : null}
      </div>
      {verifyState.message ? (
        <div
          className={[
            "rounded-lg border px-3 py-2 text-[11px] font-bold",
            verifyState.status === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : verifyState.status === "error"
                ? "border-amber-200 bg-amber-50 text-amber-700"
                : "border-slate-200 bg-slate-50 text-slate-500",
          ].join(" ")}
        >
          {verifyState.message}
        </div>
      ) : null}
    </div>
  );
}

function ProviderConnectionBlock({
  provider,
  credential,
  canEditProtocol,
  onProviderChange,
  onCredentialSave,
}: Pick<ProviderEditorProps, "provider" | "credential" | "onProviderChange" | "onCredentialSave"> & { canEditProtocol: boolean }) {
  const updateProvider = useCallback(
    (changes: Partial<ApiSettingsProvider>) => {
      onProviderChange((current) => ({ ...current, ...changes }));
    },
    [onProviderChange]
  );

  return (
    <SettingsBlock title="基本信息" description="平台显示名、唯一 ID 和请求地址">
      <div className="grid gap-4">
        <label className="grid gap-2">
          <span className="text-[12px] font-black text-slate-500">平台名称</span>
          <FieldShell>
            <input
              value={displayProviderName(provider)}
              onChange={(event) => updateProvider({ name: event.target.value })}
              readOnly={isFixedProviderId(provider.id)}
              className="min-w-0 flex-1 bg-transparent text-[14px] font-black text-slate-950 outline-none read-only:text-slate-950"
              aria-label={`${displayProviderName(provider)} 名称`}
            />
          </FieldShell>
          <span className="text-[12px] font-black text-slate-500">
            平台 ID: <span className="font-mono text-slate-950">{provider.id}</span>
          </span>
        </label>
        <label className="grid gap-2">
          <span className="text-[12px] font-black text-slate-500">请求地址</span>
          <FieldShell>
            <input
              value={provider.baseUrl}
              onChange={(event) => updateProvider({ baseUrl: event.target.value })}
              placeholder="https://api.example.com/v1"
              className="min-w-0 flex-1 bg-transparent text-[14px] font-black text-slate-950 outline-none placeholder:text-slate-400"
              aria-label={`${displayProviderName(provider)} Base URL`}
            />
          </FieldShell>
          {provider.id === "modelscope" ? (
            <span className="text-[12px] font-bold leading-6 text-slate-500">
              国内默认请求地址: https://api-inference.modelscope.cn/v1<br />
              国外使用请求地址: https://api-inference.modelscope.ai/v1
            </span>
          ) : null}
          {provider.id === "runninghub" ? <span className="text-[12px] font-bold text-slate-500">国外地址: https://www.runninghub.ai</span> : null}
          {provider.id === "volcengine" ? (
            <span className="text-[12px] font-bold leading-6 text-slate-500">方舟默认请求地址: https://ark.cn-beijing.volces.com/api/v3 Seedance 视频生成使用方舟 API Key，验证会请求 /api/v3/models。</span>
          ) : null}
        </label>

        {provider.id === "runninghub" ? (
          <div className="grid gap-3 md:grid-cols-2">
            <ProviderKeyPanel
              provider={provider}
              credential={credential}
              field="apiKey"
              label="RH币 API Key · 必填"
              description="使用 RH币 接口时填写"
              placeholder="输入 RH币 API Key"
              onCredentialSave={onCredentialSave}
            />
            <ProviderKeyPanel
              provider={provider}
              credential={credential}
              field="walletApiKey"
              label="账户余额 API Key · 可选"
              description="使用账户余额接口时填写"
              placeholder="输入账户余额 Key"
              onCredentialSave={onCredentialSave}
            />
          </div>
        ) : provider.id === "volcengine" ? (
          <div className="grid gap-4">
            <ProviderKeyPanel
              provider={provider}
              credential={credential}
              field="apiKey"
              label="方舟 API Key · 生成视频"
              description="用于 Seedance 生成接口，Authorization: Bearer。"
              placeholder="输入方舟 API Key"
              onCredentialSave={onCredentialSave}
            />
            <div className="grid gap-3 md:grid-cols-2">
              <ProviderKeyPanel
                provider={provider}
                credential={credential}
                field="accessKeyId"
                label="素材库 Access Key ID"
                description="用于 CreateAssetGroup / CreateAsset / GetAsset。"
                placeholder="Access Key ID"
                onCredentialSave={onCredentialSave}
              />
              <ProviderKeyPanel
                provider={provider}
                credential={credential}
                field="secretAccessKey"
                label="素材库 Secret Access Key"
                description="用于素材库 Access Key 鉴权。"
                placeholder="Secret Access Key"
                onCredentialSave={onCredentialSave}
              />
            </div>
            <VolcengineProjectEditor provider={provider} onProviderChange={onProviderChange} />
          </div>
        ) : provider.id === "jimeng" ? (
          <JimengSessionEditor provider={provider} onProviderChange={onProviderChange} />
        ) : (
          <ProviderKeyPanel
            provider={provider}
            credential={credential}
            field="apiKey"
            label={provider.keyLabel || "API Key"}
            placeholder="输入 API Key"
            onCredentialSave={onCredentialSave}
          />
        )}

        <ProviderVerifyRow provider={provider} credential={credential} canEditProtocol={canEditProtocol} onProviderChange={onProviderChange} />
      </div>
    </SettingsBlock>
  );
}

function createProviderModelPickerState(provider: ApiSettingsProvider, fetched: ProviderFetchedModels): ProviderModelPickerState {
  const existing = {
    image: new Set(provider.modelGroups.image),
    chat: new Set(provider.modelGroups.chat),
    video: new Set(provider.modelGroups.video),
  };
  const all = Array.from(new Set([...fetched.all, ...provider.modelGroups.image, ...provider.modelGroups.chat, ...provider.modelGroups.video])).sort();
  const category: Record<string, ApiSettingsTab> = {};
  const selected: Record<string, boolean> = {};

  for (const modelId of all) {
    if (existing.image.has(modelId)) category[modelId] = "image";
    else if (existing.video.has(modelId)) category[modelId] = "video";
    else if (existing.chat.has(modelId)) category[modelId] = "chat";
    else if (fetched.image.has(modelId)) category[modelId] = "image";
    else if (fetched.video.has(modelId)) category[modelId] = "video";
    else category[modelId] = "chat";

    selected[modelId] = existing.image.has(modelId) || existing.chat.has(modelId) || existing.video.has(modelId);
  }

  return { category, selected };
}

function ModelPickerOverlay({
  open,
  provider,
  state,
  activeCategory,
  filter,
  onActiveCategoryChange,
  onFilterChange,
  onStateChange,
  onApply,
  onClose,
}: {
  open: boolean;
  provider: ApiSettingsProvider;
  state: ProviderModelPickerState;
  activeCategory: ProviderModelPickerCategory;
  filter: string;
  onActiveCategoryChange: (category: ProviderModelPickerCategory) => void;
  onFilterChange: (filter: string) => void;
  onStateChange: (updater: (state: ProviderModelPickerState) => ProviderModelPickerState) => void;
  onApply: () => void;
  onClose: () => void;
}) {
  if (!open) return null;

  const allModelIds = Object.keys(state.category).sort((a, b) => a.localeCompare(b));
  const normalizedFilter = filter.trim().toLowerCase();
  const visibleModelIds = allModelIds.filter((modelId) => {
    if (normalizedFilter && !modelId.toLowerCase().includes(normalizedFilter)) return false;
    return activeCategory === "all" || state.category[modelId] === activeCategory;
  });
  const totals = { all: allModelIds.length, image: 0, chat: 0, video: 0 };
  const selecteds = { all: 0, image: 0, chat: 0, video: 0 };

  for (const modelId of allModelIds) {
    const category = state.category[modelId];
    totals[category] += 1;
    if (state.selected[modelId]) {
      selecteds[category] += 1;
      selecteds.all += 1;
    }
  }

  const toggleModel = (modelId: string) => {
    onStateChange((current) => ({
      ...current,
      selected: {
        ...current.selected,
        [modelId]: !current.selected[modelId],
      },
    }));
  };
  const changeModelCategory = (modelId: string, category: ApiSettingsTab) => {
    onStateChange((current) => ({
      ...current,
      category: {
        ...current.category,
        [modelId]: category,
      },
      selected: {
        ...current.selected,
        [modelId]: true,
      },
    }));
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/45 p-8">
      <div className="flex max-h-[90vh] w-full max-w-[780px] flex-col overflow-hidden rounded-2xl border border-[#cfd8e6] bg-white shadow-[0_28px_64px_rgba(15,23,42,0.25)]">
        <div className="flex items-start justify-between gap-4 border-b border-[#e3e8ef] px-5 py-4">
          <div className="min-w-0">
            <div className="text-[15px] font-black text-slate-950">选择模型 · {displayProviderName(provider)}</div>
            <div className="mt-1 text-[11px] font-bold text-slate-500">
              共 {totals.all} 个模型 · 当前显示 {visibleModelIds.length} 个
            </div>
          </div>
          <button type="button" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-[#f3f5f8] hover:text-slate-950" aria-label="关闭模型选择器">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-b border-[#e3e8ef] px-5 py-3">
          <input
            value={filter}
            onChange={(event) => onFilterChange(event.target.value)}
            placeholder="搜索模型"
            className="h-9 min-w-[180px] flex-1 rounded-lg border border-[#dbe3ee] bg-[#f8fafc] px-3 text-[12px] font-bold text-slate-950 outline-none placeholder:text-slate-400 focus:border-slate-500"
          />
          <div className="flex rounded-lg border border-[#dbe3ee] bg-[#f3f5f8] p-1">
            {providerModelPickerCategories.map((category) => (
              <button
                key={category.id}
                type="button"
                onClick={() => onActiveCategoryChange(category.id)}
                className={[
                  "flex h-8 items-center gap-1.5 rounded-md px-3 text-[11px] font-black transition",
                  activeCategory === category.id ? "bg-white text-slate-950 shadow-sm" : "text-slate-500 hover:text-slate-950",
                ].join(" ")}
              >
                <span>{category.label}</span>
                <span className="rounded bg-[#e3e8ef] px-1.5 py-0.5 text-[10px] text-slate-500">
                  {selecteds[category.id]}/{totals[category.id]}
                </span>
              </button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {visibleModelIds.length > 0 ? (
            visibleModelIds.map((modelId) => {
              const checked = state.selected[modelId] === true;
              return (
                <div
                  key={modelId}
                  className={[
                    "grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3 border-b border-[#edf1f6] px-3 py-2.5 transition",
                    checked ? "bg-[#f8fafc]" : "hover:bg-[#f8fafc]",
                  ].join(" ")}
                >
                  <button
                    type="button"
                    onClick={() => toggleModel(modelId)}
                    className={[
                      "flex h-[18px] w-[18px] items-center justify-center rounded border text-white transition",
                      checked ? "border-slate-950 bg-slate-950" : "border-[#cbd5e1] bg-white hover:border-slate-500",
                    ].join(" ")}
                    aria-label={checked ? `取消选择 ${modelId}` : `选择 ${modelId}`}
                  >
                    {checked ? <Check className="h-3 w-3" /> : null}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleModel(modelId)}
                    className="min-w-0 truncate text-left font-mono text-[13px] font-bold text-slate-950"
                    title={modelId}
                  >
                    {modelId}
                  </button>
                  <select
                    value={state.category[modelId]}
                    onChange={(event) => changeModelCategory(modelId, event.target.value as ApiSettingsTab)}
                    className="h-8 rounded-lg border border-[#dbe3ee] bg-white px-2 text-[11px] font-black text-slate-600 outline-none"
                    aria-label={`${modelId} 类型`}
                  >
                    <option value="image">生图</option>
                    <option value="chat">LLM</option>
                    <option value="video">视频</option>
                  </select>
                </div>
              );
            })
          ) : (
            <div className="flex min-h-[220px] items-center justify-center text-[12px] font-bold text-slate-400">无匹配模型</div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-[#d7dee9] bg-[#eef2f7] px-5 py-3 text-[11px] font-black text-slate-600">
          <span className="text-slate-950">已选</span>
          <span className="rounded-lg bg-slate-800 px-3 py-1.5 text-white">生图 {selecteds.image}</span>
          <span className="rounded-lg bg-slate-800 px-3 py-1.5 text-white">LLM {selecteds.chat}</span>
          <span className="rounded-lg bg-slate-800 px-3 py-1.5 text-white">视频 {selecteds.video}</span>
          <span className="ml-auto text-slate-500">未选 {totals.all - selecteds.all}</span>
        </div>
        <div className="flex justify-end gap-2 border-t border-[#e3e8ef] px-5 py-3">
          <button type="button" onClick={onClose} className="flex h-9 items-center rounded-lg border border-[#dbe3ee] bg-white px-4 text-[12px] font-black text-slate-500 transition hover:border-slate-400 hover:text-slate-950">
            取消
          </button>
          <button type="button" onClick={onApply} className="flex h-9 items-center rounded-lg bg-slate-900 px-4 text-[12px] font-black text-white transition hover:bg-slate-700">
            应用
          </button>
        </div>
      </div>
    </div>
  );
}

function ProviderModelsBlock({
  provider,
  credential,
  onProviderChange,
}: {
  provider: ApiSettingsProvider;
  credential: ApiSettingsProviderCredential;
  onProviderChange: ProviderEditorProps["onProviderChange"];
}) {
  const [fetchState, setFetchState] = useState<{ status: "idle" | "fetching" | "success" | "error"; message: string }>({
    status: "idle",
    message: "",
  });
  const [fetchedModels, setFetchedModels] = useState<ProviderFetchedModels | null>(null);
  const [pickerState, setPickerState] = useState<ProviderModelPickerState>({ category: {}, selected: {} });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<ProviderModelPickerCategory>("all");
  const [pickerFilter, setPickerFilter] = useState("");

  const fetchModels = async () => {
    setFetchState({ status: "fetching", message: "正在从上游拉取模型列表..." });
    try {
      const payload = await fetchProviderModelsForWorkspace({ providerId: provider.id, provider, credential });
      if (payload.error) {
        throw new Error(typeof payload.error === "string" ? payload.error : typeof payload.message === "string" ? payload.message : "拉取模型失败。");
      }
      const nextFetchedModels: ProviderFetchedModels = {
        all: Array.isArray(payload.all) ? payload.all.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : [],
        image: new Set(Array.isArray(payload.image_models) ? payload.image_models.filter((item): item is string => typeof item === "string") : []),
        chat: new Set(Array.isArray(payload.chat_models) ? payload.chat_models.filter((item): item is string => typeof item === "string") : []),
        video: new Set(Array.isArray(payload.video_models) ? payload.video_models.filter((item): item is string => typeof item === "string") : []),
      };
      setFetchedModels(nextFetchedModels);
      setPickerState(createProviderModelPickerState(provider, nextFetchedModels));
      setPickerCategory("all");
      setPickerFilter("");
      setPickerOpen(true);
      setFetchState({
        status: "success",
        message: typeof payload.message === "string" ? payload.message : `已拉取 ${nextFetchedModels.all.length} 个模型。`,
      });
    } catch (error) {
      setFetchState({ status: "error", message: error instanceof Error ? error.message : "拉取模型失败。" });
    }
  };

  const openPicker = () => {
    const seed = fetchedModels ?? {
      all: Array.from(new Set([...provider.modelGroups.image, ...provider.modelGroups.chat, ...provider.modelGroups.video])),
      image: new Set(provider.modelGroups.image),
      chat: new Set(provider.modelGroups.chat),
      video: new Set(provider.modelGroups.video),
    };
    setPickerState(createProviderModelPickerState(provider, seed));
    setPickerOpen(true);
  };

  const applyPicker = () => {
    const nextModelGroups = {
      image: [] as string[],
      chat: [] as string[],
      video: [] as string[],
    };
    for (const [modelId, selected] of Object.entries(pickerState.selected)) {
      if (!selected) continue;
      nextModelGroups[pickerState.category[modelId] ?? "chat"].push(modelId);
    }
    onProviderChange((current) => ({
      ...current,
      modelGroups: {
        image: nextModelGroups.image.sort(),
        chat: nextModelGroups.chat.sort(),
        video: nextModelGroups.video.sort(),
      },
      imageModelProfiles: pruneImageModelProfiles(current.imageModelProfiles, nextModelGroups.image),
      imageModelSizeOverrides: pruneImageModelSizeOverrides(current.imageModelSizeOverrides, nextModelGroups.image),
    }));
    setFetchState({
      status: "success",
      message: `已应用 · 生图 ${nextModelGroups.image.length} / LLM ${nextModelGroups.chat.length} / 视频 ${nextModelGroups.video.length}，点保存后同步到画布。`,
    });
    setPickerOpen(false);
  };

  return (
    <>
      <section className="flex items-center justify-between gap-4 rounded-2xl border border-[#dfe6ef] bg-white p-5 shadow-none">
        <div>
          <div className="text-[16px] font-black text-slate-950">模型列表</div>
          <div className="mt-1 text-[12px] font-bold text-slate-500">从上游 API 自动拉取所有可用模型并按类型分类（image / chat / video）</div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchModels()}
            disabled={fetchState.status === "fetching"}
            className="flex h-10 items-center gap-2 rounded-xl bg-[#334155] px-4 text-[12px] font-black text-white opacity-100 transition hover:bg-[#475569] disabled:cursor-wait disabled:opacity-60"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{fetchState.status === "fetching" ? "拉取中" : "拉取模型"}</span>
          </button>
          <button
            type="button"
            onClick={openPicker}
            disabled={!fetchedModels && providerModelCount(provider) === 0}
            className="flex h-10 items-center gap-2 rounded-xl border border-[#dfe6ef] bg-[#f8fafc] px-4 text-[12px] font-black text-slate-600 transition hover:border-slate-400 hover:text-slate-950 disabled:cursor-not-allowed disabled:text-slate-300"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>选择模型</span>
          </button>
        </div>
      </section>
      {fetchState.message ? (
        <div
          className={[
            "rounded-xl border px-4 py-3 text-[12px] font-bold",
            fetchState.status === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : fetchState.status === "error"
                ? "border-amber-200 bg-amber-50 text-amber-700"
                : "border-slate-200 bg-white text-slate-500",
          ].join(" ")}
        >
          {fetchState.message}
        </div>
      ) : null}
      <div className="grid gap-5">
        <SettingsBlock title="生图模型" description="在线生图和无限画布 API 生成使用。">
          <EditableModelGroup tab="image" provider={provider} onProviderChange={onProviderChange} />
        </SettingsBlock>
        <SettingsBlock title="聊天模型" description="GPT 对话和 LLM 节点使用。">
          <EditableModelGroup tab="chat" provider={provider} onProviderChange={onProviderChange} />
        </SettingsBlock>
        <SettingsBlock title="视频模型" description="无限画布视频生成节点使用。">
          <EditableModelGroup tab="video" provider={provider} onProviderChange={onProviderChange} />
        </SettingsBlock>
      </div>
      <ModelPickerOverlay
        open={pickerOpen}
        provider={provider}
        state={pickerState}
        activeCategory={pickerCategory}
        filter={pickerFilter}
        onActiveCategoryChange={setPickerCategory}
        onFilterChange={setPickerFilter}
        onStateChange={setPickerState}
        onApply={applyPicker}
        onClose={() => setPickerOpen(false)}
      />
    </>
  );
}

function SpecialProviderEditor({ provider, credential, onProviderChange, onCredentialSave }: ProviderEditorProps) {
  const shouldShowOnboarding = (provider.id === "modelscope" || provider.id === "runninghub") && !credential.apiKey.trim();
  const fixedProtocol = isFixedProviderId(provider.id) || provider.id === "jimeng" || provider.id === "runninghub";

  if (shouldShowOnboarding) {
    return <ProviderOnboardingCard key={provider.id} provider={provider} onCredentialSave={onCredentialSave} />;
  }

  return (
    <div className="grid gap-5">
      <ProviderConnectionBlock
        provider={provider}
        credential={credential}
        canEditProtocol={!fixedProtocol}
        onProviderChange={onProviderChange}
        onCredentialSave={onCredentialSave}
      />

      {provider.id === "runninghub" ? (
        <section className="rounded-2xl border border-[#dfe6ef] bg-white p-6 shadow-none">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <div className="text-[16px] font-black text-slate-950">应用与工作流</div>
              <div className="mt-1 text-[12px] font-bold text-slate-500">粘贴运行路径后，点击右侧创建卡片。</div>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <EditableRunningHubList provider={provider} kind="apps" title="AI 应用" onProviderChange={onProviderChange} />
            <EditableRunningHubList provider={provider} kind="workflows" title="工作流" onProviderChange={onProviderChange} />
          </div>
        </section>
      ) : null}

      <ProviderModelsBlock provider={provider} credential={credential} onProviderChange={onProviderChange} />
      {provider.id === "modelscope" ? <EditableLoraList provider={provider} onProviderChange={onProviderChange} /> : null}
    </div>
  );
}

function WorkspaceBody({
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
  onSave: (settingsSnapshot?: ApiSettingsState) => void;
  onTestConnection: (tab: ApiSettingsTab, modelId: string) => void;
  onResetTestState: (tab?: ApiSettingsTab, modelId?: string) => void;
  onClose: () => void;
}) {
  const [activeProvider, setActiveProvider] = useState<ApiSettingsSection>("modelscope");
  const providerCards = useMemo(() => createProviderCards(settings), [settings]);
  const visibleProviderIds = useMemo(() => new Set(providerCards.map((item) => item.id)), [providerCards]);
  const resolvedActiveProvider = visibleProviderIds.has(activeProvider) ? activeProvider : (providerCards[0]?.id ?? "modelscope");
  const provider = settings.providers.find((item) => item.id === resolvedActiveProvider) ?? null;
  const providerCredential = provider ? (settings.providerCredentials[provider.id] ?? createEmptyApiSettingsProviderCredential()) : createEmptyApiSettingsProviderCredential();
  const canDeleteProvider = isDeletableProvider(provider);

  const addProvider = useCallback(() => {
    const customProvider = createCustomApiSettingsProvider(settings.providers);
    onSettingsChange((current) => ({
      ...current,
      providers: [...current.providers, customProvider],
    }));
    setActiveProvider(customProvider.id);
  }, [onSettingsChange, settings.providers]);

  const updateActiveProvider = useCallback(
    (updater: (provider: ApiSettingsProvider) => ApiSettingsProvider) => {
      if (!provider) return;
      const providerId = provider.id;
      onSettingsChange((current) => ({
        ...current,
        providers: current.providers.map((item) => (item.id === providerId ? updater(item) : item)),
      }));
    },
    [onSettingsChange, provider]
  );

  const updateActiveProviderCredential = useCallback(
    (field: keyof ApiSettingsProviderCredential, value: string) => {
      if (!provider) return;
      const providerId = provider.id;
      onSettingsChange((current) => {
        const currentCredential = current.providerCredentials[providerId] ?? createEmptyApiSettingsProviderCredential();
        const nextCredential = {
          ...currentCredential,
          [field]: value,
        };
        const providerCredentials = { ...current.providerCredentials };
        if (hasApiSettingsProviderCredentialValue(nextCredential)) {
          providerCredentials[providerId] = nextCredential;
        } else {
          delete providerCredentials[providerId];
        }

        return {
          ...current,
          providerCredentials,
        };
      });
    },
    [onSettingsChange, provider]
  );

  const saveActiveProviderCredential = useCallback(
    (changes: Partial<ApiSettingsProviderCredential>) => {
      if (!provider) return;
      const providerId = provider.id;
      const nextCredential = {
        ...providerCredential,
        ...changes,
      };
      const providerCredentials = { ...settings.providerCredentials };
      if (hasApiSettingsProviderCredentialValue(nextCredential)) {
        providerCredentials[providerId] = nextCredential;
      } else {
        delete providerCredentials[providerId];
      }

      const nextSettings = {
        ...settings,
        providerCredentials,
      };
      onSettingsChange(nextSettings);
      onSave(nextSettings);
    },
    [onSave, onSettingsChange, provider, providerCredential, settings]
  );

  const deleteActiveProvider = useCallback(() => {
    if (!provider || isFixedProviderId(provider.id)) return;
    const providerId = provider.id;
    onSettingsChange((current) => {
      const providerCredentials = { ...current.providerCredentials };
      delete providerCredentials[providerId];
      const providers =
        provider.source === "custom"
          ? current.providers.filter((item) => item.id !== providerId)
          : current.providers.map((item) => (item.id === providerId ? { ...item, enabled: false } : item));

      return {
        ...current,
        providers,
        providerCredentials,
      };
    });
    setActiveProvider("modelscope");
  }, [onSettingsChange, provider]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div
      className="mf-api-settings-surface fixed bottom-0 right-0 top-0 z-[35] overflow-y-auto bg-[#f6f7f9] text-slate-950"
      style={{ left: "var(--mf-canvas-studio-sidebar-width, 80px)" }}
    >
      <div className="mx-auto flex min-h-full w-full max-w-[1480px] flex-col px-8 py-10 max-md:px-4" role="dialog" aria-modal="true" aria-label="API 设置">
        <div className="flex w-full shrink-0 items-end justify-between gap-6 px-1 pb-7">
          <div className="min-w-0">
            <div className="text-[26px] font-black leading-none text-slate-950">API 设置</div>
            <div className="mt-2 max-w-[520px] text-[12.5px] font-semibold leading-6 text-slate-500">管理平台、地址、Key、协议和模型。</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#dbe3ee] bg-white text-slate-500 transition hover:border-slate-400 hover:text-slate-950"
            aria-label="关闭 API 设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid w-full flex-1 grid-cols-[320px_minmax(760px,1fr)] items-start gap-10 max-xl:grid-cols-[280px_minmax(0,1fr)] max-lg:grid-cols-1">
          <ProviderList items={providerCards} activeProvider={resolvedActiveProvider} onSelectProvider={setActiveProvider} onAddProvider={addProvider} />
          <main className="flex min-w-0 flex-col gap-5">
            <NoticeBanner notice={notice} />
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#dfe6ef] bg-white px-6 py-5 shadow-none">
              <div className="min-w-0">
                <div className="truncate text-[22px] font-black leading-tight text-slate-950">{provider ? displayProviderName(provider) : "平台"}</div>
                <div className="mt-1 truncate text-[12px] font-bold text-slate-500">配置基础信息、API Key 和可用模型</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {canDeleteProvider ? (
                  <button
                    type="button"
                    onClick={deleteActiveProvider}
                    className="flex h-9 items-center gap-2 rounded-lg border border-red-200 bg-white px-3 text-[12px] font-bold text-red-600 transition hover:border-red-300 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>删除</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onSave()}
                  disabled={saveState === "saving"}
                  className="flex h-9 items-center gap-2 rounded-lg bg-[#334155] px-4 text-[12px] font-black text-white transition hover:bg-[#475569] disabled:cursor-wait disabled:bg-[#334155]/60"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saveState === "saving" ? "保存中" : "保存"}</span>
                </button>
              </div>
            </div>
            {provider?.id === "minflow" ? (
              <CurrentProviderEditor
                settings={settings}
                onSettingsChange={onSettingsChange}
                onResetTestState={onResetTestState}
                onTestConnection={onTestConnection}
                testStates={testStates}
              />
            ) : provider ? (
              <SpecialProviderEditor
                provider={provider}
                credential={providerCredential}
                onProviderChange={updateActiveProvider}
                onCredentialChange={updateActiveProviderCredential}
                onCredentialSave={saveActiveProviderCredential}
                onDeleteProvider={deleteActiveProvider}
              />
            ) : (
              <div className="flex min-h-[360px] items-center justify-center rounded-2xl border border-dashed border-[#dbe3ee] bg-white text-sm font-semibold text-slate-400">暂无平台配置</div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

export function ApiSettingsWorkspace({ open, onClose }: ApiSettingsWorkspaceProps) {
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
      const payload = await writeApiSettingsForWorkspace(apiSettingsStateToServerSettings(settingsSnapshot));

      if (!payload.settings) {
        throw new Error(typeof payload.error === "string" ? payload.error : "Failed to save API settings.");
      }

      const savedState = apiSettingsStateFromServerSettings(payload.settings);
      setApiSettings(savedState);
      setApiSettingsSaveState("saved");
      removeLocalApiSettingsDraft();
      const message = { type: "providers-changed", updated_at: Date.now() };
      try {
        const channel = new BroadcastChannel("studio-api");
        channel.postMessage(message);
        channel.close();
      } catch {
        // BroadcastChannel is optional; postMessage keeps same-window listeners updated.
      }
      try {
        window.postMessage(message, "*");
      } catch {
        // Ignore browser messaging failures.
      }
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
    if (!open) return;

    let cancelled = false;

    const loadSettings = async () => {
      setApiSettingsNotice({ tone: "info", text: "正在读取本地 API 设置。" });
      setApiSettingsSaveState("idle");
      setApiSettingsTestStates({});

      try {
        const payload = await readApiSettingsForWorkspace();

        if (!payload.settings) {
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
  }, [open, saveApiSettingsToServer]);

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
        const payload = await testApiSettingsConnectionForWorkspace({ tab, modelConfigId: modelId });
        const ok = payload.ok === true;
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

  if (!open) return null;

  return (
    <WorkspaceBody
      settings={apiSettings}
      onSettingsChange={updateApiSettingsDraft}
      notice={apiSettingsNotice}
      saveState={apiSettingsSaveState}
      testStates={apiSettingsTestStates}
      onSave={(settingsSnapshot) => {
        void saveApiSettingsToServer(settingsSnapshot ?? apiSettings);
      }}
      onTestConnection={testApiSettingsConnection}
      onResetTestState={resetApiSettingsTestState}
      onClose={onClose}
    />
  );
}
