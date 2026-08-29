"use client";

import { memo, useCallback, useEffect, useMemo } from "react";
import { Bot, ChevronDown, LoaderCircle, Play, Plus, Square } from "lucide-react";
import { Handle, Position, useReactFlow } from "@xyflow/react";
import { useApiSettingsModelOptions } from "../api-settings/use-api-settings-model-options";
import { AGENT_CANCEL_EVENT, AGENT_RUN_EVENT } from "../canvas-operations/workflow-node-event-contracts";
import type { NodeProps } from "@xyflow/react";
import type { WorkflowAgentParams, WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";

const agentHandleClassName =
  "!z-[12] !flex !h-6 !w-6 !items-center !justify-center !rounded-full !border !border-[var(--mf-node-handle-border)] !bg-[var(--mf-node-handle-bg)] !text-[var(--mf-node-handle-text)] !transition hover:!border-[#52ffd5] hover:!text-[#52ffd5] shadow-[0_0_0_1px_rgba(255,255,255,0.05)]";

function AgentNode({ id, data, selected }: NodeProps<WorkflowCanvasNode>) {
  const reactFlow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const params = data.params as WorkflowAgentParams;
  const modelOptions = useApiSettingsModelOptions();
  const textModels = modelOptions.textModels;
  const selectedModelOption = useMemo(
    () =>
      textModels.find(
        (option) => option.model === params.model && (option.providerId ?? "") === (params.providerId ?? "")
      ) ?? textModels.find((option) => option.model === params.model) ?? textModels[0],
    [params.model, params.providerId, textModels]
  );
  const selectedModelKey = selectedModelOption
    ? `${selectedModelOption.providerId ?? ""}:${selectedModelOption.model}`
    : "";
  const isRunning = data.status === "running";

  useEffect(() => {
    if (!modelOptions.loaded || !selectedModelOption) return;
    if (params.model === selectedModelOption.model && (params.providerId ?? "") === (selectedModelOption.providerId ?? "")) return;

    reactFlow.setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === id && node.data.kind === "agent"
          ? {
              ...node,
              data: {
                ...node.data,
                status: node.data.status === "running" ? "running" : "ready",
                params: {
                  ...(node.data.params as WorkflowAgentParams),
                  model: selectedModelOption.model,
                  providerId: selectedModelOption.providerId,
                },
              },
            }
          : node
      )
    );
  }, [id, modelOptions.loaded, reactFlow, selectedModelOption, params.model, params.providerId]);

  const updateParams = useCallback(
    (patch: Partial<WorkflowAgentParams>) => {
      if (isRunning) return;
      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) =>
          node.id === id && node.data.kind === "agent"
            ? {
                ...node,
                data: {
                  ...node.data,
                  status: "ready",
                  error: undefined,
                  params: { ...(node.data.params as WorkflowAgentParams), ...patch },
                },
              }
            : node
        )
      );
    },
    [id, isRunning, reactFlow]
  );

  const run = useCallback(() => {
    if (isRunning) return;
    window.dispatchEvent(new CustomEvent(AGENT_RUN_EVENT, { detail: { nodeId: id } }));
  }, [id, isRunning]);

  const cancel = useCallback(() => {
    window.dispatchEvent(new CustomEvent(AGENT_CANCEL_EVENT, { detail: { nodeId: id } }));
  }, [id]);

  const handleModelChange = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>) => {
      const option = textModels.find((candidate) => `${candidate.providerId ?? ""}:${candidate.model}` === event.target.value);
      if (!option) return;
      updateParams({ model: option.model, providerId: option.providerId });
    },
    [textModels, updateParams]
  );

  return (
    <div className="group relative w-[720px] select-none">
      <div
        className={[
          "relative overflow-visible rounded-[18px] border bg-[#1f1f21] shadow-[0_20px_60px_rgba(0,0,0,0.34)]",
          selected ? "border-[#00f0bd] shadow-[0_0_0_1px_rgba(0,240,189,0.75),0_20px_60px_rgba(0,0,0,0.34)]" : "border-white/10 hover:border-white/20",
        ].join(" ")}
      >
        <div className="flex h-12 items-center gap-2 border-b border-white/8 px-4 text-[14px] font-semibold text-zinc-200">
          <Bot className="h-4 w-4 text-[#52ffd5]" />
          <span>Agent</span>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            <span className="text-[11px] text-zinc-500">LLM</span>
            <label className="flex min-w-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-200">
              <select
                aria-label="选择 Agent 模型"
                value={selectedModelKey}
                onChange={handleModelChange}
                disabled={isRunning || textModels.length === 0}
                className="max-w-[220px] min-w-0 bg-transparent outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {textModels.map((option) => (
                  <option key={`${option.providerId ?? ""}:${option.model}`} value={`${option.providerId ?? ""}:${option.model}`}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="h-3 w-3 shrink-0 text-zinc-500" />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-[1fr_1fr] gap-3 border-b border-white/8 p-4">
          <div className="relative">
            <Handle type="target" position={Position.Left} id="system-prompt" className={`!left-[-27px] !top-5 ${agentHandleClassName}`}>
              <Plus className="pointer-events-none h-3.5 w-3.5" />
            </Handle>
            <div className="mb-2 text-[12px] font-semibold text-zinc-400">元提示词</div>
            <textarea
              aria-label="元提示词"
              value={params.systemPrompt}
              readOnly={isRunning}
              onChange={(event) => updateParams({ systemPrompt: event.target.value })}
              placeholder="输入元提示词..."
              className="nodrag nowheel h-32 w-full resize-none rounded-xl border border-white/10 bg-[#18191b] px-3 py-2 text-[13px] leading-5 text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#52ffd5]/60"
            />
          </div>
          <div className="relative">
            <Handle type="target" position={Position.Left} id="user-request" className={`!left-[-27px] !top-5 ${agentHandleClassName}`}>
              <Plus className="pointer-events-none h-3.5 w-3.5" />
            </Handle>
            <div className="mb-2 text-[12px] font-semibold text-zinc-400">用户需求</div>
            <textarea
              aria-label="用户需求"
              value={params.userRequest}
              readOnly={isRunning}
              onChange={(event) => updateParams({ userRequest: event.target.value })}
              placeholder="输入用户需求或连接文本 / Agent..."
              className="nodrag nowheel h-32 w-full resize-none rounded-xl border border-white/10 bg-[#18191b] px-3 py-2 text-[13px] leading-5 text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#52ffd5]/60"
            />
          </div>
        </div>

        <div className="relative p-4">
          <div className="mb-2 text-[12px] font-semibold text-zinc-400">输出内容</div>
          <div className="nowheel min-h-36 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-[#18191b] px-3 py-3 text-[13px] leading-5 text-zinc-200">
            {params.outputText.trim() ? params.outputText : <span className="text-zinc-600">运行后显示输出文本...</span>}
          </div>
          <Handle type="source" position={Position.Right} id="text" className={`!right-[-27px] !top-1/2 !-translate-y-1/2 ${agentHandleClassName}`}>
            <Plus className="pointer-events-none h-3.5 w-3.5" />
          </Handle>
        </div>

        {data.error?.message && !isRunning ? <div className="border-t border-rose-400/15 px-4 py-2 text-[11px] text-rose-300">{data.error.message}</div> : null}

        <div className="border-t border-white/8 p-3">
          <button
            type="button"
            onClick={isRunning ? cancel : run}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-white/12 bg-white/[0.04] text-[12px] font-semibold text-zinc-200 transition hover:border-[#52ffd5]/45 hover:bg-[#52ffd5]/8 hover:text-white disabled:cursor-not-allowed"
          >
            {isRunning ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isRunning ? "取消" : "运行"}</span>
            {isRunning ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#52ffd5]" /> : null}
          </button>
        </div>
      </div>
    </div>
  );
}

export default memo(AgentNode, (previous, next) => previous.id === next.id && previous.selected === next.selected && previous.data === next.data);
