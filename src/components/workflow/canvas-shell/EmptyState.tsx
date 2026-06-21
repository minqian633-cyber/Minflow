"use client";

import { FileText, Type, Video, WandSparkles } from "lucide-react";
import type { WorkflowNodeKind } from "../workflow-types";

const quickActions = [
  { kind: "text" as const, label: "文字生视频", icon: Type },
  { kind: "image" as const, label: "图片换背景", icon: WandSparkles },
  { kind: "image" as const, label: "首尾帧生视频", icon: Video },
  { kind: "image" as const, label: "我的工作流", icon: FileText },
];


export function EmptyState({ onAddNode }: { onAddNode: (kind: WorkflowNodeKind) => void }) {
  return (
    <div
      className="pointer-events-none absolute bottom-0 right-0 top-0 z-20 flex items-center justify-center transition-[left] duration-500"
      style={{ left: "var(--mf-canvas-studio-sidebar-width, 80px)" }}
    >
      <div className="pointer-events-auto flex -translate-y-1/2 flex-col items-center gap-8 text-zinc-500">
        <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onAddNode("image")}
          className="mf-empty-primary-action rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-white/16"
        >
          双击屏幕
        </button>
        <span className="text-sm">画布自由生成</span>
      </div>
        <div className="flex flex-wrap justify-center gap-3">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                type="button"
                key={action.label}
                onClick={() => onAddNode(action.kind)}
                className="mf-empty-quick-action flex items-center gap-2 rounded-lg border border-white/10 bg-[#202126]/90 px-4 py-2 text-sm text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <Icon className="h-4 w-4" />
                {action.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

