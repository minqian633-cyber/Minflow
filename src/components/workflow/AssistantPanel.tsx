"use client";

import { useMemo } from "react";
import { AlertCircle, Bot, Clock3, History, MousePointer2, Sparkles, Undo2, X } from "lucide-react";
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
  const activeRun = agent.activeRun;
  const activeSnapshot = agent.activeRunSnapshot;
  const messages = Array.isArray(agent.messages) ? agent.messages : [];
  const pendingPatches = Array.isArray(agent.pendingPatches) ? agent.pendingPatches : [];
  const showUndoActions = Boolean(activeRun && activeSnapshot);
  const showFailedRestore = activeRun?.status === "failed" && activeSnapshot?.status !== "undone";

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggle}
        className="absolute bottom-10 right-9 z-30 flex h-20 w-20 items-center justify-center rounded-full bg-[#9aff75] text-zinc-950 shadow-[0_0_34px_rgba(55,255,200,0.85)]"
        aria-label="打开 Workflow Agent"
      >
        <Bot className="h-9 w-9" />
      </button>
    );
  }

  return (
    <aside className="mf-agent-panel absolute bottom-0 right-0 top-0 z-[35] flex w-[400px] max-w-[calc(100vw-16px)] flex-col overflow-hidden border-l border-white/10 bg-[#1d1d20]/97 text-zinc-200 shadow-[-24px_0_80px_rgba(0,0,0,0.45)] backdrop-blur-xl 2xl:w-[420px]">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/8 px-5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#8dff9b] text-zinc-950 shadow-[0_0_22px_rgba(82,255,192,0.8)]">
            <Bot className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-white">Workflow Agent</p>
            <p className="text-xs text-zinc-500">读取节点、连线、选区和引用关系</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-zinc-500">
          <Clock3 className="h-4 w-4" />
          <Sparkles className="h-4 w-4" />
          <button
            type="button"
            onClick={onToggle}
            className="rounded-lg p-1 hover:bg-white/8 hover:text-white"
            aria-label="关闭 Workflow Agent"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="shrink-0 border-b border-white/8 px-5 py-3 text-xs text-zinc-500">
        <div className="mf-callout rounded-xl px-3 py-2">
          <div className="mf-callout-title flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-[#72ff8b]" />
            <span>当前阶段是工作流节点 Agent，不是网站 Section 编辑器。</span>
          </div>
          <div className="mf-callout-body mt-2 flex items-center gap-2 text-zinc-400">
            <MousePointer2 className="h-3.5 w-3.5" />
            <span>{agent.selectionSummary}</span>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-4 py-4">
        {agent.error ? (
          <div className="flex shrink-0 items-start gap-2 rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{agent.error}</span>
          </div>
        ) : null}

        {pendingPatches.length > 0 ? (
          <div className="shrink-0 rounded-2xl border border-amber-300/18 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
            <div className="font-medium">Agent 生成了待确认修改</div>
            <div className="mt-1 text-xs leading-5 text-amber-100/80">本次共有 {pendingPatches.length} 条补丁，确认后才会应用到画布。</div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void agent.confirmPendingPatches()}
                className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200"
              >
                确认应用
              </button>
              <button
                type="button"
                onClick={agent.rejectPendingPatches}
                className="rounded-full border border-white/16 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/8"
              >
                放弃
              </button>
            </div>
          </div>
        ) : null}

        {showUndoActions ? (
          <div className="shrink-0 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <div className="flex items-start gap-2 text-sm text-zinc-100">
              <History className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">本次 Agent run 支持撤销</div>
                <div className="mt-1 text-xs leading-5 text-zinc-400">
                  {activeSnapshot?.status === "undone" ? "这次 Agent run 已经撤销过了。" : "会恢复到这次 Agent 执行前的画布状态。"}
                </div>
                {agent.hasCanvasChangedSinceActiveRun && activeSnapshot?.status !== "undone" ? (
                  <div className="mt-2 rounded-xl border border-amber-300/18 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-100">
                    检测到 Agent 执行后画布又发生了变化，撤销前会再次确认，避免覆盖你后续的改动。
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void agent.undoLastRun()}
                    className="inline-flex items-center gap-1 rounded-full border border-white/16 px-3 py-1.5 text-xs text-zinc-100 hover:bg-white/8"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    {activeSnapshot?.status === "undone" ? "已撤销" : "撤销本次 Agent 操作"}
                  </button>
                  {showFailedRestore && activeRun ? (
                    <button
                      type="button"
                      onClick={() => void agent.restoreRunBefore(activeRun.id)}
                      className="rounded-full border border-red-300/20 bg-red-500/10 px-3 py-1.5 text-xs text-red-100 hover:bg-red-500/16"
                    >
                      恢复到执行前
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col rounded-2xl border border-white/10 bg-white/[0.03]">
          <div className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
              <History className="h-4 w-4 text-zinc-300" />
              <span>消息流</span>
            </div>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-400">
              {messages.length} 条
            </span>
          </div>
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
