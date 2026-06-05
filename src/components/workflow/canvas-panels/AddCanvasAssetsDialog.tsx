"use client";

import { X } from "lucide-react";
import type { CanvasAssetGroup, CanvasAssetSource } from "../canvas-assets";
import type { WorkflowCanvasNode } from "../workflow-types";

const canvasAssetGroupOptions: Array<{ key: CanvasAssetGroup | "all"; label: string }> = [
  { key: "all", label: "全部" },
  { key: "person", label: "人物" },
  { key: "scene", label: "场景" },
  { key: "object", label: "物品" },
  { key: "style", label: "风格" },
  { key: "other", label: "其他" },
];

export type AddCanvasAssetsDialogStats = {
  selectedCount: number;
  imageCount: number;
  addableCount: number;
  skippedNonImage: number;
  skippedUnstable: number;
  duplicateCount: number;
};

export type AddCanvasAssetsDialogCandidate = {
  node: WorkflowCanvasNode;
  source: CanvasAssetSource;
};

export type AddCanvasAssetsDialogState = {
  candidates: AddCanvasAssetsDialogCandidate[];
  selectedCount: number;
  imageCount: number;
  skippedNonImage: number;
  skippedUnstable: number;
};

export function AddCanvasAssetsDialog({
  group,
  stats,
  saving,
  onGroupChange,
  onClose,
  onConfirm,
}: {
  group: CanvasAssetGroup | "all";
  stats: AddCanvasAssetsDialogStats;
  saving: boolean;
  onGroupChange: (group: CanvasAssetGroup | "all") => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const canAdd = group !== "all" && stats.addableCount > 0 && !saving;

  return (
    <div className="absolute inset-0 z-[1800] flex items-center justify-center bg-black/48 p-5 backdrop-blur-sm" onPointerDown={onClose}>
      <section
        className="mf-modal-panel w-[560px] max-w-full overflow-hidden rounded-2xl border border-white/12 bg-[#191a1c]/97 text-zinc-100 shadow-[0_34px_110px_rgba(0,0,0,0.62)] backdrop-blur-xl"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-white/10 px-6 py-4">
          <h3 className="text-base font-semibold">添加到现有资产</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 transition hover:bg-white/8 hover:text-white" aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="px-6 py-5">
          <div className="flex flex-wrap gap-2">
            {canvasAssetGroupOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => onGroupChange(option.key)}
                className={[
                  "rounded-full border px-4 py-2 text-sm font-medium transition",
                  group === option.key
                    ? "border-[#00d7aa]/35 bg-[#00d7aa]/18 text-[#35e9c5]"
                    : "border-white/10 bg-black/10 text-zinc-400 hover:border-white/18 hover:text-white",
                ].join(" ")}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-zinc-500">已选节点</p>
                <p className="mt-1 text-lg font-semibold text-white">{stats.selectedCount}</p>
              </div>
              <div>
                <p className="text-zinc-500">可添加图片</p>
                <p className="mt-1 text-lg font-semibold text-[#67ffd8]">{stats.addableCount}</p>
              </div>
              <div>
                <p className="text-zinc-500">图片节点</p>
                <p className="mt-1 text-sm text-zinc-200">{stats.imageCount}</p>
              </div>
              <div>
                <p className="text-zinc-500">已跳过</p>
                <p className="mt-1 text-sm text-zinc-200">{stats.skippedNonImage + stats.skippedUnstable + stats.duplicateCount}</p>
              </div>
            </div>

            <div className="mt-5 space-y-2 text-xs text-zinc-500">
              {group === "all" ? <p className="text-amber-200/80">“全部”只用于查看候选，请选择人物、场景、物品、风格或其他后再添加。</p> : null}
              {stats.skippedNonImage > 0 ? <p>已跳过 {stats.skippedNonImage} 个非图片节点。</p> : null}
              {stats.skippedUnstable > 0 ? <p>部分图片缺少可保存的图片来源，已跳过 {stats.skippedUnstable} 个。</p> : null}
              {stats.duplicateCount > 0 ? <p>已存在的资产已跳过 {stats.duplicateCount} 个。</p> : null}
              {stats.imageCount === 0 ? <p>当前选区没有可添加的图片节点。</p> : null}
            </div>
          </div>
        </div>

        <footer className="flex justify-end gap-3 border-t border-white/10 px-6 py-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-white/12 px-4 py-2 text-sm text-zinc-300 transition hover:bg-white/8 hover:text-white">
            取消
          </button>
          <button
            type="button"
            disabled={!canAdd}
            onClick={onConfirm}
            className="rounded-xl bg-white px-5 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-zinc-300"
          >
            {saving ? "添加中..." : "添加"}
          </button>
        </footer>
      </section>
    </div>
  );
}

