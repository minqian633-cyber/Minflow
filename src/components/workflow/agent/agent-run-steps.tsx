"use client";

import { CheckCircle2, ChevronDown, ChevronRight, CircleDashed, LoaderCircle, PauseCircle, RotateCcw, TriangleAlert } from "lucide-react";
import type { AgentRun, AgentRunStep, AgentRunStepStatus } from "./agent-types";
import { formatAgentRunStepStatus, formatDuration, getAgentStepDisplayInfo } from "@/lib/workflow-agent/agent-tool-display";

type AgentRunStepsProps = {
  run: AgentRun | null;
  collapsed?: boolean;
  onToggle?: () => void;
};

function StepIcon({ status }: { status: AgentRunStepStatus }) {
  if (status === "running") return <LoaderCircle className="h-4 w-4 animate-spin text-[#72ff8b]" />;
  if (status === "failed") return <TriangleAlert className="h-4 w-4 text-red-300" />;
  if (status === "skipped") return <PauseCircle className="h-4 w-4 text-zinc-500" />;
  if (status === "completed") return <CheckCircle2 className="h-4 w-4 text-[#72ff8b]" />;
  return <CircleDashed className="h-4 w-4 text-zinc-500" />;
}

function formatPlanSource(source?: AgentRun["planSource"]) {
  if (source === "llm") return "LLM Planner";
  if (source === "template") return "模板";
  if (source === "fallback") return "安全回退";
  return "Planner";
}

function formatRunStatus(status?: AgentRun["status"]) {
  if (status === "requires_confirmation") return "requires confirmation";
  if (status === "partially_failed") return "partially failed";
  return status ?? "unknown";
}

function isRunStep(value: unknown): value is AgentRunStep {
  return Boolean(value) && typeof value === "object";
}

function safeText(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export default function AgentRunSteps({ run, collapsed = false, onToggle }: AgentRunStepsProps) {
  if (!run) return null;

  const steps = Array.isArray(run.steps) ? run.steps.filter(isRunStep) : [];
  const currentStep = steps.find((step) => step.status === "running");
  const recommendedNextActions = Array.isArray(run.recommendedNextActions) ? run.recommendedNextActions.filter(Boolean) : [];

  return (
    <div className="mx-4 mt-3 rounded-2xl border border-white/10 bg-white/[0.045]">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs text-zinc-500"
      >
        <div className="min-w-0">
          <div className="text-sm font-medium text-zinc-100">本次运行</div>
          <div className="mt-1 truncate">
            {currentStep ? `正在${safeText(currentStep.displayName ?? currentStep.title, "当前步骤")}` : formatPlanSource(run.planSource)} ·{" "}
            {formatRunStatus(run.status)} · {steps.length} steps
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-2">
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-400">
            {formatRunStatus(run.status)}
          </span>
          {collapsed ? <ChevronRight className="h-4 w-4 text-zinc-500" /> : <ChevronDown className="h-4 w-4 text-zinc-500" />}
        </span>
      </button>

      {collapsed ? null : (
        <>

      {run.intent || run.summary ? (
        <div className="mx-3 mb-3 rounded-xl border border-white/8 bg-black/15 px-3 py-3">
          <div className="flex items-center justify-between gap-3 text-xs text-zinc-500">
            <span>{formatPlanSource(run.planSource)}</span>
            <div className="flex items-center gap-2">
              {run.templateName ? (
                <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[11px] text-zinc-300">
                  {run.templateName}
                </span>
              ) : null}
              {run.intent ? <span>{run.intent}</span> : null}
            </div>
          </div>
          {run.previewSummary && run.status === "requires_confirmation" ? (
            <div className="mt-2 rounded-xl border border-[#72ff8b]/20 bg-[#72ff8b]/8 px-3 py-2 text-xs leading-5 text-zinc-100">
              {run.previewSummary}
            </div>
          ) : null}
          {run.summary ? <div className="mt-2 text-sm leading-6 text-zinc-100">{run.summary}</div> : null}
          {recommendedNextActions.length ? (
            <div className="mt-3 text-xs leading-5 text-zinc-400">
              接下来可以：
              <div className="mt-1">
                {recommendedNextActions.map((item, index) => (
                  <div key={`${item}_${index}`}>- {safeText(item, "继续完善当前工作流")}</div>
                ))}
              </div>
            </div>
          ) : null}
          {run.status === "undone" ? (
            <div className="mt-3 inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-300">
              <RotateCcw className="h-3.5 w-3.5" />
              已撤销
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="max-h-[280px] space-y-2 overflow-y-auto px-3 pb-3 pr-2">
        {steps.map((step, index) => {
          const display = getAgentStepDisplayInfo(step);
          const durationText = formatDuration(display?.durationMs);
          const status = step.status ?? "pending";
          const title = safeText(display?.displayName ?? step.displayName ?? step.title, "未知步骤");
          const targetText = display?.targetNodeTitle || display?.targetNodeId;
          return (
            <div
              key={safeText(step.id, `step_${index}`)}
              className={[
                "rounded-xl border px-3 py-2.5",
                status === "running"
                  ? "border-[#72ff8b]/35 bg-[#72ff8b]/10"
                  : status === "failed"
                    ? "border-red-400/20 bg-red-500/10"
                    : "border-white/8 bg-white/[0.04]",
              ].join(" ")}
            >
              <div className="flex items-start justify-between gap-3 text-sm text-zinc-100">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <StepIcon status={status} />
                    <span className="font-medium">{title}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 pl-6 text-[11px] leading-5 text-zinc-500">
                    <span>{formatAgentRunStepStatus(status)}</span>
                    {targetText ? <span>目标：{targetText}</span> : null}
                    {durationText ? <span>耗时：{durationText}</span> : null}
                  {display?.retryable ? <span className="text-amber-200">可重试</span> : null}
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-400">
                  {formatAgentRunStepStatus(status)}
                </span>
              </div>
              {step.detail ? <div className="mt-1 line-clamp-2 pl-6 text-xs leading-5 text-zinc-500">{step.detail}</div> : null}
              {step.errorMessage || step.error ? (
                <div className="mt-1 break-words pl-6 text-xs leading-5 text-red-200">
                  {step.errorMessage ?? step.error}
                  {step.errorCode ? <span className="ml-2 text-red-200/70">({step.errorCode})</span> : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
        </>
      )}
    </div>
  );
}
