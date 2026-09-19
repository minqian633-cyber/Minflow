"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bot,
  Check,
  ChevronDown,
  Clock3,
  Eye,
  EyeOff,
  Link2,
  RefreshCcw,
  Sparkles,
  SquareTerminal,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import AgentComposer, { type AgentComposerImageReference } from "./agent/agent-composer";
import AgentErrorBoundary from "./agent/agent-error-boundary";
import { DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS } from "./agent/agent-image-settings-popover";
import AgentMessageList from "./agent/agent-message-list";
import AgentChatModelSelector from "./agent/agent-chat-model-selector";
import { useAgentChatModelOptions, type AgentChatModelOption } from "./agent/use-agent-chat-model-options";
import type { ResolveAgentImageAttachmentUrl } from "./agent/use-agent-attachment-thumbnail-urls";
import type { AgentImageGenerationSettings, AgentMessageAttachment } from "./agent/agent-types";
import {
  useCodexSidecarAgent,
  type CodexApiImageGenerationRequest,
  type CodexGeneratedImagePlacement,
} from "./agent/use-codex-sidecar-agent";
import type { WorkflowAgentController } from "./agent/use-workflow-agent";
import type {
  CodexSidecarGeneratedImageEvent,
  CodexSidecarGenerationStartedEvent,
  CodexSidecarInfo,
  CodexSidecarStatus,
} from "@/lib/codex-sidecar/codex-events";
import {
  DEFAULT_CODEX_SIDECAR_RUNTIME_MODEL,
  DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT,
  type CodexSidecarConnectionMode,
  type CodexSidecarConnectionTestResult,
  type CodexSidecarModel,
  type CodexSidecarModelInfo,
  type CodexSidecarPublicSettings,
  type CodexSidecarReasoningEffort,
  type CodexSidecarRuntimePublicSettings,
  type CodexSidecarServiceTier,
} from "@/lib/codex-sidecar/codex-settings-types";
import {
  getWorkflowAgentTemplatePreviewSummary,
  getWorkflowAgentTemplates,
  getWorkflowAgentTemplateSelectionHint,
} from "@/lib/workflow-agent/agent-templates";
import { UNIVERSAL_DETAIL_PAGE_SKILL_ID } from "./workflow-detail-page-template";

type AssistantPanelProps = {
  open: boolean;
  onToggle: () => void;
  projectId?: string;
  agent: WorkflowAgentController;
  imageReferences?: AgentComposerImageReference[];
  implicitImageReferences?: AgentComposerImageReference[];
  onEditWithImageReferences?: () => void;
  onClearImageReferences?: () => void;
  onRemoveImageReference?: (nodeId: string) => void;
  onPrepareImageReferenceAttachments?: (attachments: AgentMessageAttachment[]) => Promise<AgentMessageAttachment[]> | AgentMessageAttachment[];
  onCodexSubmitImageReferences?: (nodeIds: string[]) => void;
  onCodexImageGenerationStarted?: (event: CodexSidecarGenerationStartedEvent) =>
    | Promise<{ nodeId?: string } | void>
    | { nodeId?: string }
    | void;
  onCodexImageGenerated?: (event: CodexSidecarGeneratedImageEvent) =>
    | Promise<CodexGeneratedImagePlacement | void>
    | CodexGeneratedImagePlacement
    | void;
  onCodexApiImageRequest?: (request: CodexApiImageGenerationRequest) =>
    | Promise<CodexGeneratedImagePlacement | void>
    | CodexGeneratedImagePlacement
    | void;
  onImageAttachmentClick?: (attachment: AgentMessageAttachment) => void;
  onImageAttachmentReferenceClick?: (attachment: AgentMessageAttachment) => void;
  onResolveImageAttachmentUrl?: ResolveAgentImageAttachmentUrl;
};

const AGENT_PANEL_MIN_WIDTH = 460;
const AGENT_PANEL_STORAGE_KEY = "minflow.agentPanel.width";
const AGENT_ENGINE_STORAGE_KEY = "minflow.agentPanel.engine";

type AgentEngineId = "minflow" | "codex";
type AssistantComposerSubmitOptions = NonNullable<Parameters<WorkflowAgentController["sendMessage"]>[1]> & {
  apiImageModeEnabled?: boolean;
};

type NativeAgentStatusView = {
  label: string;
  dotClass: string;
};

type CodexRuntimeOption<T extends string> = {
  value: T;
  label: string;
  description?: string;
};

type CodexRuntimeOptionKind = "model" | "reasoning" | "speed";

const fallbackPriorityServiceTier = {
  id: "priority",
  name: "快速",
  description: "1.5x speed, increased usage",
};

