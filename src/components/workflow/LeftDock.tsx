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
    <div className="mf-panel absolute left-5 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center gap-2 rounded-full border border-white/10 bg-[#1d1d20]/88 px-2 py-3 shadow-[0_18px_50px_rgba(0,0,0,0.42)] backdrop-blur">
      <button
        type="button"
        onClick={onAddClick}
        data-testid="workflow-dock-add"
        className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-white text-zinc-950 shadow-sm transition hover:scale-105"
        aria-label="添加节点"
        title="添加节点"
      >
        <Plus className="h-6 w-6" />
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
              "flex h-[66px] w-[52px] flex-col items-center justify-center gap-1 rounded-2xl text-[12px] transition",
              active ? "bg-white/10 text-white ring-1 ring-[#ff5364]" : "text-zinc-400 hover:bg-white/7 hover:text-white",
            ].join(" ")}
          >
            <Icon className="h-5 w-5" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
