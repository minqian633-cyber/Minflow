"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bot, ChevronDown, Image as ImageIcon, LoaderCircle, Maximize2, Minimize2, Play, Plus, Square } from "lucide-react";
import { Handle, NodeResizeControl, Position, ResizeControlVariant, useNodeConnections, useReactFlow, type NodeProps, type OnResizeEnd, type OnResizeStart } from "@xyflow/react";
import { useApiSettingsModelOptions } from "../api-settings/use-api-settings-model-options";
import { AGENT_CANCEL_EVENT, AGENT_RUN_EVENT, NODE_RESIZE_HISTORY_EVENT } from "../canvas-operations/workflow-node-event-contracts";
import { AGENT_MEDIA_INPUT_ID, AGENT_SYSTEM_INPUT_ID, AGENT_USER_INPUT_ID } from "../workflow-data";
import type { WorkflowAgentParams, WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowNodeReference } from "../workflow-types";

const AGENT_OUTPUT_HANDLE_ID = "right";
const AGENT_WIDTH_MIN = 460;
const AGENT_WIDTH_MAX = 1600;
const AGENT_HEIGHT_MIN = 520;
const AGENT_HEIGHT_MAX = 1800;
const AGENT_INPUT_HEIGHT_MIN = 72;
const AGENT_INPUT_HEIGHT_MAX = 520;
const AGENT_OUTPUT_HEIGHT_MIN = 100;
const AGENT_OUTPUT_HEIGHT_MAX = 900;
const agentHandleClassName = "mf-node-handle !z-[12] !flex !h-6 !w-6 !items-center !justify-center !rounded-full !border !border-[var(--mf-node-handle-border)] !bg-[var(--mf-node-handle-bg)] !text-[var(--mf-node-handle-text)] !transition hover:!border-[var(--mf-accent)] hover:!text-[var(--mf-accent)]";

function stopCanvasEvent(event: React.SyntheticEvent) { event.stopPropagation(); }
function clamp(value: number, min: number, max: number) { return Math.min(Math.max(Math.round(value), min), max); }

function getReferencePreview(reference: WorkflowNodeReference, sourceNode?: WorkflowCanvasNode) {
  if (sourceNode?.data.kind === "image") {
    const params = sourceNode.data.params as { sourceImageUrl?: string; sourceImageName?: string };
    const artifact = sourceNode.data.artifacts.find((candidate) => candidate.kind === "image" && candidate.url);
    return { imageUrl: artifact?.url || params.sourceImageUrl || reference.imageUrl, label: params.sourceImageName || reference.label || sourceNode.data.title };
  }
  return { imageUrl: reference.imageUrl, label: reference.label || sourceNode?.data.title || reference.title };
}

function InputHandle({ id, top, selected }: { id: string; top: number; selected: boolean }) {
  return <Handle type="target" position={Position.Left} id={id} style={{ top }} className={`!pointer-events-auto !left-[-29px] !-translate-y-1/2 ${selected ? "!opacity-100" : "!opacity-0 group-hover:!opacity-100"} ${agentHandleClassName}`}><Plus className="pointer-events-none h-3.5 w-3.5" /></Handle>;
}

function CollapsedInputHandle({ id }: { id: string }) {
  return <Handle type="target" position={Position.Left} id={id} className={`!left-[-29px] !top-1/2 !-translate-y-1/2 !pointer-events-none !opacity-0 ${agentHandleClassName}`}><Plus className="pointer-events-none h-3.5 w-3.5" /></Handle>;
}