const fallbackCodexModels: CodexSidecarModelInfo[] = [
  {
    id: "gpt-5.6-sol",
    displayName: "GPT-5.6 Sol",
    defaultReasoningEffort: "low",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
  {
    id: "gpt-5.6-terra",
    displayName: "GPT-5.6 Terra",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
  {
    id: "gpt-5.6-luna",
    displayName: "GPT-5.6 Luna",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh", "max"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
  {
    id: "gpt-5.5",
    displayName: "GPT-5.5",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
  {
    id: "gpt-5.4",
    displayName: "GPT-5.4",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
  {
    id: "gpt-5.4-mini",
    displayName: "GPT-5.4-Mini",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
  {
    id: "gpt-5.3-codex",
    displayName: "GPT-5.3-Codex",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
  {
    id: "gpt-5.2",
    displayName: "GPT-5.2",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high", "xhigh"],
    serviceTiers: [fallbackPriorityServiceTier],
  },
];

const fallbackCodexModelOptions: CodexRuntimeOption<CodexSidecarModel>[] = fallbackCodexModels.map((model) => ({
  value: model.id,
  label: model.displayName,
}));

const codexReasoningOptions: CodexRuntimeOption<CodexSidecarReasoningEffort>[] = [
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
  { value: "xhigh", label: "超高" },
  { value: "max", label: "极高" },
  { value: "ultra", label: "极致" },
];

const codexSpeedOptions: CodexRuntimeOption<CodexSidecarServiceTier>[] = [
  { value: "standard", label: "标准", description: "默认速度" },
  { value: "priority", label: "快速", description: "1.5x speed, increased usage" },
];

function codexModelDisplayName(modelId: string, models: CodexSidecarModelInfo[]) {
  return models.find((model) => model.id === modelId)?.displayName || fallbackCodexModels.find((model) => model.id === modelId)?.displayName || modelId;
}

function getCodexModelInfo(models: CodexSidecarModelInfo[], modelId: string) {
  return models.find((model) => model.id === modelId) ?? fallbackCodexModels.find((model) => model.id === modelId);
}

function getCodexModelOptions(models: CodexSidecarModelInfo[], currentModel: string): CodexRuntimeOption<CodexSidecarModel>[] {
  const dynamicOptions = models.map((model) => ({
    value: model.id,
    label: model.displayName || model.id,
  }));
  const options = [
    ...fallbackCodexModelOptions,
    ...dynamicOptions.filter((option) => !fallbackCodexModelOptions.some((fallback) => fallback.value === option.value)),
  ];
  return options.some((option) => option.value === currentModel)
    ? options
    : [{ value: currentModel, label: codexModelDisplayName(currentModel, models) }, ...options];
}

function getCodexReasoningOptionsForModel(model: CodexSidecarModelInfo | undefined) {
  if (!model || model.supportedReasoningEfforts.length === 0) return codexReasoningOptions;
  const supported = new Set(model.supportedReasoningEfforts);
  const options = codexReasoningOptions.filter((option) => supported.has(option.value));
  return options.length > 0 ? options : codexReasoningOptions;
}

function getCodexSpeedOptionsForModel(model: CodexSidecarModelInfo | undefined) {
  if (!model) return codexSpeedOptions;
  const dynamicTiers = model.serviceTiers.map((tier) => ({
    value: tier.id,
    label: tier.name || tier.id,
    description: tier.description,
  }));
  return [codexSpeedOptions[0], ...dynamicTiers.filter((tier) => tier.value !== "standard")];
}

const agentEngines: Array<{
  id: AgentEngineId;
  label: string;
  subtitle: string;
  status: string;
}> = [
  { id: "minflow", label: "Minflow Native", subtitle: "内置画布 Agent", status: "Native" },
  { id: "codex", label: "Codex Sidecar", subtitle: "连接本机 Codex CLI", status: "CLI" },
];

function clampAgentPanelWidth(width: number) {
  if (typeof window === "undefined") return AGENT_PANEL_MIN_WIDTH;
  const maxWidth = Math.max(AGENT_PANEL_MIN_WIDTH, Math.floor(window.innerWidth * 0.5));
  return Math.min(maxWidth, Math.max(AGENT_PANEL_MIN_WIDTH, Math.floor(width)));
}

function agentEngineStorageKey(projectId?: string) {
  return `${AGENT_ENGINE_STORAGE_KEY}:${projectId?.trim() || "global"}`;
}

function normalizeAgentEngineId(value: unknown): AgentEngineId | null {
  return value === "minflow" || value === "codex" ? value : null;
}

function readStoredAgentEngineId(storageKey: string) {
  try {
    return normalizeAgentEngineId(localStorage.getItem(storageKey));
  } catch {
    return null;
  }
}

function writeStoredAgentEngineId(storageKey: string, engineId: AgentEngineId) {
  try {
    localStorage.setItem(storageKey, engineId);
  } catch {
    // localStorage can be unavailable in restricted browser contexts.
  }
}

const quickActions = [
  "创建一个文本节点",
  "创建一个图片节点",
  "根据选中节点创建图片节点",
  "反推图片 prompt",
  "帮我搭一个个人网站 Hero 创作流程",
  "解释当前工作流",
];

function safeText(value: unknown, fallback = "未命名") {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function safeNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function formatAgentSessionTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function getCodexStatusLabel(status: CodexSidecarStatus, info: CodexSidecarInfo | null) {
  if (status === "checking") return "检测中";
  if (status === "starting") return "启动中";
  if (status === "ready") return "已就绪";
  if (status === "running") return "运行中";
  if (status === "missing") return "未连接";
  if (status === "error") return "异常";
  if (status === "available" || info?.version) return "可用";
  return "待检测";
}

function getCodexDotClass(status: CodexSidecarStatus, info: CodexSidecarInfo | null) {
  if (status === "error" || status === "missing") return "bg-red-400";
  if (status === "ready" || status === "running" || status === "available" || info?.version) return "bg-emerald-400";
  return "bg-amber-400";
}

function getCodexReconnectLabel(status: CodexSidecarStatus, isDetecting: boolean) {
  if (isDetecting || status === "checking" || status === "starting") return "连接中";
  if (status === "idle" || status === "missing") return "检测 Codex";
  return "重新连接";
}

function getNativeAgentStatusView(input: {
  isSending: boolean;
  pendingPatchCount: number;
  error: string | null;
  hasActiveSkillSession: boolean;
}): NativeAgentStatusView {
  if (input.isSending) {
    return { label: "Running", dotClass: "animate-pulse bg-lime-300" };
  }
  if (input.pendingPatchCount > 0) {
    return { label: "Pending", dotClass: "bg-amber-400" };
  }
  if (input.error) {
    return { label: "Error", dotClass: "bg-red-400" };
  }
  if (input.hasActiveSkillSession) {
    return { label: "Skill", dotClass: "bg-violet-400" };
  }
  return { label: "Native", dotClass: "bg-emerald-400" };
}

function getCodexConnectionModeLabel(mode: CodexSidecarConnectionMode) {
  return mode === "independent" ? "独立模式" : "默认模式";
}

function getCodexTestStatusLabel(test: CodexSidecarConnectionTestResult | null, dirty: boolean) {
  if (dirty) return "未测试";
  if (!test) return "未测试";
  if (test.ok) return "测试成功";
  return test.message || "测试失败";
}

function CodexRuntimeOptionButton({
  title,
  value,
  options,
  open,
  align = "left",
  onToggle,
  onSelect,
}: {
  title: string;
  value: string;
  options: ReadonlyArray<CodexRuntimeOption<string>>;
  open: boolean;
  align?: "left" | "right";
  onToggle: () => void;
  onSelect: (value: string) => void;
}) {
  const selected = options.find((option) => option.value === value) ?? options[0];

  return (
    <div className="relative min-w-0">
      <div className="mf-codex-runtime-label mb-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">{title}</div>
      <button
        type="button"
        onClick={onToggle}
        className="mf-codex-runtime-trigger flex h-9 w-full min-w-0 items-center justify-between gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-50 px-3 text-left text-sm font-bold text-zinc-900 shadow-sm transition hover:border-zinc-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-100 dark:hover:border-white/18 dark:hover:bg-white/[0.09]"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div
          className={`mf-codex-runtime-menu absolute top-[calc(100%+6px)] z-50 w-[176px] rounded-xl border border-zinc-200 bg-white p-1.5 text-sm text-zinc-900 shadow-[0_14px_34px_rgba(15,23,42,0.16)] dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100 dark:shadow-[0_14px_34px_rgba(0,0,0,0.48)] ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="mf-codex-runtime-label px-2 py-1 text-xs font-medium text-zinc-400 dark:text-zinc-500">{title}</div>
          {options.map((option) => {
            const selectedOption = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => onSelect(option.value)}
                className={`mf-codex-runtime-option flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition ${
                  selectedOption
                    ? "mf-codex-runtime-option-selected bg-zinc-100 text-zinc-950 dark:bg-white/10 dark:text-white"
                    : "hover:bg-zinc-50 dark:hover:bg-white/[0.06]"
                }`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{option.label}</span>
                  {option.description ? (
                    <span className="mf-codex-runtime-description mt-0.5 block text-xs leading-4 text-zinc-500 dark:text-zinc-400">{option.description}</span>
                  ) : null}
                </span>
                {selectedOption ? <Check className="h-4 w-4 shrink-0" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function AgentEngineSelector({
  selectedEngineId,
  onSelectedEngineChange,
  nativeStatus,
  codexInfo,
  codexStatus,
  codexIsDetecting,
  codexIsTestingConnection,
  codexError,
  codexThreadId,
  codexModels,
  codexConnectionSettings,
  onRefreshCodex,
  onSaveCodexConnectionSettings,
  onTestCodexConnection,
}: {
  selectedEngineId: AgentEngineId;
  onSelectedEngineChange: (engineId: AgentEngineId) => void;
  nativeStatus: NativeAgentStatusView;
  codexInfo: CodexSidecarInfo | null;
  codexStatus: CodexSidecarStatus;
  codexIsDetecting: boolean;
  codexIsTestingConnection: boolean;
  codexError: string | null;
  codexThreadId: string | null;
  codexModels: CodexSidecarModelInfo[];
  codexConnectionSettings: CodexSidecarPublicSettings | null;
  onRefreshCodex: (mode?: CodexSidecarConnectionMode) => Promise<unknown> | unknown;
  onSaveCodexConnectionSettings: (input: {
    mode?: CodexSidecarConnectionMode;
    runtime?: Partial<CodexSidecarRuntimePublicSettings>;
    independent?: { baseUrl?: string; apiKey?: string; model?: string; clearApiKey?: boolean };
  }) => Promise<CodexSidecarPublicSettings>;
  onTestCodexConnection: (input: { baseUrl: string; apiKey?: string; model: string }) => Promise<CodexSidecarConnectionTestResult>;
}) {
  const [open, setOpen] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [connectionModeDraft, setConnectionModeDraft] = useState<CodexSidecarConnectionMode>("default");
  const [runtimeModel, setRuntimeModel] = useState<CodexSidecarModel>(DEFAULT_CODEX_SIDECAR_RUNTIME_MODEL);
  const [runtimeReasoningEffort, setRuntimeReasoningEffort] = useState<CodexSidecarReasoningEffort>(DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT);
  const [runtimeServiceTier, setRuntimeServiceTier] = useState<CodexSidecarServiceTier>("standard");
  const [openRuntimeMenu, setOpenRuntimeMenu] = useState<CodexRuntimeOptionKind | null>(null);
  const [independentBaseUrl, setIndependentBaseUrl] = useState("");
  const [independentApiKey, setIndependentApiKey] = useState("");
  const [independentModel, setIndependentModel] = useState("gpt-5.5");
  const [independentKeyVisible, setIndependentKeyVisible] = useState(false);
  const [independentTestResult, setIndependentTestResult] = useState<CodexSidecarConnectionTestResult | null>(null);
  const [independentDirty, setIndependentDirty] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const selectedEngine = agentEngines.find((engine) => engine.id === selectedEngineId) ?? agentEngines[0];
  const isCodex = selectedEngine.id === "codex";
  const SelectedIcon = isCodex ? SquareTerminal : Workflow;
  const codexStatusLabel = getCodexStatusLabel(codexStatus, codexInfo);
  const codexDotClass = getCodexDotClass(codexStatus, codexInfo);
  const codexReconnectLabel = getCodexReconnectLabel(codexStatus, codexIsDetecting);
  const activeConnectionMode = codexConnectionSettings?.mode ?? "default";
  const independentSettings = codexConnectionSettings?.independent;
  const independentHasUsableKey = Boolean(independentApiKey.trim() || independentSettings?.hasApiKey);
  const independentCanReconnect =
    Boolean(independentBaseUrl.trim() && independentModel.trim() && independentHasUsableKey && independentTestResult?.ok && !independentDirty) &&
    !codexIsDetecting &&
    !codexIsTestingConnection &&
    !isReconnecting;
  const defaultCanReconnect = !codexIsDetecting && !isReconnecting;
  const testStatusLabel = getCodexTestStatusLabel(independentTestResult, independentDirty);
  const independentStatusTone = independentTestResult?.ok && !independentDirty ? "success" : independentTestResult && !independentDirty ? "error" : "idle";
  const currentRuntimeModelInfo = getCodexModelInfo(codexModels, runtimeModel);
  const runtimeModelOptions = getCodexModelOptions(codexModels, runtimeModel);
  const runtimeReasoningOptions = getCodexReasoningOptionsForModel(currentRuntimeModelInfo);
  const runtimeSpeedOptions = getCodexSpeedOptionsForModel(currentRuntimeModelInfo);

  const resetConnectionDraftFromSettings = () => {
    setConnectionModeDraft(activeConnectionMode);
    setRuntimeModel(codexConnectionSettings?.runtime.model ?? DEFAULT_CODEX_SIDECAR_RUNTIME_MODEL);
    setRuntimeReasoningEffort(codexConnectionSettings?.runtime.reasoningEffort ?? DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT);
    setRuntimeServiceTier(codexConnectionSettings?.runtime.serviceTier ?? "standard");
    setOpenRuntimeMenu(null);
    setIndependentBaseUrl(independentSettings?.baseUrl ?? "");
    setIndependentApiKey("");
    setIndependentModel(independentSettings?.model || "gpt-5.5");
    setIndependentTestResult(independentSettings?.test ?? null);
    setIndependentDirty(false);
    setIndependentKeyVisible(false);
  };

  const markIndependentDirty = () => {
    setIndependentDirty(true);
    setIndependentTestResult(null);
  };

  const saveRuntimeSettings = (nextRuntime: CodexSidecarRuntimePublicSettings) => {
    void onSaveCodexConnectionSettings({ runtime: nextRuntime });
  };

  const handleRuntimeModelChange = (model: string) => {
    const nextModel = model.trim() || DEFAULT_CODEX_SIDECAR_RUNTIME_MODEL;
    const nextModelInfo = getCodexModelInfo(codexModels, nextModel);
    const nextReasoningOptions = getCodexReasoningOptionsForModel(nextModelInfo);
    const defaultReasoning = nextModelInfo?.defaultReasoningEffort;
    const nextReasoningEffort = nextReasoningOptions.some((option) => option.value === runtimeReasoningEffort)
      ? runtimeReasoningEffort
      : defaultReasoning && nextReasoningOptions.some((option) => option.value === defaultReasoning)
        ? defaultReasoning
        : nextReasoningOptions[0]?.value ?? DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT;
    const nextSpeedOptions = getCodexSpeedOptionsForModel(nextModelInfo);
    const nextServiceTier = nextSpeedOptions.some((option) => option.value === runtimeServiceTier) ? runtimeServiceTier : "standard";
    setRuntimeModel(nextModel);
    setRuntimeReasoningEffort(nextReasoningEffort);
    setRuntimeServiceTier(nextServiceTier);
    setOpenRuntimeMenu(null);
    saveRuntimeSettings({
      model: nextModel,
      reasoningEffort: nextReasoningEffort,
      serviceTier: nextServiceTier,
    });
  };

  const handleRuntimeReasoningChange = (reasoningEffort: string) => {
    const nextReasoningEffort =
      runtimeReasoningOptions.find((option) => option.value === reasoningEffort)?.value ?? DEFAULT_CODEX_SIDECAR_RUNTIME_REASONING_EFFORT;
    setRuntimeReasoningEffort(nextReasoningEffort);
    setOpenRuntimeMenu(null);
    saveRuntimeSettings({
      model: runtimeModel,
      reasoningEffort: nextReasoningEffort,
      serviceTier: runtimeServiceTier,
    });
  };

  const handleRuntimeServiceTierChange = (serviceTier: string) => {
    const nextServiceTier = runtimeSpeedOptions.find((option) => option.value === serviceTier)?.value ?? "standard";
    setRuntimeServiceTier(nextServiceTier);
    setOpenRuntimeMenu(null);
    saveRuntimeSettings({
      model: runtimeModel,
      reasoningEffort: runtimeReasoningEffort,
      serviceTier: nextServiceTier,
    });
  };

  const handleTestIndependentConnection = async () => {
    try {
      const result = await onTestCodexConnection({
        baseUrl: independentBaseUrl,
        ...(independentApiKey.trim() ? { apiKey: independentApiKey.trim() } : {}),
        model: independentModel,
      });
      setIndependentTestResult(result);
      setIndependentDirty(false);
      if (result.ok) setIndependentApiKey("");
    } catch (testError) {
      setIndependentTestResult({
        ok: false,
        status: "unknown_error",
        message: testError instanceof Error ? testError.message : "测试连接失败。",
      });
      setIndependentDirty(false);
    }
  };

  const handleReconnectCodex = async () => {
    const targetMode = connectionModeDraft;
    setIsReconnecting(true);
    try {
      if (targetMode === "independent") {
        await onSaveCodexConnectionSettings({
          independent: {
            baseUrl: independentBaseUrl,
            ...(independentApiKey.trim() ? { apiKey: independentApiKey.trim() } : {}),
            model: independentModel,
          },
        });
      }
      await onRefreshCodex(targetMode);
      setIndependentApiKey("");
      setIndependentDirty(false);
    } finally {
      setIsReconnecting(false);
    }
  };

  return (
    <div className="flex min-w-0 items-end gap-2">
      <div className="relative z-30">
        <button
          type="button"
          onClick={() => {
            setOpen((current) => !current);
            setConnectionOpen(false);
            setOpenRuntimeMenu(null);
          }}
          className="mf-agent-engine-button flex h-11 min-w-[128px] items-center gap-2 rounded-[18px] border border-zinc-200 bg-white px-2.5 text-left text-zinc-900 shadow-[0_6px_22px_rgba(15,23,42,0.08)] transition hover:border-zinc-300 hover:shadow-[0_8px_26px_rgba(15,23,42,0.12)] dark:border-white/10 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-white/18 dark:hover:bg-zinc-800"
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <span
            className={`mf-agent-engine-icon flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
              isCodex
                ? "bg-blue-50 text-blue-600 dark:bg-blue-500/12 dark:text-blue-300"
                : "bg-lime-50 text-lime-500 dark:bg-lime-400/12 dark:text-lime-300"
            }`}
          >
            <SelectedIcon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-4">{isCodex ? "Codex" : "Minflow"}</span>
            <span className="mf-agent-engine-status mt-0.5 flex items-center gap-1 text-xs font-medium leading-4 text-zinc-500 dark:text-zinc-400">
              <span className={`h-2 w-2 rounded-full ${isCodex ? codexDotClass : nativeStatus.dotClass}`} />
              {isCodex ? codexStatusLabel : nativeStatus.label}
            </span>
          </span>
          <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-zinc-500 transition dark:text-zinc-400 ${open ? "rotate-180" : ""}`} />
        </button>

        {open ? (
          <div className="mf-agent-engine-menu absolute left-1/2 top-[calc(100%+14px)] w-[360px] -translate-x-1/2 rounded-2xl border border-zinc-200 bg-white p-4 text-zinc-900 shadow-[0_18px_46px_rgba(15,23,42,0.16)] dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100 dark:shadow-[0_18px_46px_rgba(0,0,0,0.55)]">
            <span className="mf-agent-popover-arrow absolute left-1/2 top-0 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 border-l border-t border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-950" />
            <div className="mb-3 text-sm font-semibold text-zinc-500 dark:text-zinc-400">Agent Engine</div>
            <div className="space-y-2.5">
              {agentEngines.map((engine) => {
                const isSelected = engine.id === selectedEngineId;
                const EngineIcon = engine.id === "codex" ? SquareTerminal : Workflow;
                return (
                  <button
                    key={engine.id}
                    type="button"
                    onClick={() => {
                      onSelectedEngineChange(engine.id);
                      setOpen(false);
                      setConnectionOpen(false);
                      setOpenRuntimeMenu(null);
                    }}
                    className={`mf-agent-engine-option flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition ${
                      isSelected
                        ? "border-blue-500 bg-blue-50/55 shadow-[0_0_0_1px_rgba(59,130,246,0.16)] dark:border-blue-400/80 dark:bg-blue-500/12"
                        : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50 dark:border-white/10 dark:bg-zinc-950 dark:hover:border-white/20 dark:hover:bg-white/[0.04]"
                    }`}
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        engine.id === "codex" ? "text-blue-600 dark:text-blue-300" : "text-lime-500 dark:text-lime-300"
                      }`}
                    >
                      <EngineIcon className="h-6 w-6" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{engine.label}</span>
                      <span className="mt-0.5 block truncate text-sm text-zinc-500 dark:text-zinc-400">{engine.subtitle}</span>
                    </span>
                    {isSelected ? <Check className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-300" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {isCodex ? (
        <div className="relative z-20">
          <button
            type="button"
            onClick={() => {
              setConnectionOpen((current) => {
                const next = !current;
                if (next) resetConnectionDraftFromSettings();
                return next;
              });
              setOpen(false);
              setOpenRuntimeMenu(null);
            }}
            className="mf-codex-connection-button flex h-7 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2 text-xs font-semibold text-zinc-900 shadow-[0_4px_14px_rgba(15,23,42,0.08)] transition hover:border-zinc-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-100 dark:hover:border-white/18 dark:hover:bg-white/[0.09]"
            aria-haspopup="dialog"
            aria-expanded={connectionOpen}
            title={codexError ?? codexInfo?.version ?? codexStatusLabel}
          >
            <span className="mf-codex-connection-icon flex h-4 w-4 items-center justify-center rounded-full bg-blue-500/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
              <SquareTerminal className="h-3 w-3" />
            </span>
            <span>Codex</span>
            <span className={`h-1.5 w-1.5 rounded-full ${codexDotClass}`} />
            <ChevronDown className={`h-3 w-3 text-zinc-500 transition dark:text-zinc-400 ${connectionOpen ? "rotate-180" : ""}`} />
          </button>

          {connectionOpen ? (
            <div className="mf-codex-connection-menu absolute left-1/2 top-[calc(100%+14px)] w-[360px] -translate-x-1/2 rounded-2xl border border-zinc-200 bg-white p-4 text-sm text-zinc-900 shadow-[0_18px_46px_rgba(15,23,42,0.16)] dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100 dark:shadow-[0_18px_46px_rgba(0,0,0,0.55)]">
              <span className="mf-agent-popover-arrow absolute left-1/2 top-0 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 border-l border-t border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-950" />
              <div className="mb-3 grid grid-cols-2 rounded-full border border-zinc-200 bg-zinc-100 p-0.5 text-xs font-semibold dark:border-white/10 dark:bg-white/[0.05]">
                {(["default", "independent"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setConnectionModeDraft(mode);
                      setOpenRuntimeMenu(null);
                    }}
                    className={`h-7 rounded-full transition ${
                      connectionModeDraft === mode
                        ? "bg-white text-zinc-950 shadow-sm dark:bg-white/14 dark:text-white"
                        : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                    }`}
                  >
                    {getCodexConnectionModeLabel(mode)}
                  </button>
                ))}
              </div>

              {connectionModeDraft === "default" ? (
                <>
                  <div className="grid grid-cols-[64px_1fr] gap-x-4 gap-y-3">
                    <div className="font-semibold text-zinc-500 dark:text-zinc-400">连接</div>
                    <div className="flex items-center justify-end gap-2 font-semibold text-zinc-800 dark:text-zinc-100">
                      <span className={`h-2 w-2 rounded-full ${codexDotClass}`} />
                      {activeConnectionMode === "default" ? codexStatusLabel : "待切换"}
                    </div>
                    <div className="font-semibold text-zinc-500 dark:text-zinc-400">版本</div>
                    <div className="truncate text-right font-mono text-xs text-zinc-700 dark:text-zinc-300">{codexInfo?.version ?? "尚未检测"}</div>
                    <div className="font-semibold text-zinc-500 dark:text-zinc-400">Thread</div>
                    <div className="truncate text-right font-mono text-xs text-zinc-700 dark:text-zinc-300">{codexThreadId ?? "尚未启动"}</div>
                    <div className="font-semibold text-zinc-500 dark:text-zinc-400">路径</div>
                    <div className="truncate text-right font-mono text-xs text-zinc-700 dark:text-zinc-300">{codexInfo?.path ?? codexError ?? "尚未检测"}</div>
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <CodexRuntimeOptionButton
                      title="模型"
                      value={runtimeModel}
                      options={runtimeModelOptions}
                      open={openRuntimeMenu === "model"}
                      onToggle={() => setOpenRuntimeMenu((current) => (current === "model" ? null : "model"))}
                      onSelect={handleRuntimeModelChange}
                    />
                    <CodexRuntimeOptionButton
                      title="推理"
                      value={runtimeReasoningEffort}
                      options={runtimeReasoningOptions}
                      open={openRuntimeMenu === "reasoning"}
                      onToggle={() => setOpenRuntimeMenu((current) => (current === "reasoning" ? null : "reasoning"))}
                      onSelect={handleRuntimeReasoningChange}
                    />
                    <CodexRuntimeOptionButton
                      title="速度"
                      value={runtimeServiceTier}
                      options={runtimeSpeedOptions}
                      open={openRuntimeMenu === "speed"}
                      align="right"
                      onToggle={() => setOpenRuntimeMenu((current) => (current === "speed" ? null : "speed"))}
                      onSelect={handleRuntimeServiceTierChange}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleReconnectCodex()}
                    disabled={!defaultCanReconnect}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-semibold text-rose-500 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60 dark:text-rose-300 dark:hover:bg-rose-400/10"
                  >
                    <RefreshCcw className={`h-4 w-4 ${codexIsDetecting || isReconnecting ? "animate-spin" : ""}`} />
                    {codexReconnectLabel}
                  </button>
                </>
              ) : (
                <div className="space-y-3">
                  <div
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      independentStatusTone === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-200"
                        : independentStatusTone === "error"
                          ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-400/20 dark:bg-rose-400/10 dark:text-rose-200"
                          : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          independentStatusTone === "success" ? "bg-emerald-400" : independentStatusTone === "error" ? "bg-rose-400" : "bg-amber-400"
                        }`}
                      />
                      {testStatusLabel}
                    </span>
                    <span className="text-[11px] opacity-70">
                      {activeConnectionMode === "independent" ? "当前生效" : "尚未生效"}
                    </span>
                  </div>

                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-zinc-500 dark:text-zinc-400">API 地址</span>
                    <input
                      value={independentBaseUrl}
                      onChange={(event) => {
                        setIndependentBaseUrl(event.target.value);
                        markIndependentDirty();
                      }}
                      placeholder="https://api.example.com/v1"
                      className="h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-blue-400 focus:bg-white dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-100 dark:placeholder:text-zinc-600 dark:focus:border-blue-300/70"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-zinc-500 dark:text-zinc-400">API Key</span>
                    <span className="flex h-9 items-center rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-900 transition focus-within:border-blue-400 focus-within:bg-white dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-100 dark:focus-within:border-blue-300/70">
                      <input
                        value={independentApiKey}
                        onChange={(event) => {
                          setIndependentApiKey(event.target.value);
                          markIndependentDirty();
                        }}
                        type={independentKeyVisible ? "text" : "password"}
                        placeholder={independentSettings?.hasApiKey ? `已保存 ${independentSettings.maskedApiKey}` : "输入 API Key"}
                        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-600"
                      />
                      <button
                        type="button"
                        onClick={() => setIndependentKeyVisible((current) => !current)}
                        className="ml-2 text-zinc-400 transition hover:text-zinc-700 dark:hover:text-zinc-100"
                        aria-label={independentKeyVisible ? "隐藏 API Key" : "显示 API Key"}
                      >
                        {independentKeyVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </span>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-zinc-500 dark:text-zinc-400">模型</span>
                    <input
                      value={independentModel}
                      onChange={(event) => {
                        setIndependentModel(event.target.value);
                        markIndependentDirty();
                      }}
                      placeholder="gpt-5.5"
                      className="h-9 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-medium text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-blue-400 focus:bg-white dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-100 dark:placeholder:text-zinc-600 dark:focus:border-blue-300/70"
                    />
                  </label>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleTestIndependentConnection()}
                      disabled={codexIsTestingConnection || isReconnecting}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-700 transition hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-55 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-200 dark:hover:border-white/20 dark:hover:bg-white/[0.08]"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {codexIsTestingConnection ? "测试中" : "测试连接"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReconnectCodex()}
                      disabled={!independentCanReconnect}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-400 px-3 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500 dark:disabled:bg-white/10 dark:disabled:text-zinc-500"
                    >
                      <RefreshCcw className={`h-3.5 w-3.5 ${isReconnecting ? "animate-spin" : ""}`} />
                      重新连接
                    </button>
                  </div>

                  <div className="text-[11px] leading-4 text-zinc-500 dark:text-zinc-500">
                    仅用于 Codex Agent，不影响本机 Codex 与普通 Agent。
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function AgentSessionHistoryDrawer({
  open,
  sessions,
  activeSessionId,
  isSending,
  onRefresh,
  onSelect,
  onDelete,
  onClose,
}: {
  open: boolean;
  sessions: WorkflowAgentController["chatSessions"];
  activeSessionId: string | null;
  isSending: boolean;
  onRefresh: () => Promise<void>;
  onSelect: (sessionId: string) => void;
  onDelete: (sessionId: string) => void;
  onClose: () => void;
}) {
  const sortedSessions = useMemo(
    () =>
      [...sessions].sort((left, right) => {
        const rightTime = new Date(right.updatedAt).getTime();
        const leftTime = new Date(left.updatedAt).getTime();
        return (Number.isFinite(rightTime) ? rightTime : 0) - (Number.isFinite(leftTime) ? leftTime : 0);
      }),
    [sessions]
  );

  if (!open) return null;

  return (
    <div className="mf-agent-history-drawer absolute bottom-3 right-3 top-[58px] z-30 flex w-[min(360px,calc(100%-24px))] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#1f2023]/98 text-zinc-100 shadow-[-18px_0_42px_rgba(0,0,0,0.42)] backdrop-blur-xl">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/8 px-4">
        <span className="text-sm font-semibold text-white">历史会话</span>
        <div className="flex items-center gap-2 text-zinc-400">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={isSending}
            className="rounded-md p-1 hover:bg-white/8 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="刷新历史会话"
            title="刷新历史会话"
          >
            <RefreshCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 hover:bg-white/8 hover:text-white"
            aria-label="关闭历史会话"
            title="关闭历史会话"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {sortedSessions.length > 0 ? (
          <div className="space-y-1.5">
            {sortedSessions.map((session) => {
              const isActive = session.id === activeSessionId;
              return (
                <div
                  key={session.id}
                  className={`mf-agent-history-session group/session flex items-center gap-2 rounded-lg transition ${
                    isActive
                      ? "bg-white/10 text-white"
                      : "text-zinc-300 hover:bg-white/[0.06] hover:text-white"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(session.id)}
                    className="min-w-0 flex-1 px-3 py-2 text-left"
                  >
                    <div className="truncate text-sm font-semibold">{session.title || "新会话"}</div>
                    <div className="mt-0.5 text-xs text-zinc-500">{formatAgentSessionTime(session.updatedAt)}</div>
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      if (!window.confirm("确定删除这条历史会话吗？")) return;
                      onDelete(session.id);
                    }}
                    disabled={isSending}
                    className="mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-zinc-500 opacity-70 transition hover:bg-red-500/12 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30 group-hover/session:opacity-100"
                    aria-label="删除历史会话"
                    title="删除历史会话"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center text-xs text-zinc-500">
            暂无历史会话
          </div>
        )}
      </div>
    </div>
  );
}

function AssistantPanel({
  open,
  onToggle,
  projectId,
  agent,
  imageReferences = [],
  implicitImageReferences = [],
  onEditWithImageReferences,
  onClearImageReferences,
  onRemoveImageReference,
  onPrepareImageReferenceAttachments,
  onCodexSubmitImageReferences,
  onCodexImageGenerationStarted,
  onCodexImageGenerated,
  onCodexApiImageRequest,
  onImageAttachmentClick,
  onImageAttachmentReferenceClick,
  onResolveImageAttachmentUrl,
}: AssistantPanelProps) {
  const [panelWidth, setPanelWidth] = useState(AGENT_PANEL_MIN_WIDTH);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedEngineId, setSelectedEngineId] = useState<AgentEngineId>("minflow");
  const [composerImageGenerationSettings, setComposerImageGenerationSettings] = useState<AgentImageGenerationSettings>(
    DEFAULT_AGENT_IMAGE_GENERATION_SETTINGS
  );
  const agentChatModels = useAgentChatModelOptions(open);
  const engineStorageKey = useMemo(() => agentEngineStorageKey(projectId), [projectId]);
  const isCodexEngine = selectedEngineId === "codex";
  const codexAgent = useCodexSidecarAgent({
    projectId,
    enabled: open && isCodexEngine,
    onImageGenerationStarted: onCodexImageGenerationStarted,
    onImageGenerated: onCodexImageGenerated,
    onApiImageRequest: onCodexApiImageRequest,
  });
  const isResizingRef = useRef(false);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      setSelectedEngineId(readStoredAgentEngineId(engineStorageKey) ?? "minflow");
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [engineStorageKey]);

  const handleSelectedEngineChange = useCallback(
    (engineId: AgentEngineId) => {
      setSelectedEngineId(engineId);
      writeStoredAgentEngineId(engineStorageKey, engineId);
    },
    [engineStorageKey]
  );

  const handleAgentChatModelChange = useCallback((option: AgentChatModelOption) => {
    agentChatModels.select(option);
  }, [agentChatModels]);

  useEffect(() => {
    agent.setPlannerModelSelection(
      agentChatModels.selected
        ? {
            model: agentChatModels.selected.model,
            modelConfigId: agentChatModels.selected.modelConfigId,
            providerId: agentChatModels.selected.providerId,
          }
        : null
    );
  }, [agent, agentChatModels.selected]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      const storedWidth = Number(localStorage.getItem(AGENT_PANEL_STORAGE_KEY));
      setPanelWidth(clampAgentPanelWidth(Number.isFinite(storedWidth) ? storedWidth : AGENT_PANEL_MIN_WIDTH));
    });
    return () => window.cancelAnimationFrame(frameId);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setPanelWidth((currentWidth) => {
        const nextWidth = clampAgentPanelWidth(currentWidth);
        localStorage.setItem(AGENT_PANEL_STORAGE_KEY, String(nextWidth));
        return nextWidth;
      });
    };

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const updatePanelWidthFromPointer = useCallback((clientX: number) => {
    const nextWidth = clampAgentPanelWidth(window.innerWidth - clientX);
    setPanelWidth(nextWidth);
    localStorage.setItem(AGENT_PANEL_STORAGE_KEY, String(nextWidth));
  }, []);

  const handleResizePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      isResizingRef.current = true;
      const previousUserSelect = document.body.style.userSelect;
      const previousCursor = document.body.style.cursor;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "ew-resize";
      updatePanelWidthFromPointer(event.clientX);

      const handlePointerMove = (moveEvent: PointerEvent) => {
        if (!isResizingRef.current) return;
        moveEvent.preventDefault();
        updatePanelWidthFromPointer(moveEvent.clientX);
      };

      const stopResize = () => {
        isResizingRef.current = false;
        document.body.style.userSelect = previousUserSelect;
        document.body.style.cursor = previousCursor;
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", stopResize);
        window.removeEventListener("pointercancel", stopResize);
      };

      window.addEventListener("pointermove", handlePointerMove, { passive: false });
      window.addEventListener("pointerup", stopResize);
      window.addEventListener("pointercancel", stopResize);
    },
    [updatePanelWidthFromPointer]
  );

  const templateActions = useMemo(
    () => [
      {
        templateId: UNIVERSAL_DETAIL_PAGE_SKILL_ID,
        label: "通用一键详情页",
        shortDescription: "引用产品白底图后，逐步确认需求并自动生成详情页工作流。",
        longDescription: "用于在无限画布内复现一键详情页生成流程：分析产品图、确认卖点/风格/比例/数量/分辨率，自动生成详情页单屏并拼接成长图。",
        category: "commerce",
        requiredSelectionLabel: "需要先引用产品白底图",
        estimatedNodeCount: 12,
        estimatedToolCallCount: 5,
        riskLevel: "medium",
        prompt: "通用一键详情页",
        previewSummary: "分析引用产品图，确认需求后自动生成详情页节点并开始出图。",
        recommendedNextActions: ["补充商品卖点", "选择图片比例", "生成详情页长图"],
      },
      ...getWorkflowAgentTemplates().map((template) => ({
        templateId: template.templateId,
        label: safeText(template.name, "未命名模板"),
        shortDescription: safeText(template.shortDescription, "暂无说明。"),
        longDescription: safeText(template.longDescription, "暂无详细说明。"),
        category: safeText(template.category, "workflow"),
        requiredSelectionLabel: safeText(getWorkflowAgentTemplateSelectionHint(template), "无特殊选区要求"),
        estimatedNodeCount: safeNumber(template.estimatedNodeCount),
        estimatedToolCallCount: safeNumber(template.estimatedToolCallCount),
        riskLevel: safeText(template.riskLevel, "low"),
        prompt: template.suggestedPrompt,
        previewSummary: safeText(getWorkflowAgentTemplatePreviewSummary(template.templateId, template.defaultParams), "准备运行这个模板。"),
        recommendedNextActions: Array.isArray(template.recommendedNextActions) ? template.recommendedNextActions : [],
      })),
    ],
    []
  );
  const messages = Array.isArray(agent.messages) ? agent.messages : [];
  const pendingPatches = Array.isArray(agent.pendingPatches) ? agent.pendingPatches : [];
  const activeMessages = isCodexEngine ? codexAgent.messages : messages;
  const activeChatSessions = isCodexEngine ? codexAgent.chatSessions : agent.chatSessions;
  const activeChatSessionId = isCodexEngine ? codexAgent.activeChatSessionId : agent.activeChatSessionId;
  const activeIsSending = isCodexEngine ? codexAgent.isSending : agent.isSending;
  const codexHasHealthyStatus =
    codexAgent.status === "available" || codexAgent.status === "ready" || codexAgent.status === "running" || codexAgent.status === "starting";
  const activeError = isCodexEngine ? (codexHasHealthyStatus ? null : codexAgent.error) : agent.error;
  const activePendingPatches = isCodexEngine ? [] : pendingPatches;
  const activeTemplateActions = isCodexEngine ? [] : templateActions;
  const activeSkillSession = isCodexEngine ? null : agent.activeSkillSession;
  const nativeStatus = getNativeAgentStatusView({
    isSending: agent.isSending,
    pendingPatchCount: pendingPatches.length,
    error: agent.error,
    hasActiveSkillSession: Boolean(agent.activeSkillSession),
  });
  const handleClosePanel = useCallback(() => {
    setHistoryOpen(false);
    onToggle();
  }, [onToggle]);
  const handleCreateChatSession = useCallback(() => {
    if (isCodexEngine) {
      setHistoryOpen(false);
      codexAgent.createChatSession();
      return;
    }
    setHistoryOpen(false);
    agent.createChatSession();
  }, [agent, codexAgent, isCodexEngine]);
  const handleSelectHistorySession = useCallback(
    (sessionId: string) => {
      if (isCodexEngine) {
        codexAgent.switchChatSession(sessionId);
        return;
      }
      agent.switchChatSession(sessionId);
    },
    [agent, codexAgent, isCodexEngine]
  );
  const handleDeleteHistorySession = useCallback(
    (sessionId: string) => {
      if (isCodexEngine) {
        codexAgent.deleteChatSession(sessionId);
        return;
      }
      agent.deleteChatSession(sessionId);
    },
    [agent, codexAgent, isCodexEngine]
  );
  const handleRefreshChatSessions = useCallback(async () => {
    if (isCodexEngine) {
      await codexAgent.refreshChatSessions();
      return;
    }
    await agent.refreshChatSessions();
  }, [agent, codexAgent, isCodexEngine]);
  const handleSubmitMessage = useCallback(
    async (message: string, options?: AssistantComposerSubmitOptions) => {
      const preparedAttachments = onPrepareImageReferenceAttachments
        ? await onPrepareImageReferenceAttachments(options?.attachments ?? [])
        : options?.attachments;
      const preparedOptions = {
        ...options,
        ...(preparedAttachments ? { attachments: preparedAttachments } : {}),
      };
      if (isCodexEngine) {
        onCodexSubmitImageReferences?.(
          (preparedOptions.attachments ?? [])
            .filter((attachment) => attachment.type === "image")
            .map((attachment) => attachment.id)
        );
        await codexAgent.sendMessage(message, preparedOptions);
        return;
      }
      await agent.sendMessage(message, {
        ...preparedOptions,
        ...(agentChatModels.selected
          ? {
              plannerModel: agentChatModels.selected.model,
              plannerModelConfigId: agentChatModels.selected.modelConfigId,
              plannerProviderId: agentChatModels.selected.providerId,
            }
          : {}),
      });
    },
    [agent, agentChatModels.selected, codexAgent, isCodexEngine, onCodexSubmitImageReferences, onPrepareImageReferenceAttachments]
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className="absolute bottom-6 right-6 z-30 flex h-11 w-11 items-center justify-center rounded-full bg-[#9aff75] text-zinc-950 shadow-[0_0_18px_rgba(55,255,200,0.68)]"
        aria-label="打开 Workflow Agent"
      >
        <Bot className="h-5 w-5" />
      </button>
    );
  }

  return (
    <aside
      className="mf-agent-panel absolute bottom-0 right-0 top-0 z-[35] flex flex-col overflow-visible border-l border-white/10 bg-[#1d1d20]/98 text-zinc-200 shadow-[-24px_0_80px_rgba(0,0,0,0.45)] backdrop-blur-xl"
      style={{ width: panelWidth }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整 Workflow Agent 宽度"
        aria-valuemin={AGENT_PANEL_MIN_WIDTH}
        aria-valuemax={Math.max(AGENT_PANEL_MIN_WIDTH, Math.floor((typeof window === "undefined" ? AGENT_PANEL_MIN_WIDTH * 2 : window.innerWidth) * 0.5))}
        aria-valuenow={panelWidth}
        className="group absolute bottom-0 left-[-5px] top-0 z-20 w-2 cursor-ew-resize touch-none"
        onPointerDown={handleResizePointerDown}
        onClick={(event) => event.stopPropagation()}
      >
        <span className="absolute bottom-0 left-1/2 top-0 w-px -translate-x-1/2 bg-white/0 transition group-hover:bg-[#9aff75]/70" />
      </div>
      <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-white/8 bg-[#1d1d20]/98 px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#9aff75] text-zinc-950 shadow-[0_0_16px_rgba(154,255,117,0.68)]">
            <Bot className="h-4 w-4" />
          </span>
          <AgentEngineSelector
            selectedEngineId={selectedEngineId}
            onSelectedEngineChange={handleSelectedEngineChange}
            nativeStatus={nativeStatus}
            codexInfo={codexAgent.info}
            codexStatus={codexAgent.status}
            codexIsDetecting={codexAgent.isDetecting}
            codexIsTestingConnection={codexAgent.isTestingConnection}
            codexError={codexAgent.error}
            codexThreadId={codexAgent.activeThreadId}
            codexModels={codexAgent.codexModels}
            codexConnectionSettings={codexAgent.connectionSettings}
            onRefreshCodex={codexAgent.reconnect}
            onSaveCodexConnectionSettings={codexAgent.saveConnectionSettings}
            onTestCodexConnection={codexAgent.testIndependentConnection}
          />
          {!isCodexEngine ? (
            <AgentChatModelSelector
              options={agentChatModels.options}
              selected={agentChatModels.selected}
              loaded={agentChatModels.loaded}
              error={agentChatModels.error}
              onSelect={handleAgentChatModelChange}
            />
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-zinc-500">
          <button
            type="button"
            onClick={() => setHistoryOpen((current) => !current)}
            className={`rounded-md p-1 transition hover:bg-white/8 hover:text-white ${
              historyOpen ? "bg-white/8 text-white" : "text-zinc-400"
            }`}
            aria-label="历史会话"
            title="历史会话"
          >
            <Clock3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCreateChatSession}
            className="rounded-md p-1 text-zinc-400 transition hover:bg-white/8 hover:text-white"
            aria-label="新建会话"
            title="新建会话"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleClosePanel}
            className="rounded-md p-1 text-zinc-400 hover:bg-white/8 hover:text-white"
            aria-label="关闭 Workflow Agent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <AgentSessionHistoryDrawer
        open={historyOpen}
        sessions={activeChatSessions}
        activeSessionId={activeChatSessionId}
        isSending={activeIsSending}
        onRefresh={handleRefreshChatSessions}
        onSelect={handleSelectHistorySession}
        onDelete={handleDeleteHistorySession}
        onClose={() => setHistoryOpen(false)}
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-4">
        {activeError ? (
          <div className="mb-3 flex shrink-0 items-start gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{activeError}</span>
          </div>
        ) : null}

        {activePendingPatches.length > 0 ? (
          <div className="mb-3 shrink-0 rounded-xl border border-amber-300/18 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium">Agent 生成了 {activePendingPatches.length} 条待确认修改</span>
              <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => void agent.confirmPendingPatches()}
                className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200"
              >
                确认应用
              </button>
              <button
                type="button"
                onClick={agent.rejectPendingPatches}
                className="rounded-full border border-white/16 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/8"
              >
                放弃
              </button>
              </div>
            </div>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-hidden">
            <AgentErrorBoundary label="消息流">
              <AgentMessageList
                messages={activeMessages}
                isSending={activeIsSending}
                onImageAttachmentClick={onImageAttachmentClick}
                onImageAttachmentReferenceClick={onImageAttachmentReferenceClick}
                onResolveImageAttachmentUrl={onResolveImageAttachmentUrl}
              />
            </AgentErrorBoundary>
        </div>
        </div>
      </div>

      {activeSkillSession ? (
        <div className="shrink-0 border-t border-white/8 bg-[#1d1d20]/97 px-4 py-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
            <div className="text-xs font-semibold text-zinc-200">{activeSkillSession.title}</div>
            <div className="mt-1 text-xs leading-5 text-zinc-500">{activeSkillSession.prompt}</div>
            <div className="mt-3 flex max-h-28 flex-wrap gap-2 overflow-y-auto pr-1">
              {activeSkillSession.choices.map((choice) => (
                <button
                  key={`${activeSkillSession.id}_${choice.value}`}
                  type="button"
                  disabled={activeIsSending}
                  onClick={() => void agent.chooseSkillSessionOption(choice.value)}
                  className="rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {choice.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <AgentErrorBoundary label="输入区">
        <AgentComposer
          engine={isCodexEngine ? "codex" : "minflow"}
          isSending={activeIsSending}
          quickActions={quickActions}
          templateActions={activeTemplateActions}
          imageReferences={imageReferences}
          implicitImageReferences={implicitImageReferences}
          onEditWithImageReferences={onEditWithImageReferences}
          onClearImageReferences={onClearImageReferences}
          onRemoveImageReference={onRemoveImageReference}
          imageGenerationSettings={composerImageGenerationSettings}
          onImageGenerationSettingsChange={setComposerImageGenerationSettings}
          onStop={isCodexEngine ? codexAgent.interrupt : agent.interrupt}
          onSubmit={handleSubmitMessage}
        />
      </AgentErrorBoundary>
    </aside>
  );
}

function areAssistantPanelPropsEqual(previous: AssistantPanelProps, next: AssistantPanelProps) {
  if (!previous.open && !next.open) {
    return previous.onToggle === next.onToggle && previous.projectId === next.projectId;
  }
  return false;
}

export default memo(AssistantPanel, areAssistantPanelPropsEqual);
