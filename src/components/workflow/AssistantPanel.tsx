"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Bot, Check, ChevronDown, Clock3, RefreshCcw, Sparkles, SquareTerminal, Trash2, Workflow, X } from "lucide-react";
import AgentComposer, { type AgentComposerImageReference } from "./agent/agent-composer";
import AgentErrorBoundary from "./agent/agent-error-boundary";
import AgentMessageList from "./agent/agent-message-list";
import type { AgentMessage } from "./agent/agent-types";
import type { WorkflowAgentController } from "./agent/use-workflow-agent";
import {
  getWorkflowAgentTemplatePreviewSummary,
  getWorkflowAgentTemplates,
  getWorkflowAgentTemplateSelectionHint,
} from "@/lib/workflow-agent/agent-templates";
import {
  createEmptyAgentChatSession,
  deriveAgentChatSessionTitle,
  type AgentChatSession,
} from "@/lib/workflow-agent/agent-chat-sessions";
import { UNIVERSAL_DETAIL_PAGE_SKILL_ID } from "./workflow-detail-page-template";

type AssistantPanelProps = {
  open: boolean;
  onToggle: () => void;
  projectId?: string;
  agent: WorkflowAgentController;
  imageReferences?: AgentComposerImageReference[];
  onEditWithImageReferences?: () => void;
  onClearImageReferences?: () => void;
  onRemoveImageReference?: (nodeId: string) => void;
};

const AGENT_PANEL_MIN_WIDTH = 460;
const AGENT_PANEL_STORAGE_KEY = "minflow.agentPanel.width";

type AgentEngineId = "minflow" | "codex";

const agentEngines: Array<{
  id: AgentEngineId;
  label: string;
  subtitle: string;
  status: string;
}> = [
  { id: "minflow", label: "Minflow Native", subtitle: "内置画布 Agent", status: "Native" },
  { id: "codex", label: "Codex Sidecar", subtitle: "连接本机 Codex CLI", status: "CLI" },
];

type CodexSidecarChatState = {
  activeSessionId: string;
  sessions: AgentChatSession[];
  messages: AgentMessage[];
};

