"use client";

import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { Box } from "lucide-react";
import type { WorkflowCanvasNode } from "../workflow-types";
import { MODEL3D_NODE_SIZE, MODEL3D_SUPPORTED_FORMATS } from "./model3d-node-constants";

function Model3DNode({ selected }: NodeProps<WorkflowCanvasNode>) {
  return (
    <div
      aria-label="3D 模型节点"
      className="group select-none"
      data-testid="workflow-model3d-node"
      style={MODEL3D_NODE_SIZE}
    >
      <div
        className={[
          "flex h-full w-full flex-col overflow-hidden rounded-lg border bg-[#1f2023] shadow-[0_20px_60px_rgba(0,0,0,0.34)] transition-colors",
          selected
            ? "border-[#00f0bd] shadow-[0_0_0_1px_rgba(0,240,189,0.75),0_20px_60px_rgba(0,0,0,0.34)]"
            : "border-white/10 group-hover:border-white/20",
        ].join(" ")}
      >
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-white/8 px-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-white/6 text-[#aeb4be]">
            <Box className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#f4f4f5]">3D 模型</p>
            <p className="mt-0.5 text-xs text-[#8f96a3]">MODEL VIEWER</p>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-dashed border-white/16 bg-black/14 text-[#7b8491]">
            <Box className="h-7 w-7" strokeWidth={1.5} />
          </div>
          <p className="mt-5 text-[15px] font-semibold text-[#d4d4d8]">尚未导入模型</p>
          <div className="mt-5 grid w-full max-w-[292px] grid-cols-4 gap-2" aria-label="支持的模型格式">
            {MODEL3D_SUPPORTED_FORMATS.map((format) => (
              <span
                key={format}
                className="flex h-8 items-center justify-center rounded border border-white/8 bg-white/4 text-[11px] font-semibold uppercase text-[#8f96a3]"
              >
                {format}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(Model3DNode);
