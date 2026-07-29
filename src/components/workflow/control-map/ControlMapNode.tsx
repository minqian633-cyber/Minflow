"use client";

import { memo, type ComponentType } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import {
  ImageIcon,
  Layers3,
  LoaderCircle,
  PencilLine,
  PersonStanding,
  Plus,
  ScanLine,
  Waypoints,
} from "lucide-react";
import type {
  WorkflowControlMapParams,
  WorkflowControlMapProcessor,
  WorkflowNodeData,
} from "../workflow-types";
import { getControlMapProcessorLabel, requestControlMapRun } from "./control-map-events";
import { CONTROL_MAP_NODE_SIZE } from "./control-map-node-constants";

type ControlMapCanvasNode = Node<
  WorkflowNodeData & {
    kind: "control-map";
    params: WorkflowControlMapParams;
  },
  "controlMapNode"
>;

const processorOptions: Array<{
  processor: WorkflowControlMapProcessor;
  icon: ComponentType<{ className?: string }>;
}> = [
  { processor: "canny", icon: ScanLine },
  { processor: "lineart", icon: PencilLine },
  { processor: "depth", icon: Layers3 },
  { processor: "pose", icon: PersonStanding },
];

const handleClassName =
  "mf-node-handle !z-20 !flex !h-6 !w-6 !items-center !justify-center !rounded-full !border !border-white/16 !bg-[#25282c] !text-zinc-300 shadow-[0_0_0_1px_rgba(255,255,255,0.04)] transition hover:!border-[#52ffd5] hover:!text-[#52ffd5]";

function ControlMapNode({ id, data, selected }: NodeProps<ControlMapCanvasNode>) {
  const reference = data.references[0];
  const isRunning = data.status === "running";
  const activeProcessor = data.params.processor;
  const referenceImageUrl = reference?.imageUrl?.trim();

  return (
    <div
      aria-label="ControlNet 控制图节点"
      className="group relative select-none"
      data-testid="workflow-control-map-node"
      style={CONTROL_MAP_NODE_SIZE}
    >
      <div
        className={[
          "relative flex h-full w-full flex-col overflow-hidden rounded-lg border bg-[#1d1f22] shadow-[0_20px_60px_rgba(0,0,0,0.34)] transition-colors",
          selected
            ? "border-[#00f0bd] shadow-[0_0_0_1px_rgba(0,240,189,0.72),0_20px_60px_rgba(0,0,0,0.34)]"
            : "border-white/10 group-hover:border-white/20",
        ].join(" ")}
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/8 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#52ffd5]/20 bg-[#52ffd5]/10 text-[#65f5d1]">
              <Waypoints className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-zinc-100">ControlNet</p>
              <p className="mt-0.5 text-[10px] font-medium uppercase text-zinc-500">Control Map</p>
            </div>
          </div>
          <span className="flex h-6 shrink-0 items-center gap-1.5 text-[11px] text-zinc-400">
            {isRunning ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#52ffd5]" /> : null}
            {isRunning ? "处理中" : reference ? "已连接" : "待输入"}
          </span>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          <div className="flex h-20 shrink-0 items-center overflow-hidden rounded-md border border-white/9 bg-black/18">
            {referenceImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- Canvas references may use local blob or asset URLs.
              <img
                src={referenceImageUrl}
                alt=""
                draggable={false}
                className="h-full w-24 shrink-0 object-cover"
              />
            ) : (
              <span className="flex h-full w-24 shrink-0 items-center justify-center border-r border-white/8 text-zinc-600">
                <ImageIcon className="h-5 w-5" />
              </span>
            )}
            <div className="min-w-0 px-3">
              <p className="truncate text-xs font-medium text-zinc-300">
                {reference?.imageName || reference?.label || "未连接图片"}
              </p>
              <p className="mt-1 truncate text-[11px] text-zinc-600">
                {data.error?.message || (reference ? "图片输入" : "Image input")}
              </p>
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-2" aria-label="控制图处理器">
            {processorOptions.map(({ processor, icon: Icon }) => {
              const active = processor === activeProcessor;
              const label = getControlMapProcessorLabel(processor);

              return (
                <button
                  key={processor}
                  type="button"
                  disabled={isRunning}
                  data-testid={`control-map-processor-${processor}`}
                  title={`生成${label}控制图`}
                  onClick={(event) => {
                    event.stopPropagation();
                    requestControlMapRun({ nodeId: id, processor });
                  }}
                  className={[
                    "nodrag nopan flex min-h-0 items-center gap-2 rounded-md border px-3 text-left text-xs font-medium transition",
                    active
                      ? "border-[#52ffd5]/32 bg-[#52ffd5]/10 text-[#73f7d7]"
                      : "border-white/8 bg-white/[0.035] text-zinc-300 hover:border-white/16 hover:bg-white/[0.07] hover:text-white",
                    isRunning ? "cursor-wait opacity-55" : "",
                  ].join(" ")}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

      </div>

      <Handle
        type="target"
        position={Position.Left}
        id="left"
        data-testid="control-map-input-handle"
        className={`!-left-3 !top-1/2 !-translate-y-1/2 ${selected ? "!opacity-100" : "!opacity-0 group-hover:!opacity-100"} ${handleClassName}`}
      >
        <Plus className="pointer-events-none h-3.5 w-3.5" />
      </Handle>
      <Handle
        type="source"
        position={Position.Right}
        id="right"
        data-testid="control-map-output-handle"
        isConnectable={false}
        className={`!-right-3 !top-1/2 !-translate-y-1/2 ${selected ? "!opacity-100" : "!opacity-0 group-hover:!opacity-100"} ${handleClassName}`}
      >
        <ImageIcon className="pointer-events-none h-3.5 w-3.5" />
      </Handle>
    </div>
  );
}

export default memo(ControlMapNode);
