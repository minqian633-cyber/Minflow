"use client";

import { Box, Clapperboard, Clock3, Plus, Scissors, Workflow } from "lucide-react";
import type { WorkflowModal } from "./workflow-types";

type LeftDockProps = {
  activeModal: WorkflowModal;
  onAddClick: () => void;
  onOpenModal: (modal: Exclude<WorkflowModal, null>) => void;
};

const dockItems: Array<{
  key: Exclude<WorkflowModal, null>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: "assets", label: "资产", icon: Box },
  { key: "workflows", label: "工作流", icon: Workflow },
  { key: "history", label: "历史", icon: Clock3 },
  { key: "director", label: "导演台", icon: Clapperboard },
  { key: "edit", label: "剪辑", icon: Scissors },
];

export default function LeftDock({ activeModal, onAddClick, onOpenModal }: LeftDockProps) {
  return (
    <div
      className="mf-panel absolute top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-1 rounded-full border border-white/10 bg-[#1d1d20]/88 px-1 py-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.42)] backdrop-blur transition-[left] duration-500"
      style={{ left: "calc(var(--mf-canvas-studio-sidebar-width, 80px) + 12px)" }}
    >
      <button
        type="button"
        onClick={onAddClick}
        data-testid="workflow-dock-add"
        className="mb-1 flex h-[29px] w-[29px] items-center justify-center rounded-full bg-white text-zinc-950 shadow-sm transition hover:scale-105"
        aria-label="添加节点"
        title="添加节点"
      >
        <Plus className="h-4 w-4" />
      </button>

      {dockItems.map((item) => {
        const Icon = item.icon;
        const active = activeModal === item.key;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onOpenModal(item.key)}
            data-testid={`workflow-dock-${item.key}`}
            className={[
              "flex h-[43px] w-[35px] flex-col items-center justify-center gap-0.5 rounded-lg text-[9px] transition",
              active ? "bg-white/10 text-white ring-1 ring-[#ff5364]" : "text-zinc-400 hover:bg-white/7 hover:text-white",
            ].join(" ")}
          >
            <Icon className="h-[13px] w-[13px]" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
