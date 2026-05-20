"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Bot, Clock3, Sparkles, X } from "lucide-react";
import AgentComposer, { type AgentComposerImageReference } from "./agent/agent-composer";
import AgentErrorBoundary from "./agent/agent-error-boundary";
import AgentMessageList from "./agent/agent-message-list";
import type { WorkflowAgentController } from "./agent/use-workflow-agent";
import {
  getWorkflowAgentTemplatePreviewSummary,
  getWorkflowAgentTemplates,
  getWorkflowAgentTemplateSelectionHint,
} from "@/lib/workflow-agent/agent-templates";
import { UNIVERSAL_DETAIL_PAGE_SKILL_ID } from "./workflow-detail-page-template";

type AssistantPanelProps = {
  open: boolean;
  onToggle: () => void;
  agent: WorkflowAgentController;
  imageReferences?: AgentComposerImageReference[];
  onEditWithImageReferences?: () => void;
  onClearImageReferences?: () => void;
  onRemoveImageReference?: (nodeId: string) => void;
};

const AGENT_PANEL_MIN_WIDTH = 340;
const AGENT_PANEL_STORAGE_KEY = "minflow.agentPanel.width";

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

export default function AssistantPanel({
  open,
  onToggle,
  agent,
  imageReferences = [],
  onEditWithImageReferences,
  onClearImageReferences,
  onRemoveImageReference,
}: AssistantPanelProps) {
  const [panelWidth, setPanelWidth] = useState(AGENT_PANEL_MIN_WIDTH);
  const isResizingRef = useRef(false);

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
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/8 bg-[#1d1d20]/98 px-4">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#9aff75] text-zinc-950 shadow-[0_0_16px_rgba(154,255,117,0.68)]">
            <Bot className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-white">Workflow Agent</p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 text-zinc-500">
          <Clock3 className="h-3.5 w-3.5" />
          <Sparkles className="h-3.5 w-3.5" />
          <button
            type="button"
            onClick={onToggle}
            className="rounded-md p-1 text-zinc-400 hover:bg-white/8 hover:text-white"
            aria-label="关闭 Workflow Agent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-4">
        {agent.error ? (
          <div className="mb-3 flex shrink-0 items-start gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{agent.error}</span>
          </div>
        ) : null}

        {pendingPatches.length > 0 ? (
          <div className="mb-3 shrink-0 rounded-xl border border-amber-300/18 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium">Agent 生成了 {pendingPatches.length} 条待确认修改</span>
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
              <AgentMessageList messages={messages} isSending={agent.isSending} />
            </AgentErrorBoundary>
        </div>
        </div>
      </div>

      {agent.activeSkillSession ? (
        <div className="shrink-0 border-t border-white/8 bg-[#1d1d20]/97 px-4 py-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
            <div className="text-xs font-semibold text-zinc-200">{agent.activeSkillSession.title}</div>
            <div className="mt-1 text-xs leading-5 text-zinc-500">{agent.activeSkillSession.prompt}</div>
            <div className="mt-3 flex max-h-28 flex-wrap gap-2 overflow-y-auto pr-1">
              {agent.activeSkillSession.choices.map((choice) => (
                <button
                  key={`${agent.activeSkillSession?.id}_${choice.value}`}
                  type="button"
                  disabled={agent.isSending}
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
          isSending={agent.isSending}
          quickActions={quickActions}
          templateActions={templateActions}
          imageReferences={imageReferences}
          onEditWithImageReferences={onEditWithImageReferences}
          onClearImageReferences={onClearImageReferences}
          onRemoveImageReference={onRemoveImageReference}
          onSubmit={agent.sendMessage}
        />
      </AgentErrorBoundary>
    </aside>
  );
}
