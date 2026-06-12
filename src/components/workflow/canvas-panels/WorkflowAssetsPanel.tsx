"use client";

/* eslint-disable @next/next/no-img-element -- workflow cards render user asset thumbnails. */

import { FileText, Heart, Search, Trash2, X } from "lucide-react";
import { useState, type UIEvent } from "react";
import type { Asset } from "../asset-history-types";
import {
  getWorkflowAssetMetadata,
  workflowAssetCategories,
  type WorkflowAssetCategory,
} from "../canvas-core/workflow-asset-snapshot";
import type { WorkflowLibraryTab, WorkflowsPanelState } from "./use-workflows-panel";

type WorkflowAssetsPanelActions = {
  onTabChange: (tab: WorkflowLibraryTab) => void;
  onCategoryChange: (category: WorkflowAssetCategory) => void;
  onQueryChange: (query: string) => void;
  onApplyWorkflowAsset: (asset: Asset) => void | Promise<void>;
  onToggleFavorite: (asset: Asset) => void | Promise<void>;
  onDeleteWorkflowAsset: (asset: Asset) => void | Promise<void>;
  onLoadMore: () => void;
};

const workflowTabs: Array<{ key: WorkflowLibraryTab; label: string }> = [
  { key: "inspiration", label: "灵感库" },
  { key: "favorites", label: "我的收藏" },
  { key: "mine", label: "我的工作流" },
];

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function shouldLoadMore(event: UIEvent<HTMLElement>, isLoading: boolean, isLoadingMore: boolean, hasMore: boolean) {
  if (isLoading || isLoadingMore || !hasMore) return false;
  const target = event.currentTarget;
  return target.scrollHeight - target.scrollTop - target.clientHeight < 420;
}

function workflowCardImageUrl(asset: Asset) {
  const metadata = getWorkflowAssetMetadata(asset);
  const imageUrl = asset.thumbnailUrl ?? asset.previewUrl ?? metadata?.coverUrl;
  if (!imageUrl || imageUrl.startsWith("minflow://")) return undefined;
  return imageUrl;
}

function WorkflowPosterFallback({
  title,
  categoryLabel,
  tone = "green",
}: {
  title: string;
  categoryLabel: string;
  tone?: "green" | "slate";
}) {
  return (
    <div
      className={cx(
        "mf-workflow-poster flex h-full w-full flex-col justify-between overflow-hidden p-5",
        tone === "green"
          ? "mf-workflow-poster-green"
          : "mf-workflow-poster-slate"
      )}
    >
      <div className="mf-workflow-poster-meta flex items-center justify-between text-[11px] font-semibold uppercase">
        <span>MINFLOW</span>
        <span>{categoryLabel}</span>
      </div>
      <div>
        <div className="mf-workflow-poster-line mb-5 h-px w-16" />
        <p className="mf-workflow-poster-title text-3xl font-black leading-[1.08] [overflow-wrap:anywhere]">{title}</p>
      </div>
      <div className="grid grid-cols-5 gap-1.5">
        {Array.from({ length: 10 }, (_, index) => (
          <span
            key={index}
            className={cx(
              "h-2 rounded-full",
              index % 3 === 0 ? "mf-workflow-poster-dot-accent" : index % 3 === 1 ? "mf-workflow-poster-dot-strong" : "mf-workflow-poster-dot-soft"
            )}
          />
        ))}
      </div>
    </div>
  );
}

function WorkflowAssetCard({
  asset,
  onApply,
  onToggleFavorite,
  onDelete,
}: {
  asset: Asset;
  onApply: (asset: Asset) => void | Promise<void>;
  onToggleFavorite: (asset: Asset) => void | Promise<void>;
  onDelete: (asset: Asset) => void | Promise<void>;
}) {
  const metadata = getWorkflowAssetMetadata(asset);
  const imageUrl = workflowCardImageUrl(asset);
  const categoryLabel = metadata?.categoryLabel ?? "工作流";

  return (
    <article
      data-testid="workflow-library-card"
      className="mf-workflow-library-card group relative aspect-[3/4] min-h-[286px] overflow-hidden rounded-lg border transition"
    >
      {imageUrl ? (
        <img src={imageUrl} alt={asset.name} loading="lazy" decoding="async" className="h-full w-full object-cover" />
      ) : (
        <WorkflowPosterFallback title={asset.name} categoryLabel={categoryLabel} />
      )}

      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          void onDelete(asset);
        }}
        className="mf-workflow-card-delete absolute left-2 top-2 z-20 inline-flex h-8 w-8 items-center justify-center rounded-md text-xs shadow-[0_8px_24px_rgba(0,0,0,0.18)] backdrop-blur transition"
        aria-label="删除工作流"
        title="删除工作流"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          void onToggleFavorite(asset);
        }}
        aria-pressed={asset.isFavorite}
        className={cx(
          "mf-workflow-card-favorite absolute right-2 top-2 z-20 inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.18)] backdrop-blur transition",
          asset.isFavorite ? "mf-workflow-card-favorite-active" : ""
        )}
      >
        <Heart className={cx("h-3.5 w-3.5", asset.isFavorite ? "fill-current" : "")} />
        <span>{asset.isFavorite ? "已收藏" : "收藏"}</span>
      </button>

      <div className="mf-workflow-card-overlay absolute inset-0 z-10 hidden items-center justify-center group-hover:flex">
        <button
          type="button"
          onClick={() => void onApply(asset)}
          className="mf-workflow-card-apply rounded-lg px-5 py-2.5 text-sm font-semibold shadow-[0_14px_38px_rgba(0,0,0,0.18)] transition"
        >
          应用
        </button>
      </div>

      <div className="mf-workflow-card-footer absolute inset-x-0 bottom-0 z-20 px-3 py-2.5 backdrop-blur">
        <p className="mf-workflow-card-title truncate text-sm font-medium">{asset.name}</p>
      </div>
    </article>
  );
}

