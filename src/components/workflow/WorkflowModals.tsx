"use client";

/* eslint-disable @next/next/no-img-element -- previews render data/blob URLs from local assets. */

import {
  ArrowUpDown,
  Check,
  Copy,
  Download,
  FileText,
  FolderOpen,
  ImageIcon,
  Music,
  Minus,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Upload,
  Video,
  X,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type UIEvent, type WheelEvent as ReactWheelEvent } from "react";
import { createPortal } from "react-dom";
import type { Asset, AssetCategory, HistoryCounts, HistoryItem, HistoryMediaType } from "./asset-history-types";
import type { WorkflowAssetCategory } from "./canvas-core/workflow-asset-snapshot";
import { WorkflowAssetsPanel } from "./canvas-panels/WorkflowAssetsPanel";
import type { WorkflowLibraryTab, WorkflowsPanelState } from "./canvas-panels/use-workflows-panel";
import { canUseDesktopAssetStorage, saveDesktopImageToDownloads } from "./desktop-asset-storage";
import type { WorkflowModal } from "./workflow-types";

type AssetState = {
  items: Asset[];
  category: AssetCategory;
  query: string;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error?: string | null;
};

type AssetActions = {
  onCategoryChange: (category: AssetCategory) => void;
  onQueryChange: (query: string) => void;
  onUse: (asset: Asset) => void;
  onDelete: (asset: Asset) => void;
  onUpload: (file: File) => Promise<void> | void;
  onDragStart: (asset: Asset, event: DragEvent<HTMLElement>) => void;
  onLoadMore: () => void;
};

type HistoryState = {
  items: HistoryItem[];
  counts: HistoryCounts;
  activeMediaType: HistoryMediaType;
  zoom: number;
  sort: "desc" | "asc";
  batchMode: boolean;
  selectedIds: string[];
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error?: string | null;
};

type HistoryActions = {
  onMediaTypeChange: (mediaType: HistoryMediaType) => void;
  onZoomChange: (zoom: number) => void;
  onSortChange: (sort: "desc" | "asc") => void;
  onToggleBatchMode: () => void;
  onSelectAll: () => void;
  onInvertSelected: () => void;
  onToggleSelected: (id: string) => void;
  onClearSelected: () => void;
  onUse: (item: HistoryItem) => void;
  onDelete: (item: HistoryItem) => void;
  onBatchDelete: () => void;
  onBatchDownload: () => void;
  onSaveToAsset: (item: HistoryItem) => Promise<void> | void;
  onBatchSaveToAssets: () => Promise<void> | void;
  onLoadMore: () => void;
};

type WorkflowModalsProps = {
  activeModal: WorkflowModal;
  onClose: () => void;
  assetState: AssetState;
  assetActions: AssetActions;
  historyState: HistoryState;
  historyActions: HistoryActions;
  workflowActions?: {
    workflowState: WorkflowsPanelState;
    onWorkflowTabChange: (tab: WorkflowLibraryTab) => void;
    onWorkflowCategoryChange: (category: WorkflowAssetCategory) => void;
    onWorkflowQueryChange: (query: string) => void;
    onApplyWorkflowAsset: (asset: Asset) => void | Promise<void>;
    onToggleWorkflowFavorite: (asset: Asset) => void | Promise<void>;
    onDeleteWorkflowAsset: (asset: Asset) => void | Promise<void>;
    onLoadMoreWorkflows: () => void;
  };
};

const categories: Array<{ key: AssetCategory; label: string }> = [
  { key: "all", label: "全部" },
  { key: "person", label: "人物" },
  { key: "scene", label: "场景" },
  { key: "object", label: "物品" },
  { key: "style", label: "风格" },
  { key: "animal", label: "动物" },
  { key: "other", label: "其他" },
];

const zoomLevels = [75, 100, 125, 150, 175, 200];
const IMAGE_VIEWER_MAX_ZOOM = 8;

const mediaLabels: Record<HistoryMediaType, string> = {
  image: "图片历史",
  video: "视频历史",
  audio: "音频历史",
};

const assetMediaLabel: Record<Asset["mediaType"], string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
  text: "文本",
  workflow: "工作流",
  node_group: "节点组",
  other: "文件",
};

const assetSourceLabel: Record<Asset["source"], string> = {
  upload: "上传",
  generated: "生成",
  saved_from_history: "历史保存",
  saved_from_canvas: "画布保存",
  imported: "导入",
  duplicated: "复制",
};

const historyStatusLabel: Record<HistoryItem["status"], string> = {
  queued: "排队中",
  running: "生成中",
  success: "已完成",
  failed: "失败",
  cancelled: "已取消",
};

const historySourceLabel: Record<HistoryItem["source"], string> = {
  text_to_image: "文生图",
  image_to_image: "图生图",
  image_to_video: "图生视频",
  text_to_video: "文生视频",
  text_to_audio: "文生音频",
  audio_generation: "音频生成",
  manual_upload: "手动上传",
  canvas_import: "画布导入",
};

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date(value))
    .replace(/\//g, "-");
}