function clampAgentPanelWidth(width: number) {
  if (typeof window === "undefined") return AGENT_PANEL_MIN_WIDTH;
  const maxWidth = Math.max(AGENT_PANEL_MIN_WIDTH, Math.floor(window.innerWidth * 0.5));
  return Math.min(maxWidth, Math.max(AGENT_PANEL_MIN_WIDTH, Math.floor(width)));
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

function createAgentMessageId(prefix: string) {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${prefix}_${Date.now()}_${randomId}`;
}

function createCodexSidecarChatState(): CodexSidecarChatState {
  const session = createEmptyAgentChatSession();
  return {
    activeSessionId: session.id,
    sessions: [session],
    messages: [],
  };
}

function normalizeCodexSidecarChatState(value: unknown): CodexSidecarChatState {
  const candidate = value && typeof value === "object" ? (value as Partial<CodexSidecarChatState>) : {};
  const sessions = Array.isArray(candidate.sessions)
    ? candidate.sessions
        .map((session, index): AgentChatSession | null => {
          if (!session || typeof session !== "object") return null;
          const item = session as Partial<AgentChatSession>;
          const messages = Array.isArray(item.messages) ? item.messages : [];
          const fallbackSession = createEmptyAgentChatSession();
          const createdAt = typeof item.createdAt === "string" ? item.createdAt : fallbackSession.createdAt;
          return {
            id: typeof item.id === "string" && item.id ? item.id : fallbackSession.id,
            title:
              typeof item.title === "string" && item.title.trim()
                ? item.title
                : deriveAgentChatSessionTitle(messages, index === 0 ? "新会话" : `会话 ${index + 1}`),
            createdAt,
            updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : createdAt,
            messages,
          };
        })
        .filter((session): session is AgentChatSession => Boolean(session))
    : [];
  const nextSessions = sessions.length > 0 ? sessions : [createEmptyAgentChatSession()];
  const activeSession =
    nextSessions.find((session) => session.id === candidate.activeSessionId) ??
    nextSessions.find((session) => session.messages.length > 0) ??
    nextSessions[0];

  return {
    activeSessionId: activeSession.id,
    sessions: nextSessions,
    messages: activeSession.messages,
  };
}

function createCodexSidecarStorageKey(projectId?: string) {
  return `minflow.codexSidecar.agentChat.${projectId?.trim() || "global"}`;
}

function syncCodexActiveSession(state: CodexSidecarChatState, messages: AgentMessage[]) {
  return {
    ...state,
    messages,
    sessions: state.sessions.map((session) =>
      session.id === state.activeSessionId
        ? {
            ...session,
            title: deriveAgentChatSessionTitle(messages, session.title || "新会话"),
            updatedAt: new Date().toISOString(),
            messages,
          }
        : session
    ),
  };
}

function AgentEngineSelector({
  selectedEngineId,
  onSelectedEngineChange,
}: {
  selectedEngineId: AgentEngineId;
  onSelectedEngineChange: (engineId: AgentEngineId) => void;
}) {
  const [open, setOpen] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const selectedEngine = agentEngines.find((engine) => engine.id === selectedEngineId) ?? agentEngines[0];
  const isCodex = selectedEngine.id === "codex";
  const SelectedIcon = isCodex ? SquareTerminal : Workflow;

  return (
    <div className="flex min-w-0 items-end gap-2">
      <div className="relative z-30">
        <button
          type="button"
          onClick={() => {
            setOpen((current) => !current);
            setConnectionOpen(false);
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
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              {selectedEngine.status}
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
              setConnectionOpen((current) => !current);
              setOpen(false);
            }}
            className="mf-codex-connection-button flex h-7 items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2 text-xs font-semibold text-zinc-900 shadow-[0_4px_14px_rgba(15,23,42,0.08)] transition hover:border-zinc-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-100 dark:hover:border-white/18 dark:hover:bg-white/[0.09]"
            aria-haspopup="dialog"
            aria-expanded={connectionOpen}
          >
            <span className="mf-codex-connection-icon flex h-4 w-4 items-center justify-center rounded-full bg-blue-500/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300">
              <SquareTerminal className="h-3 w-3" />
            </span>
            <span>Codex</span>
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            <ChevronDown className={`h-3 w-3 text-zinc-500 transition dark:text-zinc-400 ${connectionOpen ? "rotate-180" : ""}`} />
          </button>

          {connectionOpen ? (
            <div className="mf-codex-connection-menu absolute left-1/2 top-[calc(100%+14px)] w-[340px] -translate-x-1/2 rounded-2xl border border-zinc-200 bg-white p-4 text-sm text-zinc-900 shadow-[0_18px_46px_rgba(15,23,42,0.16)] dark:border-white/10 dark:bg-zinc-950 dark:text-zinc-100 dark:shadow-[0_18px_46px_rgba(0,0,0,0.55)]">
              <span className="mf-agent-popover-arrow absolute left-1/2 top-0 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 border-l border-t border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-950" />
              <div className="grid grid-cols-[64px_1fr] gap-x-4 gap-y-3">
                <div className="font-semibold text-zinc-500 dark:text-zinc-400">连接</div>
                <div className="flex items-center justify-end gap-2 font-semibold text-zinc-800 dark:text-zinc-100">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  待检测
                </div>
                <div className="font-semibold text-zinc-500 dark:text-zinc-400">版本</div>
                <div className="truncate text-right font-mono text-xs text-zinc-700 dark:text-zinc-300">等待接入 Codex CLI</div>
                <div className="font-semibold text-zinc-500 dark:text-zinc-400">路径</div>
                <div className="truncate text-right font-mono text-xs text-zinc-700 dark:text-zinc-300">尚未检测</div>
              </div>
              <button
                type="button"
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-semibold text-rose-500 transition hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-400/10"
              >
                <RefreshCcw className="h-4 w-4" />
                重新检测
              </button>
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

export default function AssistantPanel({
  open,
  onToggle,
  projectId,
  agent,
  imageReferences = [],
  onEditWithImageReferences,
  onClearImageReferences,
  onRemoveImageReference,
}: AssistantPanelProps) {
  const [panelWidth, setPanelWidth] = useState(AGENT_PANEL_MIN_WIDTH);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedEngineId, setSelectedEngineId] = useState<AgentEngineId>("minflow");
  const [codexChat, setCodexChat] = useState<CodexSidecarChatState>(() => createCodexSidecarChatState());
  const isResizingRef = useRef(false);
  const loadedCodexStorageKeyRef = useRef("");
  const codexStorageKey = useMemo(() => createCodexSidecarStorageKey(projectId), [projectId]);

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

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      try {
        const stored = localStorage.getItem(codexStorageKey);
        setCodexChat(normalizeCodexSidecarChatState(stored ? JSON.parse(stored) : null));
        loadedCodexStorageKeyRef.current = codexStorageKey;
      } catch (error) {
        console.warn("[codex-sidecar-agent] failed to load isolated chat state", error);
        setCodexChat(createCodexSidecarChatState());
        loadedCodexStorageKeyRef.current = codexStorageKey;
      }
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [codexStorageKey]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      if (loadedCodexStorageKeyRef.current !== codexStorageKey) return;
      try {
        localStorage.setItem(codexStorageKey, JSON.stringify(codexChat));
      } catch (error) {
        console.warn("[codex-sidecar-agent] failed to save isolated chat state", error);
      }
    }, 250);

    return () => window.clearTimeout(timeoutId);
  }, [codexChat, codexStorageKey]);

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
  const isCodexEngine = selectedEngineId === "codex";
  const activeMessages = isCodexEngine ? codexChat.messages : messages;
  const activeChatSessions = isCodexEngine ? codexChat.sessions : agent.chatSessions;
  const activeChatSessionId = isCodexEngine ? codexChat.activeSessionId : agent.activeChatSessionId;
  const activeIsSending = isCodexEngine ? false : agent.isSending;
  const activeError = isCodexEngine ? null : agent.error;
  const activePendingPatches = isCodexEngine ? [] : pendingPatches;
  const activeTemplateActions = isCodexEngine ? [] : templateActions;
  const activeSkillSession = isCodexEngine ? null : agent.activeSkillSession;
  const handleClosePanel = useCallback(() => {
    setHistoryOpen(false);
    onToggle();
  }, [onToggle]);
  const createCodexChatSession = useCallback(() => {
    setHistoryOpen(false);
    setCodexChat((current) => {
      if (current.messages.length === 0) return current;
      const nextSession = createEmptyAgentChatSession();
      const syncedCurrent = syncCodexActiveSession(current, current.messages);
      return {
        activeSessionId: nextSession.id,
        messages: [],
        sessions: [nextSession, ...syncedCurrent.sessions],
      };
    });
  }, []);
  const switchCodexChatSession = useCallback((sessionId: string) => {
    setCodexChat((current) => {
      if (sessionId === current.activeSessionId) return current;
      const targetSession = current.sessions.find((session) => session.id === sessionId);
      if (!targetSession) return current;
      const syncedCurrent = syncCodexActiveSession(current, current.messages);
      return {
        ...syncedCurrent,
        activeSessionId: targetSession.id,
        messages: targetSession.messages,
      };
    });
  }, []);
  const deleteCodexChatSession = useCallback((sessionId: string) => {
    setCodexChat((current) => {
      const syncedCurrent = syncCodexActiveSession(current, current.messages);
      const remainingSessions = syncedCurrent.sessions.filter((session) => session.id !== sessionId);
      const nextActiveSession =
        sessionId === current.activeSessionId
          ? remainingSessions[0] ?? createEmptyAgentChatSession()
          : syncedCurrent.sessions.find((session) => session.id === current.activeSessionId) ??
            remainingSessions[0] ??
            createEmptyAgentChatSession();
      const nextSessions = remainingSessions.length > 0 ? remainingSessions : [nextActiveSession];
      return {
        activeSessionId: nextActiveSession.id,
        sessions: nextSessions,
        messages: nextActiveSession.messages,
      };
    });
  }, []);
  const refreshCodexChatSessions = useCallback(async () => {
    try {
      const stored = localStorage.getItem(codexStorageKey);
      setCodexChat(normalizeCodexSidecarChatState(stored ? JSON.parse(stored) : null));
    } catch (error) {
      console.warn("[codex-sidecar-agent] failed to refresh isolated chat state", error);
    }
  }, [codexStorageKey]);
  const sendCodexMessage = useCallback(
    async (
      displayMessage: string,
      options?: {
        attachments?: AgentMessage["attachments"];
      }
    ) => {
      const now = new Date().toISOString();
      const userMessage: AgentMessage = {
        id: createAgentMessageId("codex_user_message"),
        role: "user",
        content: displayMessage,
        createdAt: now,
        ...(options?.attachments && options.attachments.length > 0 ? { attachments: options.attachments } : {}),
      };
      const assistantMessage: AgentMessage = {
        id: createAgentMessageId("codex_assistant_message"),
        role: "assistant",
        content:
          "Codex Sidecar 的会话已经和 Minflow Native 隔离。真实 Codex CLI 还没有接入，所以这条消息只记录在 Codex 分支里，不会进入现有 Agent 历史。",
        createdAt: new Date().toISOString(),
      };
      setCodexChat((current) => syncCodexActiveSession(current, [...current.messages, userMessage, assistantMessage]));
    },
    []
  );
  const handleCreateChatSession = useCallback(() => {
    if (isCodexEngine) {
      createCodexChatSession();
      return;
    }
    setHistoryOpen(false);
    agent.createChatSession();
  }, [agent, createCodexChatSession, isCodexEngine]);
  const handleSelectHistorySession = useCallback(
    (sessionId: string) => {
      if (isCodexEngine) {
        switchCodexChatSession(sessionId);
        return;
      }
      agent.switchChatSession(sessionId);
    },
    [agent, isCodexEngine, switchCodexChatSession]
  );
  const handleDeleteHistorySession = useCallback(
    (sessionId: string) => {
      if (isCodexEngine) {
        deleteCodexChatSession(sessionId);
        return;
      }
      agent.deleteChatSession(sessionId);
    },
    [agent, deleteCodexChatSession, isCodexEngine]
  );
  const handleRefreshChatSessions = useCallback(async () => {
    if (isCodexEngine) {
      await refreshCodexChatSessions();
      return;
    }
    await agent.refreshChatSessions();
  }, [agent, isCodexEngine, refreshCodexChatSessions]);
  const handleSubmitMessage = useCallback(
    async (message: string, options?: Parameters<WorkflowAgentController["sendMessage"]>[1]) => {
      if (isCodexEngine) {
        await sendCodexMessage(message, options);
        return;
      }
      await agent.sendMessage(message, options);
    },
    [agent, isCodexEngine, sendCodexMessage]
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
          <AgentEngineSelector selectedEngineId={selectedEngineId} onSelectedEngineChange={setSelectedEngineId} />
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
              <AgentMessageList messages={activeMessages} isSending={activeIsSending} />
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
          isSending={activeIsSending}
          quickActions={quickActions}
          templateActions={activeTemplateActions}
          imageReferences={imageReferences}
          onEditWithImageReferences={onEditWithImageReferences}
          onClearImageReferences={onClearImageReferences}
          onRemoveImageReference={onRemoveImageReference}
          onSubmit={handleSubmitMessage}
        />
      </AgentErrorBoundary>
    </aside>
  );
}
