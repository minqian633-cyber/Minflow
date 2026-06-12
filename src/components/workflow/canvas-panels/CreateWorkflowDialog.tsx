"use client";

import { X } from "lucide-react";
import {
  workflowAssetCategories,
  type ConcreteWorkflowAssetCategory,
} from "../canvas-core/workflow-asset-snapshot";

type ConcreteWorkflowAssetCategoryOption = Exclude<(typeof workflowAssetCategories)[number], { key: "all" }>;

const concreteWorkflowAssetCategories = workflowAssetCategories.filter(
  (category): category is ConcreteWorkflowAssetCategoryOption => category.key !== "all"
);

export function CreateWorkflowDialog({
  name,
  category,
  nodeCount,
  edgeCount,
  saving,
  onNameChange,
  onCategoryChange,
  onClose,
  onConfirm,
}: {
  name: string;
  category: ConcreteWorkflowAssetCategory;
  nodeCount: number;
  edgeCount: number;
  saving: boolean;
  onNameChange: (name: string) => void;
  onCategoryChange: (category: ConcreteWorkflowAssetCategory) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const canCreate = name.trim().length > 0 && !saving;

  return (
    <div className="absolute inset-0 z-[1800] flex items-center justify-center bg-black/48 p-5 backdrop-blur-sm" onPointerDown={onClose}>
      <section
        className="mf-modal-panel w-[520px] max-w-full overflow-hidden rounded-2xl border border-white/12 bg-[#191a1c]/97 text-zinc-100 shadow-[0_34px_110px_rgba(0,0,0,0.62)] backdrop-blur-xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <h3 className="text-base font-semibold">创建工作流</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-500 transition hover:bg-white/8 hover:text-white"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-5 px-6 py-5">
          <label className="block">
            <span className="text-sm font-medium text-zinc-300">名称</span>
            <input
              value={name}
              maxLength={20}
              autoFocus
              onChange={(event) => onNameChange(event.target.value.slice(0, 20))}
              className="mt-2 h-11 w-full rounded-xl border border-white/10 bg-black/24 px-4 text-sm text-white outline-none transition placeholder:text-zinc-600 hover:border-white/18 focus:border-[#35e9c5]/55"
              placeholder="输入工作流名称"
            />
            <span className="mt-1 block text-right text-xs text-zinc-500">{name.length}/20</span>
          </label>

          <div>
            <p className="text-sm font-medium text-zinc-300">分类</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {concreteWorkflowAssetCategories.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => onCategoryChange(option.key)}
                  className={[
                    "rounded-full border px-3.5 py-2 text-sm font-medium transition",
                    category === option.key
                      ? "border-[#00d7aa]/35 bg-[#00d7aa]/18 text-[#35e9c5]"
                      : "border-white/10 bg-black/10 text-zinc-400 hover:border-white/18 hover:text-white",
                  ].join(" ")}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-4 text-sm">
            <div>
              <p className="text-zinc-500">节点</p>
              <p className="mt-1 text-lg font-semibold text-white">{nodeCount}</p>
            </div>
            <div>
              <p className="text-zinc-500">连线</p>
              <p className="mt-1 text-lg font-semibold text-[#67ffd8]">{edgeCount}</p>
            </div>
          </div>
        </div>

        <footer className="flex justify-end gap-3 border-t border-white/10 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/12 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/8 hover:text-white"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!canCreate}
            onClick={onConfirm}
            className="rounded-xl bg-white px-5 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-zinc-300"
          >
            {saving ? "创建中..." : "创建"}
          </button>
        </footer>
      </section>
    </div>
  );
}