export function WorkflowAssetsPanel({
  state,
  actions,
  onClose,
}: {
  state: WorkflowsPanelState;
  actions: WorkflowAssetsPanelActions;
  onClose: () => void;
}) {
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<Asset | null>(null);
  const isEmpty = !state.isLoading && state.items.length === 0;

  return (
    <div
      data-testid="workflow-library-modal"
      className="mf-modal-panel absolute left-1/2 top-1/2 z-40 flex h-[82vh] max-h-[860px] w-[88vw] max-w-[1320px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#191a1c]/97 text-zinc-200 shadow-[0_34px_110px_rgba(0,0,0,0.62)] backdrop-blur-xl"
    >
      <header className="border-b border-white/10 px-5 py-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            {workflowTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => actions.onTabChange(tab.key)}
                className={cx(
                  "h-9 rounded-lg px-4 text-sm font-semibold transition",
                  state.activeTab === tab.key
                    ? "bg-white/10 text-white ring-1 ring-white/12"
                    : "text-zinc-500 hover:bg-white/6 hover:text-zinc-200"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <label className="flex h-9 w-[220px] items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 text-zinc-500 transition focus-within:border-[#35e9c5]/50">
              <Search className="h-4 w-4" />
              <input
                value={state.query}
                onChange={(event) => actions.onQueryChange(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
                placeholder="搜索"
              />
            </label>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-zinc-500 hover:bg-white/8 hover:text-white"
              aria-label="关闭工作流"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {workflowAssetCategories.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => actions.onCategoryChange(option.key)}
              className={cx(
                "h-8 rounded-lg border px-3 text-sm font-medium transition",
                state.category === option.key
                  ? "border-[#00d7aa]/40 bg-[#00d7aa]/18 text-[#35e9c5]"
                  : "border-white/10 bg-black/12 text-zinc-400 hover:border-white/18 hover:text-white"
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </header>

      <main
        className="min-h-0 flex-1 overflow-y-auto px-5 py-5"
        onScroll={(event) => {
          if (shouldLoadMore(event, state.isLoading, state.isLoadingMore, state.hasMore)) actions.onLoadMore();
        }}
      >
        {state.isLoading ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="aspect-[3/4] min-h-[286px] animate-pulse rounded-lg bg-white/8" />
            ))}
          </div>
        ) : state.error && state.items.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-red-200">{state.error}</div>
        ) : isEmpty ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-zinc-500">
            <FileText className="h-8 w-8" />
            <p className="text-sm">暂无工作流</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
            {state.items.map((asset) => (
              <WorkflowAssetCard
                key={asset.id}
                asset={asset}
                onApply={actions.onApplyWorkflowAsset}
                onToggleFavorite={actions.onToggleFavorite}
                onDelete={setPendingDeleteAsset}
              />
            ))}
          </div>
        )}

        {state.isLoadingMore ? <div className="py-5 text-center text-sm text-zinc-500">加载中...</div> : null}
      </main>
      {pendingDeleteAsset ? (
        <div className="absolute inset-0 z-[90] flex items-center justify-center bg-black/42 backdrop-blur-[1px]">
          <div className="mf-modal-panel w-[344px] rounded-xl border border-white/12 bg-[#2a2a2b] p-5 text-zinc-100 shadow-[0_22px_80px_rgba(0,0,0,0.6)]">
            <h3 className="text-sm font-semibold text-white">删除工作流</h3>
            <p className="mt-4 text-sm leading-6 text-zinc-400">确认删除“{pendingDeleteAsset.name}”吗？删除后不会影响已经放到画布上的节点。</p>
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => setPendingDeleteAsset(null)} className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-zinc-100 hover:bg-white/15">
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  void actions.onDeleteWorkflowAsset(pendingDeleteAsset);
                  setPendingDeleteAsset(null);
                }}
                className="rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-400"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