function InputHeading({ label, connected, count }: { label: string; connected: boolean; count: string }) {
  return <div className="mb-2 flex min-h-5 items-center gap-2 text-[12px] font-semibold text-[var(--mf-agent-label)]"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${connected ? "bg-[var(--mf-agent-connected)]" : "bg-[var(--mf-agent-dot)]"}`} /><span>{label}</span>{connected ? <span className="text-[11px] font-normal text-[var(--mf-agent-connected-text)]">{count}</span> : <span className="ml-auto text-[11px] font-normal text-[var(--mf-agent-muted)]">未接入</span>}</div>;
}

function AgentNode({ id, data, selected, width, height }: NodeProps<WorkflowCanvasNode>) {
  const reactFlow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const params = data.params as WorkflowAgentParams;
  const modelOptions = useApiSettingsModelOptions();
  const textModels = modelOptions.textModels;
  const selectedModelOption = useMemo(() => textModels.find((option) => option.model === params.model && (option.providerId ?? "") === (params.providerId ?? "")) ?? textModels.find((option) => option.model === params.model) ?? textModels[0], [params.model, params.providerId, textModels]);
  const selectedModelKey = selectedModelOption ? `${selectedModelOption.providerId ?? ""}:${selectedModelOption.model}` : "";
  const isRunning = data.status === "running";
  const isCollapsed = params.collapsed === true;
  const sourceNodes = reactFlow.getNodes();
  const references = data.references ?? [];
  const mediaReferences = references.filter((reference) => reference.targetInputId === AGENT_MEDIA_INPUT_ID);
  const systemConnections = useNodeConnections({ id, handleType: "target", handleId: AGENT_SYSTEM_INPUT_ID });
  const mediaConnections = useNodeConnections({ id, handleType: "target", handleId: AGENT_MEDIA_INPUT_ID });
  const userConnections = useNodeConnections({ id, handleType: "target", handleId: AGENT_USER_INPUT_ID });
  const systemPromptRef = useRef<HTMLTextAreaElement | null>(null);
  const userRequestRef = useRef<HTMLTextAreaElement | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);
  const nodeFrameRef = useRef<HTMLDivElement | null>(null);
  const inputContentRef = useRef<HTMLDivElement | null>(null);
  const inputSectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const inputHeadingRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [inputHandleTops, setInputHandleTops] = useState<Record<string, number>>({});
  const resizeStartRef = useRef<{ width: number; height: number } | null>(null);
  const outputResizeRef = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const nodeWidth = clamp(width ?? params.width ?? 760, AGENT_WIDTH_MIN, AGENT_WIDTH_MAX);
  const nodeHeight = clamp(height ?? params.height ?? 720, AGENT_HEIGHT_MIN, AGENT_HEIGHT_MAX);

  const measureInputHandleTops = useCallback(() => {
    const frame = nodeFrameRef.current;
    if (!frame || isCollapsed) return;
    const frameRect = frame.getBoundingClientRect();
    const frameScale = frame.offsetWidth > 0 ? frameRect.width / frame.offsetWidth : 1;
    const nextTops = [AGENT_SYSTEM_INPUT_ID, AGENT_MEDIA_INPUT_ID, AGENT_USER_INPUT_ID].reduce<Record<string, number>>((tops, inputId) => {
      const heading = inputHeadingRefs.current[inputId];
      if (heading) {
        const headingRect = heading.getBoundingClientRect();
        tops[inputId] = (headingRect.top - frameRect.top + headingRect.height / 2) / frameScale;
      }
      return tops;
    }, {});
    setInputHandleTops((current) => {
      const changed = Object.keys(nextTops).some((key) => Math.abs((current[key] ?? -1) - nextTops[key]) > 0.5);
      return changed ? nextTops : current;
    });
  }, [isCollapsed]);

  useLayoutEffect(() => {
    const measureAfterLayout = () => measureInputHandleTops();
    measureAfterLayout();
    const frameAnimation = window.requestAnimationFrame(measureAfterLayout);
    if (isCollapsed) return;
    const resizeObserver = new ResizeObserver(measureInputHandleTops);
    if (nodeFrameRef.current) resizeObserver.observe(nodeFrameRef.current);
    Object.values(inputSectionRefs.current).forEach((section) => {
      if (section) resizeObserver.observe(section);
    });
    const content = inputContentRef.current;
    content?.addEventListener("scroll", measureInputHandleTops, { passive: true });
    window.addEventListener("resize", measureInputHandleTops);
    return () => {
      resizeObserver.disconnect();
      window.cancelAnimationFrame(frameAnimation);
      content?.removeEventListener("scroll", measureInputHandleTops);
      window.removeEventListener("resize", measureInputHandleTops);
    };
  }, [isCollapsed, measureInputHandleTops, nodeHeight, params.systemPromptHeight, params.referenceMediaHeight, params.userRequestHeight, params.outputHeight]);

  useEffect(() => {
    if (!modelOptions.loaded || !selectedModelOption) return;
    if (params.model === selectedModelOption.model && (params.providerId ?? "") === (selectedModelOption.providerId ?? "")) return;
    reactFlow.setNodes((currentNodes) => currentNodes.map((node) => node.id === id && node.data.kind === "agent" ? { ...node, data: { ...node.data, status: node.data.status === "running" ? "running" : "ready", params: { ...(node.data.params as WorkflowAgentParams), model: selectedModelOption.model, providerId: selectedModelOption.providerId } } } : node));
  }, [id, modelOptions.loaded, params.model, params.providerId, reactFlow, selectedModelOption]);

  const updateParams = useCallback((patch: Partial<WorkflowAgentParams>) => {
    if (isRunning) return;
    reactFlow.setNodes((currentNodes) => currentNodes.map((node) => node.id === id && node.data.kind === "agent" ? { ...node, data: { ...node.data, status: "ready", error: undefined, params: { ...(node.data.params as WorkflowAgentParams), ...patch } } } : node));
  }, [id, isRunning, reactFlow]);

  useEffect(() => {
    const entries = [
      { element: systemPromptRef.current, key: "systemPromptHeight" as const, min: AGENT_INPUT_HEIGHT_MIN, max: AGENT_INPUT_HEIGHT_MAX },
      { element: userRequestRef.current, key: "userRequestHeight" as const, min: AGENT_INPUT_HEIGHT_MIN, max: AGENT_INPUT_HEIGHT_MAX },
      { element: outputRef.current, key: "outputHeight" as const, min: AGENT_OUTPUT_HEIGHT_MIN, max: AGENT_OUTPUT_HEIGHT_MAX },
    ];
    const observed = entries.filter((entry): entry is typeof entry & { element: HTMLElement } => Boolean(entry.element));
    if (!observed.length) return;
    const observer = new ResizeObserver((resizeEntries) => resizeEntries.forEach((resizeEntry) => {
      const entry = observed.find((candidate) => candidate.element === resizeEntry.target);
      if (!entry || !(resizeEntry.target instanceof HTMLElement)) return;
      // contentRect 是 content-box，比 inline height（border-box）少了 border 与 padding，
      // 用它回写会让高度每次收缩一截直到最小值；这里改用 border-box 高度。
      const nextHeight = clamp(resizeEntry.target.offsetHeight, entry.min, entry.max);
      if (Math.abs((params[entry.key] ?? nextHeight) - nextHeight) >= 2) updateParams({ [entry.key]: nextHeight });
    }));
    observed.forEach((entry) => observer.observe(entry.element));
    return () => observer.disconnect();
  }, [isCollapsed, params, updateParams]);

  const run = useCallback(() => { if (!isRunning) window.dispatchEvent(new CustomEvent(AGENT_RUN_EVENT, { detail: { nodeId: id } })); }, [id, isRunning]);
  const cancel = useCallback(() => window.dispatchEvent(new CustomEvent(AGENT_CANCEL_EVENT, { detail: { nodeId: id } })), [id]);
  const toggleCollapsed = useCallback(() => updateParams({ collapsed: !isCollapsed }), [isCollapsed, updateParams]);
  const handleModelChange = useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    const option = textModels.find((candidate) => `${candidate.providerId ?? ""}:${candidate.model}` === event.target.value);
    if (option) updateParams({ model: option.model, providerId: option.providerId });
  }, [textModels, updateParams]);
  const handleResizeStart: OnResizeStart = useCallback(() => { resizeStartRef.current = { width: nodeWidth, height: nodeHeight }; }, [nodeHeight, nodeWidth]);
  const handleResizeEnd: OnResizeEnd = useCallback((_event, size) => {
    const before = resizeStartRef.current;
    resizeStartRef.current = null;
    updateParams({ width: clamp(size.width, AGENT_WIDTH_MIN, AGENT_WIDTH_MAX), height: clamp(size.height, AGENT_HEIGHT_MIN, AGENT_HEIGHT_MAX) });
    if (before) window.dispatchEvent(new CustomEvent(NODE_RESIZE_HISTORY_EVENT, { detail: { nodeId: id, beforeParams: before, beforeNodeDimensions: before, label: "调整 Agent 节点大小" } }));
  }, [id, updateParams]);
  const startOutputResize = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    if (isRunning) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    outputResizeRef.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: clamp(params.outputHeight ?? 180, AGENT_OUTPUT_HEIGHT_MIN, AGENT_OUTPUT_HEIGHT_MAX) };
  }, [isRunning, params.outputHeight]);
  const moveOutputResize = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    const state = outputResizeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const zoom = reactFlow.getZoom() || 1;
    updateParams({ outputHeight: clamp(state.startHeight + (event.clientY - state.startY) / zoom, AGENT_OUTPUT_HEIGHT_MIN, AGENT_OUTPUT_HEIGHT_MAX) });
  }, [reactFlow, updateParams]);
  const stopOutputResize = useCallback((event: React.PointerEvent<HTMLButtonElement>) => {
    const state = outputResizeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    outputResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }, []);

  return <div className="group relative min-w-0 select-none" style={{ width: nodeWidth, height: isCollapsed ? 116 : nodeHeight }}>
    {selected && !isCollapsed && !isRunning ? <>
      <NodeResizeControl
        position="bottom"
        variant={ResizeControlVariant.Handle}
        resizeDirection="vertical"
        minWidth={AGENT_WIDTH_MIN}
        minHeight={AGENT_HEIGHT_MIN}
        maxWidth={AGENT_WIDTH_MAX}
        maxHeight={AGENT_HEIGHT_MAX}
        autoScale={false}
        className="mf-agent-resize-control mf-node-selection-control nodrag nopan z-20 flex cursor-ns-resize items-center justify-center"
        style={{ width: 64, height: 20, top: "auto", right: "auto", bottom: -8, left: "50%", transform: "translateX(-50%)", borderRadius: 9999 }}
        onResizeStart={handleResizeStart}
        onResizeEnd={handleResizeEnd}
      >
        <span className="h-0.5 w-8 rounded-full bg-[var(--mf-image-control-muted)]" />
      </NodeResizeControl>
      <NodeResizeControl
        position="bottom-right"
        variant={ResizeControlVariant.Handle}
        minWidth={AGENT_WIDTH_MIN}
        minHeight={AGENT_HEIGHT_MIN}
        maxWidth={AGENT_WIDTH_MAX}
        maxHeight={AGENT_HEIGHT_MAX}
        autoScale={false}
        className="mf-agent-resize-control mf-node-selection-control nodrag nopan z-20 flex cursor-nwse-resize items-center justify-center"
        style={{ width: 28, height: 28, top: "auto", right: -8, bottom: -8, left: "auto", borderRadius: 9999 }}
        onResizeStart={handleResizeStart}
        onResizeEnd={handleResizeEnd}
      >
        <Maximize2 className="h-3.5 w-3.5 rotate-90" />
      </NodeResizeControl>
    </> : null}
    <div className={["relative flex h-full min-w-0 flex-col overflow-visible rounded-[18px] border bg-[var(--mf-agent-surface)] text-[var(--mf-agent-text)] shadow-[var(--mf-agent-shadow)]", selected ? "border-[var(--mf-accent)] shadow-[0_0_0_1px_var(--mf-accent),var(--mf-agent-shadow)]" : "border-[var(--mf-agent-border)] hover:border-[var(--mf-agent-border-hover)]"].join(" ")}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--mf-agent-divider)] px-4 text-[14px] font-semibold"><Bot className="h-4 w-4 text-[var(--mf-accent)]" /><span>Agent</span><div className="ml-auto flex min-w-0 items-center gap-2"><span className="text-[11px] text-[var(--mf-agent-muted)]">LLM</span><label className="nodrag nopan flex min-w-0 items-center gap-1 rounded-lg border border-[var(--mf-agent-control-border)] bg-[var(--mf-agent-control-bg)] px-2 py-1 text-[11px]" onPointerDown={stopCanvasEvent}><select aria-label="选择 Agent 模型" value={selectedModelKey} onChange={handleModelChange} disabled={isRunning || textModels.length === 0} className="nodrag nopan max-w-[240px] min-w-0 bg-transparent text-[var(--mf-agent-text)] outline-none disabled:cursor-not-allowed disabled:opacity-60" onPointerDown={stopCanvasEvent}>{textModels.map((option) => <option key={`${option.providerId ?? ""}:${option.model}`} value={`${option.providerId ?? ""}:${option.model}`}>{option.label}</option>)}</select><ChevronDown className="h-3 w-3 shrink-0 text-[var(--mf-agent-muted)]" /></label></div><button type="button" aria-label={isCollapsed ? "展开 Agent 节点" : "收缩 Agent 节点"} title={isCollapsed ? "展开 Agent 节点" : "收缩 Agent 节点"} onClick={toggleCollapsed} onPointerDown={stopCanvasEvent} className="nodrag nopan flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--mf-agent-muted)] transition hover:bg-[var(--mf-agent-button-hover)] hover:text-[var(--mf-agent-text)]">{isCollapsed ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}</button></div>
       {isCollapsed ? <><CollapsedInputHandle id={AGENT_SYSTEM_INPUT_ID} /><CollapsedInputHandle id={AGENT_MEDIA_INPUT_ID} /><CollapsedInputHandle id={AGENT_USER_INPUT_ID} /></> : <div ref={inputContentRef} className="flex min-h-0 flex-1 flex-col overflow-auto">
         <div ref={(section) => { inputSectionRefs.current[AGENT_SYSTEM_INPUT_ID] = section; }} className="relative shrink-0 border-b border-[var(--mf-agent-divider)] p-4"><div ref={(heading) => { inputHeadingRefs.current[AGENT_SYSTEM_INPUT_ID] = heading; }}><InputHeading label="元提示词" connected={systemConnections.length > 0} count={`已连接${systemConnections.length}个节点，按顺序拼接`} /></div><textarea ref={systemPromptRef} aria-label="元提示词" value={params.systemPrompt} readOnly={isRunning} onChange={(event) => updateParams({ systemPrompt: event.target.value })} placeholder="输入元提示词（生成时会自动合并上游文字节点内容）..." className="nodrag nopan block min-h-[72px] max-h-[520px] w-full resize-y rounded-xl border border-[var(--mf-agent-control-border)] bg-[var(--mf-agent-input-bg)] px-3 py-2 text-[13px] leading-5 text-[var(--mf-agent-text)] outline-none placeholder:text-[var(--mf-agent-placeholder)] focus:border-[var(--mf-accent)]/70" style={{ height: params.systemPromptHeight ?? 112 }} onPointerDown={stopCanvasEvent} /></div>
         <div ref={(section) => { inputSectionRefs.current[AGENT_MEDIA_INPUT_ID] = section; }} className="relative shrink-0 border-b border-[var(--mf-agent-divider)] p-4"><div ref={(heading) => { inputHeadingRefs.current[AGENT_MEDIA_INPUT_ID] = heading; }}><InputHeading label="引用媒体" connected={mediaConnections.length > 0} count={`已连接${mediaConnections.length}张图片，按顺序传入`} /></div><div className="flex min-h-[64px] items-center gap-2 overflow-x-auto rounded-xl border border-[var(--mf-agent-control-border)] bg-[var(--mf-agent-input-bg)] p-2">{mediaReferences.length > 0 ? mediaReferences.map((reference, index) => { const preview = getReferencePreview(reference, sourceNodes.find((node) => node.id === reference.sourceNodeId)); return <div key={reference.id} className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--mf-agent-control-border)] bg-[var(--mf-agent-thumb-bg)]" title={preview.label}>{preview.imageUrl ? <img src={preview.imageUrl} alt={preview.label} className="h-full w-full object-cover" /> : <ImageIcon className="m-3 h-5 w-5 text-[var(--mf-agent-muted)]" />}<span className="absolute left-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-br bg-[var(--mf-agent-badge-bg)] px-1 text-[10px] text-[var(--mf-agent-badge-text)]">{index + 1}</span></div>; }) : <span className="px-1 text-[12px] text-[var(--mf-agent-placeholder)]">连接图片节点后在这里显示参考图</span>}</div></div>
         <div ref={(section) => { inputSectionRefs.current[AGENT_USER_INPUT_ID] = section; }} className="relative shrink-0 border-b border-[var(--mf-agent-divider)] p-4"><div ref={(heading) => { inputHeadingRefs.current[AGENT_USER_INPUT_ID] = heading; }}><InputHeading label="用户需求" connected={userConnections.length > 0} count={`已连接${userConnections.length}个节点，按顺序拼接`} /></div><textarea ref={userRequestRef} aria-label="用户需求" value={params.userRequest} readOnly={isRunning} onChange={(event) => updateParams({ userRequest: event.target.value })} placeholder="输入用户需求或连接文字 / Agent 节点（可连多个，按连接顺序拼接）..." className="nodrag nopan block min-h-[72px] max-h-[520px] w-full resize-y rounded-xl border border-[var(--mf-agent-control-border)] bg-[var(--mf-agent-input-bg)] px-3 py-2 text-[13px] leading-5 text-[var(--mf-agent-text)] outline-none placeholder:text-[var(--mf-agent-placeholder)] focus:border-[var(--mf-accent)]/70" style={{ height: params.userRequestHeight ?? 112 }} onPointerDown={stopCanvasEvent} /></div>
       <div className="relative shrink-0 p-4"><div className="mb-2 flex items-center justify-between text-[12px] font-semibold text-[var(--mf-agent-label)]"><span>输出内容</span><span className="text-[11px] font-normal text-[var(--mf-agent-muted)]">{params.outputText.trim() ? "已生成" : "等待运行"}</span></div><div className="relative"><div ref={outputRef} className="nowheel nodrag nopan min-h-[100px] max-h-[900px] resize-none overflow-auto whitespace-pre-wrap rounded-xl border border-[var(--mf-agent-control-border)] bg-[var(--mf-agent-output-bg)] px-3 py-3 text-[13px] leading-5 text-[var(--mf-agent-text)]" style={{ height: params.outputHeight ?? 180 }}>{params.outputText.trim() ? params.outputText : <span className="text-[var(--mf-agent-placeholder)]">输出文本内容...</span>}</div>{!isRunning ? <button type="button" aria-label="上下拉伸输出内容" title="上下拉伸输出内容" onPointerDown={startOutputResize} onPointerMove={moveOutputResize} onPointerUp={stopOutputResize} onPointerCancel={stopOutputResize} className="nodrag nopan absolute bottom-0 right-0 z-10 flex h-8 w-8 cursor-ns-resize items-end justify-end text-[var(--mf-agent-muted)] transition hover:text-[var(--mf-accent)]"><svg viewBox="0 0 16 16" className="h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="M4 14 L14 4" /><path d="M10 14 L14 10" /></svg></button> : null}</div></div>
      </div>}
      <Handle type="source" position={Position.Right} id={AGENT_OUTPUT_HANDLE_ID} className={`!right-[-29px] !top-1/2 !-translate-y-1/2 ${agentHandleClassName}`}><Plus className="pointer-events-none h-3.5 w-3.5" /></Handle>
      {!isCollapsed ? <>
        <InputHandle id={AGENT_SYSTEM_INPUT_ID} top={inputHandleTops[AGENT_SYSTEM_INPUT_ID] ?? 20} selected={selected} />
        <InputHandle id={AGENT_MEDIA_INPUT_ID} top={inputHandleTops[AGENT_MEDIA_INPUT_ID] ?? 164} selected={selected} />
        <InputHandle id={AGENT_USER_INPUT_ID} top={inputHandleTops[AGENT_USER_INPUT_ID] ?? 260} selected={selected} />
      </> : null}
      {data.error?.message && !isRunning ? <div className="border-t border-rose-400/15 px-4 py-2 text-[11px] text-rose-400">{data.error.message}</div> : null}<div className="mt-auto shrink-0 border-t border-[var(--mf-agent-divider)] p-3"><button type="button" onClick={isRunning ? cancel : run} onPointerDownCapture={stopCanvasEvent} className="nodrag nopan flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-[var(--mf-agent-button-border)] bg-[var(--mf-agent-button-bg)] text-[12px] font-semibold text-[var(--mf-agent-text)] transition hover:border-[var(--mf-accent)]/60 hover:bg-[var(--mf-agent-button-hover)] hover:text-[var(--mf-agent-button-text-hover)]">{isRunning ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}<span>{isRunning ? "取消运行" : "运行"}</span>{isRunning ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[var(--mf-accent)]" /> : null}</button></div>
    </div>
  </div>;
}

export default memo(AgentNode, (previous, next) => previous.id === next.id && previous.selected === next.selected && previous.width === next.width && previous.height === next.height && previous.data === next.data);