function formatTime(value?: string | null) {
  if (!value) return "暂无";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatDuration(durationMs?: number) {
  if (!durationMs) return "";
  const total = Math.round(durationMs / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function formatDimensions(width?: number, height?: number) {
  return width && height ? `${width} × ${height}` : "暂无";
}

export function WorkflowImageLightbox({
  testId,
  imageUrl,
  title,
  width,
  height,
  onClose,
  children,
}: {
  testId: string;
  imageUrl?: string | null;
  title: string;
  width?: number;
  height?: number;
  onClose: () => void;
  children?: ReactNode;
}) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; startOffsetX: number; startOffsetY: number } | null>(null);
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const [view, setView] = useState({ scale: 1, offsetX: 0, offsetY: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const clampOffset = useCallback((offsetX: number, offsetY: number, scale: number) => {
    const viewport = viewportRef.current;
    if (!viewport || !imageSize) return { offsetX, offsetY };

    const maxOffsetX = Math.max(0, (imageSize.width * scale - viewport.clientWidth) / 2);
    const maxOffsetY = Math.max(0, (imageSize.height * scale - viewport.clientHeight) / 2);
    return {
      offsetX: Math.min(maxOffsetX, Math.max(-maxOffsetX, offsetX)),
      offsetY: Math.min(maxOffsetY, Math.max(-maxOffsetY, offsetY)),
    };
  }, [imageSize]);

  const fitImageToViewport = useCallback((size?: { width: number; height: number }) => {
    const nextSize = size ?? imageSize;
    const viewport = viewportRef.current;
    if (!viewport || !nextSize?.width || !nextSize.height) return;

    const scale = Math.min(1, viewport.clientWidth / nextSize.width, viewport.clientHeight / nextSize.height);
    setView({ scale, offsetX: 0, offsetY: 0 });
  }, [imageSize]);

  useEffect(() => {
    if (!imageSize) return;

    const handleResize = () => fitImageToViewport();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(handleResize);
    if (observer && viewportRef.current) observer.observe(viewportRef.current);
    return () => observer?.disconnect();
  }, [fitImageToViewport, imageSize]);

  const handleImageLoad = useCallback((event: React.SyntheticEvent<HTMLImageElement>) => {
    const image = event.currentTarget;
    const nextSize = {
      width: image.naturalWidth || width || 1,
      height: image.naturalHeight || height || 1,
    };
    setImageSize(nextSize);
    fitImageToViewport(nextSize);
  }, [fitImageToViewport, height, width]);

  const handleWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!imageSize) return;

    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const cursorX = event.clientX - rect.left - rect.width / 2;
    const cursorY = event.clientY - rect.top - rect.height / 2;
    const zoomFactor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    const fitScale = Math.min(1, viewport.clientWidth / imageSize.width, viewport.clientHeight / imageSize.height);

    setView((current) => {
      const nextScale = Math.min(IMAGE_VIEWER_MAX_ZOOM, Math.max(fitScale, current.scale * zoomFactor));
      const ratio = nextScale / current.scale;
      const nextOffsetX = cursorX - (cursorX - current.offsetX) * ratio;
      const nextOffsetY = cursorY - (cursorY - current.offsetY) * ratio;
      const clamped = clampOffset(nextOffsetX, nextOffsetY, nextScale);
      return { scale: nextScale, ...clamped };
    });
  }, [clampOffset, imageSize]);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !imageSize) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffsetX: view.offsetX,
      startOffsetY: view.offsetY,
    };
    setIsDragging(true);
  }, [imageSize, view.offsetX, view.offsetY]);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = clampOffset(drag.startOffsetX + event.clientX - drag.startX, drag.startOffsetY + event.clientY - drag.startY, view.scale);
    setView((current) => ({ ...current, ...next }));
  }, [clampOffset, view.scale]);

  const endPointerDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    dragRef.current = null;
    setIsDragging(false);
  }, []);

  const lightbox = (
    <div
      data-testid={testId}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/76 px-6 py-5 backdrop-blur-md"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute right-8 top-8 z-20 rounded-lg p-2 text-zinc-400 transition hover:bg-white/8 hover:text-white"
        aria-label="关闭预览"
      >
        <X className="h-5 w-5" />
      </button>

      <div className="inline-flex max-h-full max-w-[92vw] flex-col items-center" onClick={(event) => event.stopPropagation()}>
        <div className="mb-2 self-stretch text-left text-xs font-medium text-zinc-400">{formatDimensions(width, height)}</div>
        {imageUrl ? (
          <div
            ref={viewportRef}
            className={`relative flex h-[min(78dvh,900px)] w-[min(92vw,1400px)] min-h-[240px] min-w-[240px] items-center justify-center overflow-hidden rounded-sm bg-black/12 touch-none ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
            title="滚轮缩放，按住鼠标左键拖动查看"
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endPointerDrag}
            onPointerCancel={endPointerDrag}
          >
            <img
              src={imageUrl}
              alt={title}
              decoding="async"
              draggable={false}
              onLoad={handleImageLoad}
              className="pointer-events-none block max-w-none rounded-sm object-contain shadow-[0_22px_90px_rgba(0,0,0,0.55)] select-none"
              style={{
                width: imageSize ? `${imageSize.width}px` : undefined,
                height: imageSize ? `${imageSize.height}px` : undefined,
                transform: `translate3d(${view.offsetX}px, ${view.offsetY}px, 0) scale(${view.scale})`,
                transformOrigin: "center center",
              }}
            />
          </div>
        ) : (
          <div className="flex h-[52vh] w-[52vw] items-center justify-center rounded-xl bg-white/6 text-sm text-zinc-500">暂无图片</div>
        )}

        {children}
      </div>
    </div>
  );

  return typeof document === "undefined" ? null : createPortal(lightbox, document.body);
}

function formatFileSize(sizeBytes?: number) {
  if (!sizeBytes) return "暂无";
  if (sizeBytes < 1024 * 1024) return `${Math.round(sizeBytes / 1024)} KB`;
  return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`;
}

function safeMetadataText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function groupHistoryByDate(items: HistoryItem[]) {
  return items.reduce<Array<{ date: string; items: HistoryItem[] }>>((groups, item) => {
    const date = formatDate(item.createdAt);
    const group = groups.find((entry) => entry.date === date);
    if (group) {
      group.items.push(item);
    } else {
      groups.push({ date, items: [item] });
    }
    return groups;
  }, []);
}

function shouldLoadMore(event: UIEvent<HTMLElement>, isLoading: boolean, isLoadingMore: boolean, hasMore: boolean) {
  if (isLoading || isLoadingMore || !hasMore) return false;
  const target = event.currentTarget;
  return target.scrollHeight - target.scrollTop - target.clientHeight < 420;
}

function assetCardImageUrl(asset: Asset) {
  return asset.thumbnailUrl ?? asset.previewUrl ?? asset.url;
}

function historyCardImageUrl(item: HistoryItem) {
  return item.thumbnailUrl ?? item.previewUrl ?? item.url;
}

function AssetThumb({ asset, className }: { asset: Asset; className?: string }) {
  const imageUrl = assetCardImageUrl(asset);

  if (asset.mediaType === "image") {
    return <img src={imageUrl} alt={asset.name} loading="lazy" decoding="async" className={cx("h-full w-full object-contain", className)} />;
  }

  if (asset.mediaType === "video" && imageUrl) {
    return <img src={imageUrl} alt={asset.name} loading="lazy" decoding="async" className={cx("h-full w-full object-cover", className)} />;
  }

  return (
    <div className={cx("flex h-full w-full items-center justify-center bg-[#f5f5f3] text-zinc-500", className)}>
      {asset.mediaType === "video" ? <Video className="h-10 w-10" /> : asset.mediaType === "audio" ? <Music className="h-10 w-10" /> : <FileText className="h-10 w-10" />}
    </div>
  );
}

function HistoryThumb({ item, className }: { item: HistoryItem; className?: string }) {
  const imageUrl = historyCardImageUrl(item);

  if (item.mediaType === "image" && imageUrl) {
    return <img src={imageUrl} alt={item.title} loading="lazy" decoding="async" className={cx("h-full w-full object-cover", className)} />;
  }

  if (item.mediaType === "video" && imageUrl) {
    return <img src={imageUrl} alt={item.title} loading="lazy" decoding="async" className={cx("h-full w-full object-cover", className)} />;
  }

  return (
    <div className={cx("flex h-full w-full items-center justify-center bg-[#f1ede3] text-stone-500", className)}>
      {item.mediaType === "video" ? <Video className="h-9 w-9" /> : item.mediaType === "audio" ? <Music className="h-9 w-9" /> : <ImageIcon className="h-9 w-9" />}
    </div>
  );
}

function MediaPreview({
  mediaType,
  url,
  thumbnailUrl,
  title,
  className,
}: {
  mediaType: "image" | "video" | "audio" | Asset["mediaType"];
  url?: string;
  thumbnailUrl?: string;
  title: string;
  className?: string;
}) {
  if (mediaType === "image" && url) {
    return <img src={url} alt={title} decoding="async" className={cx("max-h-full max-w-full rounded-xl object-contain", className)} />;
  }

  if (mediaType === "video" && url) {
    return <video src={url} poster={thumbnailUrl} controls className={cx("max-h-full max-w-full rounded-xl bg-black", className)} />;
  }

  if (mediaType === "audio" && url) {
    return (
      <div className={cx("flex w-full max-w-[520px] flex-col items-center justify-center gap-5 rounded-xl bg-[#17181a] p-8", className)}>
        <Music className="h-16 w-16 text-[#52ffd5]" />
        <audio src={url} controls className="w-full" />
      </div>
    );
  }

  return (
    <div className={cx("flex h-[320px] w-[320px] flex-col items-center justify-center gap-3 rounded-xl bg-[#17181a] text-zinc-500", className)}>
      {mediaType === "video" ? <Video className="h-14 w-14" /> : mediaType === "audio" ? <Music className="h-14 w-14" /> : <ImageIcon className="h-14 w-14" />}
      <span className="text-sm">{url ? "暂无预览" : "结果生成中"}</span>
    </div>
  );
}

function ConfirmDeleteDialog({
  title,
  description,
  confirmLabel = "删除",
  onCancel,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="absolute inset-0 z-[90] flex items-center justify-center bg-black/58 backdrop-blur-[1px]">
      <div className="mf-modal-panel w-[344px] rounded-xl border border-white/12 bg-[#2a2a2b] p-5 text-zinc-100 shadow-[0_22px_80px_rgba(0,0,0,0.6)]">
        <h3 className="text-sm font-semibold text-white">{title}</h3>
        <p className="mt-4 text-sm leading-6 text-zinc-400">{description}</p>
        <div className="mt-5 flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-zinc-100 hover:bg-white/15">
            取消
          </button>
          <button type="button" onClick={onConfirm} className="rounded-lg bg-[#16c7ee] px-4 py-2 text-sm font-semibold text-white hover:bg-[#20d4fb]">
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function AssetPreview({
  asset,
  onClose,
  onUse,
  onDelete,
}: {
  asset: Asset | null;
  onClose: () => void;
  onUse: (asset: Asset) => void;
  onDelete: (asset: Asset) => void;
}) {
  const [downloadState, setDownloadState] = useState<{
    status: "idle" | "saving" | "saved" | "error";
    message?: string;
    filePath?: string;
  }>({ status: "idle" });

  if (!asset) return null;

  const downloadAssetImage = async () => {
    if (downloadState.status === "saving") return;

    setDownloadState({ status: "saving", message: "正在保存..." });

    try {
      if (canUseDesktopAssetStorage()) {
        const payload = await saveDesktopImageToDownloads({
          mediaRef: asset.mediaRef,
          imageUrl: asset.url,
          fileName: asset.name,
          mimeType: asset.mimeType,
        });
        setDownloadState({
          status: "saved",
          message: "已保存到",
          filePath: payload.filePath,
        });
        return;
      }

      const response = await fetch(`/api/assets/${encodeURIComponent(asset.id)}/download`, { method: "POST" });
      const payload = (await response.json().catch(() => null)) as { error?: string; filePath?: string } | null;

      if (!response.ok || !payload?.filePath) {
        throw new Error(payload?.error || "保存失败");
      }

      setDownloadState({
        status: "saved",
        message: "已保存到",
        filePath: payload.filePath,
      });
    } catch (error) {
      setDownloadState({
        status: "error",
        message: error instanceof Error ? error.message : "保存失败",
      });
    }
  };

  if (asset.mediaType === "image") {
    const lightbox = (
      <div
        data-testid="workflow-asset-preview"
        className="fixed inset-0 z-[120] flex items-center justify-center bg-black/76 px-6 py-5 backdrop-blur-md"
        onClick={onClose}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-8 top-8 z-20 rounded-lg p-2 text-zinc-400 transition hover:bg-white/8 hover:text-white"
          aria-label="关闭预览"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="inline-flex max-h-full max-w-[92vw] flex-col items-center" onClick={(event) => event.stopPropagation()}>
          <div className="mb-2 self-stretch text-left text-xs font-medium text-zinc-400">{formatDimensions(asset.width, asset.height)}</div>
          {asset.url ? (
            <img
              src={asset.url}
              alt={asset.name}
              decoding="async"
              className="block max-h-[calc(100dvh-158px)] max-w-[92vw] rounded-sm object-contain shadow-[0_22px_90px_rgba(0,0,0,0.55)]"
            />
          ) : (
            <div className="flex h-[52vh] w-[52vw] items-center justify-center rounded-xl bg-white/6 text-sm text-zinc-500">暂无图片</div>
          )}

          <div className="mt-3 flex min-h-9 items-center justify-center gap-3">
            <button
              type="button"
              disabled={downloadState.status === "saving"}
              onClick={() => void downloadAssetImage()}
              className="inline-flex h-8 items-center gap-2 rounded-lg bg-white/12 px-4 text-sm font-semibold text-zinc-100 transition hover:bg-white/18 disabled:cursor-not-allowed disabled:text-zinc-500"
            >
              <Download className="h-4 w-4" />
              {downloadState.status === "saving" ? "保存中..." : "下载"}
            </button>
          </div>

          {downloadState.message ? (
            <div
              className={cx(
                "mt-2 max-w-[72vw] text-center text-xs",
                downloadState.status === "error" ? "text-red-200" : downloadState.status === "saved" ? "text-zinc-400" : "text-zinc-500"
              )}
            >
              {downloadState.filePath ? `${downloadState.message} ${downloadState.filePath}` : downloadState.message}
            </div>
          ) : null}
        </div>
      </div>
    );

    return typeof document === "undefined" ? null : createPortal(lightbox, document.body);
  }

  const prompt = safeMetadataText(asset.metadata?.prompt);
  const modelName = safeMetadataText(asset.metadata?.modelName);
  const canUse = false;

  return (
    <div data-testid="workflow-asset-preview" className="absolute inset-0 z-[70] flex items-center justify-center bg-black/62 p-4 backdrop-blur-sm">
      <div className="mf-modal-panel grid h-[calc(100dvh-32px)] max-h-[760px] w-[880px] max-w-full grid-cols-[minmax(0,1fr)_260px] overflow-hidden rounded-2xl border border-white/12 bg-[#202123] text-zinc-100 shadow-[0_32px_110px_rgba(0,0,0,0.62)]">
        <div className="flex min-h-0 items-center justify-center bg-[#111214] p-8">
          <MediaPreview mediaType={asset.mediaType} url={asset.url} thumbnailUrl={asset.thumbnailUrl} title={asset.name} />
        </div>
        <aside className="min-h-0 overflow-y-auto border-l border-white/10 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs text-zinc-500">资产详情</p>
              <h3 className="mt-2 text-lg font-semibold leading-snug">{asset.name}</h3>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 hover:bg-white/8 hover:text-white" aria-label="关闭预览">
              <X className="h-5 w-5" />
            </button>
          </div>
          <dl className="mt-6 space-y-4 text-sm">
            <div>
              <dt className="text-zinc-500">类型</dt>
              <dd className="mt-1">{assetMediaLabel[asset.mediaType]}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">来源</dt>
              <dd className="mt-1">{assetSourceLabel[asset.source]}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">分类</dt>
              <dd className="mt-1">{categories.find((item) => item.key === asset.category)?.label ?? "其他"}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">尺寸</dt>
              <dd className="mt-1">{formatDimensions(asset.width, asset.height)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">大小</dt>
              <dd className="mt-1">{formatFileSize(asset.sizeBytes)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">使用次数</dt>
              <dd className="mt-1">{asset.usedCount}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">创建时间</dt>
              <dd className="mt-1">{formatTime(asset.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">标签</dt>
              <dd className="mt-2 flex flex-wrap gap-2">
                {asset.tags.length ? asset.tags.map((tag) => <span key={tag} className="rounded-full bg-white/8 px-2 py-1 text-xs text-zinc-300">{tag}</span>) : "暂无"}
              </dd>
            </div>
            {prompt ? (
              <div>
                <dt className="text-zinc-500">Prompt</dt>
                <dd className="mt-1 max-h-28 overflow-y-auto rounded-lg bg-black/18 p-2 text-zinc-200">{prompt}</dd>
              </div>
            ) : null}
            {modelName ? (
              <div>
                <dt className="text-zinc-500">模型</dt>
                <dd className="mt-1">{modelName}</dd>
              </div>
            ) : null}
          </dl>
          <div className="mt-7 grid gap-2">
            <button type="button" disabled={!canUse} onClick={() => onUse(asset)} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-zinc-300">
              {canUse ? "使用" : "节点接入后可使用"}
            </button>
            <a href={asset.url} download={asset.name} className="rounded-xl border border-white/12 px-4 py-2.5 text-center text-sm text-zinc-300 hover:bg-white/8">
              下载
            </a>
            <button type="button" onClick={() => onDelete(asset)} className="rounded-xl border border-red-400/30 px-4 py-2.5 text-sm text-red-200 hover:bg-red-500/12">
              删除
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

function HistoryPreview({
  item,
  onClose,
  onUse,
  onDelete,
  onSaveToAsset,
}: {
  item: HistoryItem | null;
  onClose: () => void;
  onUse: (item: HistoryItem) => void;
  onDelete: (item: HistoryItem) => void;
  onSaveToAsset: (item: HistoryItem) => Promise<void> | void;
}) {
  const [saving, setSaving] = useState(false);
  const [downloadState, setDownloadState] = useState<{
    status: "idle" | "saving" | "saved" | "error";
    message?: string;
    filePath?: string;
  }>({ status: "idle" });

  if (!item) return null;

  const downloadHistoryImage = async () => {
    if (downloadState.status === "saving") return;

    setDownloadState({ status: "saving", message: "正在保存..." });

    try {
      if (canUseDesktopAssetStorage()) {
        const payload = await saveDesktopImageToDownloads({
          mediaRef: item.mediaRef,
          imageUrl: item.url,
          fileName: item.title,
          mimeType: item.mimeType,
        });
        setDownloadState({
          status: "saved",
          message: "已保存到",
          filePath: payload.filePath,
        });
        return;
      }

      const response = await fetch(`/api/history/${encodeURIComponent(item.id)}/download`, { method: "POST" });
      const payload = (await response.json().catch(() => null)) as { error?: string; filePath?: string } | null;

      if (!response.ok || !payload?.filePath) {
        throw new Error(payload?.error || "保存失败");
      }

      setDownloadState({
        status: "saved",
        message: "已保存到",
        filePath: payload.filePath,
      });
    } catch (error) {
      setDownloadState({
        status: "error",
        message: error instanceof Error ? error.message : "保存失败",
      });
    }
  };

  if (item.mediaType === "image") {
    const canDownload = item.status === "success" && Boolean(item.url);

    const lightbox = (
      <div
        data-testid="workflow-history-preview"
        className="fixed inset-0 z-[120] flex items-center justify-center bg-black/76 px-6 py-5 backdrop-blur-md"
        onClick={onClose}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-8 top-8 z-20 rounded-lg p-2 text-zinc-400 transition hover:bg-white/8 hover:text-white"
          aria-label="关闭预览"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="inline-flex max-h-full max-w-[92vw] flex-col items-center" onClick={(event) => event.stopPropagation()}>
          <div className="mb-2 self-stretch text-left text-xs font-medium text-zinc-400">{formatDimensions(item.width, item.height)}</div>
          {item.url ? (
            <img
              src={item.url}
              alt={item.title}
              decoding="async"
              className="block max-h-[calc(100dvh-158px)] max-w-[92vw] rounded-sm object-contain shadow-[0_22px_90px_rgba(0,0,0,0.55)]"
            />
          ) : (
            <div className="flex h-[52vh] w-[52vw] items-center justify-center rounded-xl bg-white/6 text-sm text-zinc-500">暂无图片</div>
          )}

          <div className="mt-3 flex min-h-9 items-center justify-center gap-3">
            <button
              type="button"
              disabled={!canDownload || downloadState.status === "saving"}
              onClick={() => void downloadHistoryImage()}
              className="inline-flex h-8 items-center gap-2 rounded-lg bg-white/12 px-4 text-sm font-semibold text-zinc-100 transition hover:bg-white/18 disabled:cursor-not-allowed disabled:text-zinc-500"
            >
              <Download className="h-4 w-4" />
              {downloadState.status === "saving" ? "保存中..." : "下载"}
            </button>
          </div>

          {downloadState.message ? (
            <div
              className={cx(
                "mt-2 max-w-[72vw] text-center text-xs",
                downloadState.status === "error" ? "text-red-200" : downloadState.status === "saved" ? "text-zinc-400" : "text-zinc-500"
              )}
            >
              {downloadState.filePath ? `${downloadState.message} ${downloadState.filePath}` : downloadState.message}
            </div>
          ) : null}
        </div>
      </div>
    );

    return typeof document === "undefined" ? null : createPortal(lightbox, document.body);
  }

  const canUse = false;

  return (
    <div data-testid="workflow-history-preview" className="absolute inset-0 z-[70] flex items-center justify-center bg-black/62 p-4 backdrop-blur-sm">
      <div className="mf-modal-panel grid h-[calc(100dvh-32px)] max-h-[760px] w-[920px] max-w-full grid-cols-[minmax(0,1fr)_300px] overflow-hidden rounded-2xl border border-white/12 bg-[#202123] text-zinc-100 shadow-[0_32px_110px_rgba(0,0,0,0.62)]">
        <div className="flex min-h-0 items-center justify-center bg-[#111214] p-8">
          <MediaPreview mediaType={item.mediaType} url={item.url} thumbnailUrl={item.thumbnailUrl} title={item.title} />
        </div>
        <aside className="min-h-0 overflow-y-auto border-l border-white/10 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs text-zinc-500">历史详情</p>
              <h3 className="mt-2 text-lg font-semibold leading-snug">{item.title}</h3>
            </div>
            <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 hover:bg-white/8 hover:text-white" aria-label="关闭预览">
              <X className="h-5 w-5" />
            </button>
          </div>
          <dl className="mt-6 space-y-4 text-sm">
            <div>
              <dt className="text-zinc-500">状态</dt>
              <dd className={cx("mt-1", item.status === "failed" ? "text-red-200" : item.status === "success" ? "text-[#baff75]" : "text-zinc-200")}>{historyStatusLabel[item.status]}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">来源</dt>
              <dd className="mt-1">{historySourceLabel[item.source]}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Prompt</dt>
              <dd className="mt-1 max-h-32 overflow-y-auto rounded-lg bg-black/18 p-2 text-zinc-200">{item.prompt || "暂无"}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">模型</dt>
              <dd className="mt-1">{item.modelName || "暂无"}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">生成时间</dt>
              <dd className="mt-1">{formatTime(item.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">尺寸 / 时长</dt>
              <dd className="mt-1">
                {item.mediaType === "audio" ? formatDuration(item.durationMs) || "暂无" : formatDimensions(item.width, item.height)}
              </dd>
            </div>
            {item.runId ? (
              <div>
                <dt className="text-zinc-500">Run ID</dt>
                <dd className="mt-1 break-all text-xs text-zinc-400">{item.runId}</dd>
              </div>
            ) : null}
            {item.errorMessage ? (
              <div>
                <dt className="text-red-300">错误信息</dt>
                <dd className="mt-1 max-h-24 overflow-y-auto rounded-lg bg-red-950/24 p-2 text-red-100">{item.errorMessage}</dd>
              </div>
            ) : null}
          </dl>
          <div className="mt-7 grid gap-2">
            <button type="button" disabled={!canUse} onClick={() => onUse(item)} className="rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-zinc-300">
              节点接入后可使用
            </button>
            <button
              type="button"
              disabled={saving || item.isSavedToAsset || !item.url || item.status !== "success"}
              onClick={async () => {
                setSaving(true);
                await onSaveToAsset(item);
                setSaving(false);
              }}
              className="rounded-xl border border-white/12 px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-500"
            >
              {item.isSavedToAsset ? "已保存到资产" : saving ? "保存中..." : "保存到资产"}
            </button>
            <button type="button" onClick={() => navigator.clipboard?.writeText(item.prompt ?? "")} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/8">
              <Copy className="h-4 w-4" />
              复制 Prompt
            </button>
            {item.url ? (
              <a href={item.url} download={item.title} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 px-4 py-2.5 text-center text-sm text-zinc-300 hover:bg-white/8">
                <Download className="h-4 w-4" />
                下载
              </a>
            ) : null}
            <button type="button" onClick={() => onDelete(item)} className="rounded-xl border border-red-400/30 px-4 py-2.5 text-sm text-red-200 hover:bg-red-500/12">
              删除
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}

function AssetLibraryDialog({
  state,
  actions,
  onClose,
}: {
  state: AssetState;
  actions: AssetActions;
  onClose: () => void;
}) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [previewAsset, setPreviewAsset] = useState<Asset | null>(null);
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<Asset | null>(null);
  const isEmpty = !state.isLoading && state.items.length === 0 && !state.query;
  const isSearchEmpty = !state.isLoading && state.items.length === 0 && Boolean(state.query);

  return (
    <div
      data-testid="workflow-assets-modal"
      className="mf-modal-panel absolute left-1/2 top-1/2 z-40 h-[72vh] max-h-[760px] w-[72vw] max-w-[1120px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-white/10 bg-[#191a1c]/97 text-zinc-200 shadow-[0_34px_110px_rgba(0,0,0,0.62)] backdrop-blur-xl"
    >
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,video/*,audio/*,.txt,.md,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void actions.onUpload(file);
          event.currentTarget.value = "";
        }}
      />
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <button type="button" className="rounded-md border border-white/12 bg-white/8 px-4 py-1.5 text-sm font-semibold text-white">
              我的资产
            </button>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/7 px-4 py-2 text-sm text-zinc-300 hover:bg-white/12 hover:text-white"
            >
              <Upload className="h-4 w-4" />
              上传素材
            </button>
            <label className="flex h-10 w-[280px] items-center gap-2 rounded-full border border-white/18 bg-black/14 px-4 text-sm text-zinc-500 focus-within:border-white/30">
              <Search className="h-4 w-4" />
              <input
                value={state.query}
                onChange={(event) => actions.onQueryChange(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-zinc-200 outline-none placeholder:text-zinc-500"
                placeholder="搜索我的资产"
              />
              {state.query ? (
                <button type="button" onClick={() => actions.onQueryChange("")} className="text-zinc-500 hover:text-white" aria-label="清空搜索">
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </label>
            <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 hover:bg-white/8 hover:text-white" aria-label="关闭资产库">
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="flex gap-3 px-5 pb-4">
          {categories.map((category) => (
            <button
              type="button"
              key={category.key}
              onClick={() => actions.onCategoryChange(category.key)}
              className={cx(
                "rounded-lg border px-4 py-2 text-sm font-medium transition",
                state.category === category.key
                  ? "border-[#00d7aa]/35 bg-[#00d7aa]/18 text-[#35e9c5]"
                  : "border-white/10 bg-black/10 text-zinc-400 hover:border-white/18 hover:text-white"
              )}
            >
              {category.label}
            </button>
          ))}
        </div>

        <main
          data-testid="workflow-assets-scroll"
          className="min-h-0 flex-1 overflow-y-auto px-2 pb-6"
          onScroll={(event) => {
            if (shouldLoadMore(event, state.isLoading, state.isLoadingMore, state.hasMore)) actions.onLoadMore();
          }}
        >
          {state.isLoading ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-3 px-1">
              {Array.from({ length: 14 }, (_, index) => (
                <div key={index} className="h-[236px] animate-pulse rounded-xl bg-white/8" />
              ))}
            </div>
          ) : state.error && state.items.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-red-200">{state.error}</div>
          ) : isEmpty || isSearchEmpty ? (
            <div className="flex h-full min-h-[520px] flex-col items-center justify-center text-center">
              <FolderOpen className="h-16 w-16 text-zinc-500" strokeWidth={1.8} />
              <p className="mt-5 text-xl font-semibold text-white">{isSearchEmpty ? "未找到相关资产" : "暂无内容"}</p>
              <button
                type="button"
                onClick={isSearchEmpty ? () => actions.onQueryChange("") : () => uploadInputRef.current?.click()}
                className="mt-5 rounded-full border border-white/14 px-5 py-2 text-sm text-zinc-300 hover:bg-white/8"
              >
                {isSearchEmpty ? "清空搜索" : "上传素材"}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-x-3 gap-y-4">
              {state.items.map((asset) => (
                <article
                  key={asset.id}
                  data-testid="workflow-asset-card"
                  draggable
                  onDragStart={(event) => actions.onDragStart(asset, event)}
                  className="group overflow-hidden rounded-xl bg-[#242527] text-zinc-300"
                >
                  <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-white">
                    <AssetThumb asset={asset} />
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-black/58 px-2 py-1 text-[11px] text-white/90">
                      <ImageIcon className="h-3 w-3" />
                      {assetMediaLabel[asset.mediaType]}
                    </span>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setPendingDeleteAsset(asset);
                      }}
                      className="absolute right-2 top-2 z-20 rounded-md bg-black/55 p-1.5 text-white/85 opacity-0 transition hover:bg-red-500 focus:opacity-100 group-hover:opacity-100"
                      aria-label="删除资产"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className="absolute right-10 top-2 z-20 rounded-md bg-black/55 p-1.5 text-white/85 opacity-0 transition hover:bg-white/18 focus:opacity-100 group-hover:opacity-100"
                      aria-label="更多"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                    <div className="absolute inset-0 z-10 hidden items-center justify-center gap-3 bg-black/45 group-hover:flex">
                      <button
                        type="button"
                        data-testid="workflow-asset-preview-trigger"
                        onClick={() => setPreviewAsset(asset)}
                        className="rounded-full bg-white px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-zinc-200"
                      >
                        查看
                      </button>
                      <button
                        type="button"
                        disabled={asset.mediaType !== "image"}
                        onClick={() => actions.onUse(asset)}
                        className="rounded-full bg-black/65 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/22 hover:bg-black/80 disabled:cursor-not-allowed disabled:text-zinc-500"
                      >
                        使用
                      </button>
                    </div>
                  </div>
                  <p className="truncate px-1 py-2 text-xs text-zinc-300">{asset.name}</p>
                </article>
              ))}
            </div>
          )}
        </main>
      </div>
      <AssetPreview
        key={previewAsset?.id ?? "empty-asset-preview"}
        asset={previewAsset}
        onClose={() => setPreviewAsset(null)}
        onUse={(asset) => {
          actions.onUse(asset);
          setPreviewAsset(null);
        }}
        onDelete={(asset) => {
          setPendingDeleteAsset(asset);
        }}
      />
      {pendingDeleteAsset ? (
        <ConfirmDeleteDialog
          title="删除资产"
          description="确认删除吗？删除后不会影响已有历史记录。"
          onCancel={() => setPendingDeleteAsset(null)}
          onConfirm={() => {
            actions.onDelete(pendingDeleteAsset);
            setPendingDeleteAsset(null);
            setPreviewAsset(null);
          }}
        />
      ) : null}
    </div>
  );
}

function HistoryPanel({
  state,
  actions,
  onClose,
}: {
  state: HistoryState;
  actions: HistoryActions;
  onClose: () => void;
}) {
  const [previewItem, setPreviewItem] = useState<HistoryItem | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<HistoryItem | null>(null);
  const [batchDeletePending, setBatchDeletePending] = useState(false);
  const groups = useMemo(() => groupHistoryByDate(state.items), [state.items]);
  const zoomIndex = Math.max(0, zoomLevels.indexOf(state.zoom));
  const canZoomOut = zoomIndex > 0;
  const canZoomIn = zoomIndex < zoomLevels.length - 1;
  const cardWidth = Math.round(150 * (state.zoom / 100));
  const cardHeight = Math.round(150 * (state.zoom / 100));
  const cardActionScale = Math.max(0.72, state.zoom / 100);
  const cardActionStyle = {
    fontSize: `${14 * cardActionScale}px`,
    padding: `${8 * cardActionScale}px ${16 * cardActionScale}px`,
    lineHeight: `${20 * cardActionScale}px`,
  };
  const cardActionGap = `${12 * cardActionScale}px`;
  const selectedReadyCount = state.items.filter((item) => state.selectedIds.includes(item.id) && item.status === "success" && item.url).length;

  return (
    <div
      data-testid="workflow-history-modal"
      className="mf-modal-panel mf-history-panel absolute left-1/2 top-1/2 z-40 flex h-[72vh] max-h-[760px] w-[72vw] max-w-[1120px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#262626] text-zinc-200 shadow-[0_34px_110px_rgba(0,0,0,0.62)] backdrop-blur-xl"
    >
      <header className="flex items-center justify-between px-5 py-4">
        <div className="flex items-center gap-5">
          {(Object.keys(mediaLabels) as HistoryMediaType[]).map((mediaType) => (
            <button
              type="button"
              key={mediaType}
              onClick={() => actions.onMediaTypeChange(mediaType)}
              className={cx(
                "text-sm font-semibold transition",
                state.activeMediaType === mediaType ? "text-white" : "text-zinc-500 hover:text-zinc-300"
              )}
            >
              {mediaLabels[mediaType]}({state.counts[mediaType]})
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          {state.batchMode ? (
            <>
              <span className="rounded-lg bg-white/8 px-3 py-2 text-sm text-zinc-300">已选 {state.selectedIds.length}</span>
              <button type="button" onClick={actions.onSelectAll} disabled={!state.items.length} className="rounded-lg bg-white/9 px-3 py-2 text-sm text-zinc-200 hover:bg-white/14 disabled:cursor-not-allowed disabled:text-zinc-500">
                全选
              </button>
              <button type="button" onClick={actions.onInvertSelected} disabled={!state.items.length} className="rounded-lg bg-white/9 px-3 py-2 text-sm text-zinc-200 hover:bg-white/14 disabled:cursor-not-allowed disabled:text-zinc-500">
                反选
              </button>
              <button type="button" onClick={actions.onBatchSaveToAssets} disabled={!selectedReadyCount} className="rounded-lg bg-white/9 px-3 py-2 text-sm text-zinc-200 hover:bg-white/14 disabled:cursor-not-allowed disabled:text-zinc-500">
                保存到资产
              </button>
              <button type="button" onClick={actions.onBatchDownload} disabled={!selectedReadyCount} className="rounded-lg bg-white/9 px-3 py-2 text-sm text-zinc-200 hover:bg-white/14 disabled:cursor-not-allowed disabled:text-zinc-500">
                下载
              </button>
              <button type="button" onClick={() => setBatchDeletePending(true)} disabled={!state.selectedIds.length} className="rounded-lg bg-red-500/14 px-3 py-2 text-sm text-red-100 hover:bg-red-500/22 disabled:cursor-not-allowed disabled:text-zinc-500">
                删除
              </button>
              <button type="button" onClick={actions.onToggleBatchMode} className="rounded-lg px-3 py-2 text-sm text-zinc-400 hover:bg-white/8 hover:text-white">
                取消
              </button>
            </>
          ) : (
            <button type="button" onClick={actions.onToggleBatchMode} className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-white/15">
              <Check className="h-4 w-4" />
              批量操作
            </button>
          )}
          <div className="flex h-9 items-center rounded-lg bg-black/35 text-sm font-semibold text-zinc-200">
            <button type="button" disabled={!canZoomOut} onClick={() => actions.onZoomChange(zoomLevels[zoomIndex - 1])} className="px-3 text-zinc-400 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-600" aria-label="缩小">
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-14 text-center">{state.zoom}%</span>
            <button type="button" disabled={!canZoomIn} onClick={() => actions.onZoomChange(zoomLevels[zoomIndex + 1])} className="px-3 text-zinc-400 hover:text-white disabled:cursor-not-allowed disabled:text-zinc-600" aria-label="放大">
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <button type="button" onClick={() => actions.onSortChange(state.sort === "desc" ? "asc" : "desc")} className="rounded-lg p-2 text-zinc-400 hover:bg-white/8 hover:text-white" title={state.sort === "desc" ? "最新优先" : "最旧优先"}>
            <ArrowUpDown className="h-5 w-5" />
          </button>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 hover:bg-white/8 hover:text-white" aria-label="关闭历史">
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main
        data-testid="workflow-history-scroll"
        className="min-h-0 flex-1 overflow-y-auto px-6 pb-8"
        onScroll={(event) => {
          if (shouldLoadMore(event, state.isLoading, state.isLoadingMore, state.hasMore)) actions.onLoadMore();
        }}
      >
        {state.isLoading ? (
          <div className="mt-8 flex gap-3">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-[224px] w-[224px] animate-pulse rounded-lg bg-white/9" />
            ))}
          </div>
        ) : state.error && state.items.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-red-200">{state.error}</div>
        ) : groups.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-zinc-500">暂无{mediaLabels[state.activeMediaType]}</div>
        ) : (
          <div className="space-y-8">
            {groups.map((group) => (
              <section key={group.date}>
                <h3 className="mf-history-date-title mb-3 text-sm font-semibold text-zinc-100">{group.date}</h3>
                <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cardWidth}px, ${cardWidth}px))` }}>
                  {group.items.map((item) => {
                    const selected = state.selectedIds.includes(item.id);
                    return (
                      <article
                        key={item.id}
                        data-testid="workflow-history-card"
                        onClick={() => (state.batchMode ? actions.onToggleSelected(item.id) : undefined)}
                        className={cx("mf-history-card group relative overflow-hidden rounded-lg bg-[#1c1c1d]", state.batchMode ? "cursor-pointer" : "")}
                        style={{ width: cardWidth, height: cardHeight }}
                      >
                        <HistoryThumb item={item} />
                        {item.status === "running" || item.status === "queued" ? (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-sm text-white">生成中...</div>
                        ) : null}
                        {item.status === "failed" ? (
                          <div className="absolute inset-0 flex items-center justify-center bg-red-950/55 text-sm text-red-100">生成失败</div>
                        ) : null}
                        {state.batchMode ? (
                          <span className={cx("absolute left-2 top-2 z-20 flex h-6 w-6 items-center justify-center rounded-md border text-xs", selected ? "border-[#3df0c9] bg-[#00d7aa] text-black" : "border-white/40 bg-black/45 text-white")}>
                            {selected ? <Check className="h-4 w-4" /> : null}
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setPendingDeleteItem(item);
                              }}
                              className="mf-history-card-delete absolute right-2 top-2 z-20 rounded-md bg-black/60 p-1.5 text-zinc-200 opacity-0 transition hover:bg-red-500 focus:opacity-100 group-hover:opacity-100"
                              aria-label="删除历史"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                            {item.isSavedToAsset ? <span className="mf-history-card-badge absolute left-2 top-2 z-20 rounded bg-black/62 px-2 py-1 text-[11px] text-[#baff75]">已保存</span> : null}
                            <div className="mf-history-card-overlay absolute inset-0 z-10 hidden items-center justify-center bg-black/52 group-hover:flex" style={{ gap: cardActionGap }}>
                              <button
                                type="button"
                                data-testid="workflow-history-preview-trigger"
                                onClick={() => setPreviewItem(item)}
                                className="mf-history-card-primary-action whitespace-nowrap rounded-full bg-white font-semibold text-zinc-950 hover:bg-zinc-200"
                                style={cardActionStyle}
                              >
                                查看
                              </button>
                              <button
                                type="button"
                                disabled={item.mediaType !== "image" || item.status !== "success" || !item.url}
                                onClick={() => actions.onUse(item)}
                                className="mf-history-card-secondary-action whitespace-nowrap rounded-full bg-black/60 font-semibold text-white ring-1 ring-white/18 hover:bg-black/80 disabled:cursor-not-allowed disabled:text-zinc-500"
                                style={cardActionStyle}
                              >
                                使用
                              </button>
                            </div>
                          </>
                        )}
                        {item.durationMs ? <span className="mf-history-card-duration absolute bottom-2 right-2 rounded bg-black/60 px-2 py-1 text-[11px] text-white">{formatDuration(item.durationMs)}</span> : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>
      <HistoryPreview
        key={previewItem?.id ?? "empty-history-preview"}
        item={previewItem}
        onClose={() => setPreviewItem(null)}
        onUse={(item) => {
          actions.onUse(item);
          setPreviewItem(null);
        }}
        onDelete={(item) => {
          setPendingDeleteItem(item);
        }}
        onSaveToAsset={async (item) => {
          await actions.onSaveToAsset(item);
          setPreviewItem((current) => (current?.id === item.id ? { ...current, isSavedToAsset: true } : current));
        }}
      />
      {pendingDeleteItem ? (
        <ConfirmDeleteDialog
          title="删除记录"
          description="确认删除吗？已保存到资产的内容不会被删除。"
          onCancel={() => setPendingDeleteItem(null)}
          onConfirm={() => {
            actions.onDelete(pendingDeleteItem);
            setPendingDeleteItem(null);
            setPreviewItem(null);
          }}
        />
      ) : null}
      {batchDeletePending ? (
        <ConfirmDeleteDialog
          title="批量删除"
          description={`确认删除选中的 ${state.selectedIds.length} 条历史记录吗？删除后不可恢复。`}
          onCancel={() => setBatchDeletePending(false)}
          onConfirm={() => {
            actions.onBatchDelete();
            setBatchDeletePending(false);
          }}
        />
      ) : null}
    </div>
  );
}

function PlaceholderModal({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="mf-modal-panel absolute left-[116px] top-[22%] z-40 w-[520px] rounded-2xl border border-white/10 bg-[#1f2022]/96 p-8 text-zinc-200 shadow-[0_30px_90px_rgba(0,0,0,0.55)] backdrop-blur-xl">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-lg p-2 text-zinc-500 hover:bg-white/8 hover:text-white">
          <X className="h-5 w-5" />
        </button>
      </div>
      <p className="mt-20 text-center text-zinc-500">第一版先完成入口占位，后续接入对应创作工具。</p>
    </div>
  );
}

function WorkflowModals({
  activeModal,
  onClose,
  assetState,
  assetActions,
  historyState,
  historyActions,
  workflowActions,
}: WorkflowModalsProps) {
  useEffect(() => {
    if (!activeModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeModal, onClose]);

  if (!activeModal) return null;

  if (activeModal === "assets") {
    return <AssetLibraryDialog state={assetState} actions={assetActions} onClose={onClose} />;
  }

  if (activeModal === "history") {
    return <HistoryPanel state={historyState} actions={historyActions} onClose={onClose} />;
  }

  if (activeModal === "workflows" && workflowActions) {
    return (
      <WorkflowAssetsPanel
        onClose={onClose}
        state={workflowActions.workflowState}
        actions={{
          onTabChange: workflowActions.onWorkflowTabChange,
          onCategoryChange: workflowActions.onWorkflowCategoryChange,
          onQueryChange: workflowActions.onWorkflowQueryChange,
          onApplyWorkflowAsset: workflowActions.onApplyWorkflowAsset,
          onToggleFavorite: workflowActions.onToggleWorkflowFavorite,
          onDeleteWorkflowAsset: workflowActions.onDeleteWorkflowAsset,
          onLoadMore: workflowActions.onLoadMoreWorkflows,
        }}
      />
    );
  }

  if (activeModal === "workflows") return <PlaceholderModal title="我的工作流" onClose={onClose} />;
  if (activeModal === "director") return <PlaceholderModal title="导演台" onClose={onClose} />;
  if (activeModal === "edit") return <PlaceholderModal title="剪辑" onClose={onClose} />;

  return null;
}

function areWorkflowModalsPropsEqual(previous: WorkflowModalsProps, next: WorkflowModalsProps) {
  if (!previous.activeModal && !next.activeModal) {
    return previous.onClose === next.onClose;
  }
  return false;
}

export default memo(WorkflowModals, areWorkflowModalsPropsEqual);
