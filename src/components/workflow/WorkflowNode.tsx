"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { NodeProps } from "@xyflow/react";
import { Handle, Position, useReactFlow } from "@xyflow/react";
import { Brush, Download, Eye, FileText, Grid3X3, ImageIcon, Images, LampDesk, Layers3, LoaderCircle, Maximize2, Plus, Scissors, Sparkles } from "lucide-react";
import { DETAIL_PAGE_STITCH_WORKFLOW_ROLE } from "./workflow-detail-page-template";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams, WorkflowTextParams } from "./workflow-types";

const handleClassName =
  "mf-node-handle !z-[12] !flex !h-6 !w-6 !items-center !justify-center !rounded-full !border !border-[var(--mf-node-handle-border)] !bg-[var(--mf-node-handle-bg)] !text-[var(--mf-node-handle-text)] !transition hover:!border-[#52ffd5] hover:!text-[#52ffd5] shadow-[0_0_0_1px_rgba(255,255,255,0.05)]";
const IMAGE_GENERATION_CANCEL_EVENT = "minai:workflow-cancel-image-generation";
const NODE_RESIZE_HISTORY_EVENT = "minflow:workflow-node-resize-history";
const NODE_IMAGE_DOWNLOAD_EVENT = "minflow:workflow-node-image-download";
const NODE_IMAGE_PREVIEW_EVENT = "minflow:workflow-node-image-preview";

const imageToolbarActions: Array<{
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  hasMenu?: boolean;
}> = [
  { label: "全景", icon: Images, badge: "NEW" },
  { label: "多角度", icon: Sparkles },
  { label: "打光", icon: LampDesk },
  { label: "九宫格", icon: Grid3X3, hasMenu: true },
  { label: "高清", icon: ImageIcon, hasMenu: true },
  { label: "宫格切分", icon: Scissors, hasMenu: true },
];

type ImageResizeMode = "corner" | "bottom";

type ImageResizeState = {
  pointerId: number;
  mode: ImageResizeMode;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  ratio: number;
};

function getAspectRatioValue(aspectRatio?: string) {
  const match = aspectRatio?.match(/^\s*(\d+)\s*:\s*(\d+)\s*$/);
  if (!match) return 1;

  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 1;
  }

  return width / height;
}

function getImageFrameSize(width?: number, height?: number, fallbackRatio = 16 / 9) {
  const rawRatio = width && height ? width / height : fallbackRatio;
  const ratio = Math.min(Math.max(rawRatio, 0.58), 2.15);

  if (ratio < 1) {
    const frameHeight = 320;
    return {
      width: Math.round(frameHeight * ratio),
      height: frameHeight,
    };
  }

  const frameWidth = 360;
  return {
    width: frameWidth,
    height: Math.round(frameWidth / ratio),
  };
}

function constrainImageFrameWidth(width: number, ratio: number) {
  const maxWidth = Math.min(720, Math.round(760 * ratio));
  const nextWidth = Math.min(Math.max(Math.round(width), 140), Math.max(140, maxWidth));

  return {
    width: nextWidth,
    height: Math.round(nextWidth / ratio),
  };
}

function ImageToolbar({ onDownload, onPreview }: { onDownload: (event: ReactMouseEvent<HTMLButtonElement>) => void; onPreview: (event: ReactMouseEvent<HTMLButtonElement>) => void }) {
  const toolActions: Array<{
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    onClick?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  }> = [
    { label: "编辑", icon: Brush },
    { label: "预览", icon: Eye },
    { label: "下载", icon: Download, onClick: onDownload },
    { label: "放大查看", icon: Maximize2, onClick: onPreview },
  ];

  return (
    <div className="mf-node-toolbar nodrag nopan absolute bottom-full left-1/2 z-30 mb-3 flex w-max max-w-[760px] origin-bottom -translate-x-1/2 scale-[1.1] items-center gap-1 rounded-xl border border-white/12 bg-[#202123]/96 px-3 py-2 text-[13px] font-semibold text-zinc-100 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-xl">
      {imageToolbarActions.map((action) => {
        const Icon = action.icon;

        return (
          <button
            key={action.label}
            type="button"
            className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-zinc-100 transition hover:bg-white/8"
          >
            <Icon className="h-4 w-4 text-zinc-300" />
            <span>{action.label}</span>
            {action.badge ? <span className="rounded bg-[#14d8f4] px-1.5 py-0.5 text-[10px] font-black text-zinc-950">{action.badge}</span> : null}
            {action.hasMenu ? <span className="text-[10px] text-zinc-500">⌄</span> : null}
          </button>
        );
      })}
      <div className="mx-1 h-7 w-px bg-white/10" />
      {toolActions.map(({ label, icon: Icon, onClick }) => (
        <button
          key={label}
          type="button"
          title={label}
          aria-label={label}
          onClick={onClick}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-white/8 hover:text-white"
        >
          <Icon className="h-4 w-4" />
        </button>
      ))}
    </div>
  );
}

export default function WorkflowNode({ id, data, selected }: NodeProps<WorkflowCanvasNode>) {
  const reactFlow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageResizeRef = useRef<ImageResizeState | null>(null);
  const textResizeStartRef = useRef<{ width: number; height: number } | null>(null);
  const textParams = data.kind === "text" ? (data.params as WorkflowTextParams) : null;
  const imageParams = data.kind === "image" ? (data.params as WorkflowImageParams) : null;
  const sourceImageUrl = imageParams?.sourceImageUrl;
  const sourceImageName = imageParams?.sourceImageName;
  const hasImageReference = data.references?.some((reference) => reference.sourceNodeKind === "image") ?? false;
  const isLongImageStitchNode = data.kind === "image" && data.workflowRole === DETAIL_PAGE_STITCH_WORKFLOW_ROLE;
  const displayTitle = isLongImageStitchNode ? "详情页长图拼接节点" : data.kind === "text" && hasImageReference ? "视觉反推" : data.title;
  const TitleIcon = isLongImageStitchNode ? Layers3 : data.kind === "image" ? ImageIcon : hasImageReference ? Eye : FileText;
  const textBoxWidth = textParams?.textBoxWidth ?? 620;
  const textBoxHeight = textParams?.textBoxHeight ?? 300;
  const [measuredImageSize, setMeasuredImageSize] = useState<{ url: string; width: number; height: number } | null>(null);
  const [measuredTextBoxSize, setMeasuredTextBoxSize] = useState<{ width: number; height: number } | null>(null);
  const measuredSourceImageSize = measuredImageSize?.url === sourceImageUrl ? measuredImageSize : null;
  const sourceImageWidth = imageParams?.sourceImageWidth || measuredSourceImageSize?.width;
  const sourceImageHeight = imageParams?.sourceImageHeight || measuredSourceImageSize?.height;
  const imageFrameSize = useMemo(
    () => {
      if (!imageParams) return null;

      const displayWidth = imageParams.displayImageWidth;
      const displayHeight = imageParams.displayImageHeight;
      const fallbackRatio = getAspectRatioValue(imageParams.aspectRatio);
      if (displayWidth && displayHeight) {
        const resizeRatio =
          !sourceImageUrl && !(sourceImageWidth && sourceImageHeight)
            ? fallbackRatio
            : displayWidth / displayHeight;

        return constrainImageFrameWidth(displayWidth, resizeRatio);
      }

      return getImageFrameSize(sourceImageWidth, sourceImageHeight, fallbackRatio);
    },
    [imageParams, sourceImageHeight, sourceImageUrl, sourceImageWidth]
  );
  const isCompactImagePlaceholder = data.kind === "image" && !sourceImageUrl && (imageFrameSize?.width ?? 0) < 250;
  const isShortImagePlaceholder = data.kind === "image" && !sourceImageUrl && (imageFrameSize?.height ?? 0) < 190;
  const isImageGenerating = data.kind === "image" && data.status === "running";
  const isVisualReverseRunning = data.kind === "text" && data.status === "running" && textParams?.mode === "reverse-prompt" && hasImageReference;
  const isNodeRunning = isImageGenerating || isVisualReverseRunning;
  const handleOffset = data.kind === "text" ? -42 : -34;
  const textFrameWidth = Math.max(textBoxWidth, measuredTextBoxSize?.width ?? 0, 420);
  const textFrameHeight = Math.max(textBoxHeight, measuredTextBoxSize?.height ?? 0, 220);
  const longImagePreviewHeight =
    isLongImageStitchNode && imageFrameSize && sourceImageWidth && sourceImageHeight
      ? Math.max(imageFrameSize.height, Math.round((imageFrameSize.width * sourceImageHeight) / sourceImageWidth))
      : imageFrameSize?.height;
  const [progressNow, setProgressNow] = useState<number | null>(null);
  const displayProgress = useMemo(() => {
    if (!isNodeRunning) return 0;

    const startedAtMs =
      typeof data.runningStartedAt === "string" && Number.isFinite(Date.parse(data.runningStartedAt))
        ? Date.parse(data.runningStartedAt)
        : (progressNow ?? 0);
    const elapsed = Math.max(0, (progressNow ?? startedAtMs) - startedAtMs);
    const easedProgress = 8 + (1 - Math.exp(-elapsed / 5200)) * 84;

    return Math.min(94, Math.max(6, Math.round(easedProgress)));
  }, [data.runningStartedAt, isNodeRunning, progressNow]);

  const dispatchResizeHistory = useCallback(
    (beforeParams: Partial<WorkflowImageParams> | Partial<WorkflowTextParams>) => {
      window.dispatchEvent(
        new CustomEvent(NODE_RESIZE_HISTORY_EVENT, {
          detail: {
            nodeId: id,
            beforeParams,
          },
        })
      );
    },
    [id]
  );

  useEffect(() => {
    if (!isNodeRunning) return;

    const timer = window.setInterval(() => {
      setProgressNow(Date.now());
    }, 140);
    return () => window.clearInterval(timer);
  }, [isNodeRunning]);

  useEffect(() => {
    if (!sourceImageUrl || (imageParams?.sourceImageWidth && imageParams.sourceImageHeight)) {
      return;
    }

    let cancelled = false;
    const previewImage = new window.Image();

    previewImage.onload = () => {
      if (cancelled) return;
      setMeasuredImageSize({
        url: sourceImageUrl,
        width: previewImage.naturalWidth,
        height: previewImage.naturalHeight,
      });
    };

    previewImage.src = sourceImageUrl;

    return () => {
      cancelled = true;
    };
  }, [imageParams?.sourceImageHeight, imageParams?.sourceImageWidth, sourceImageUrl]);

  useEffect(() => {
    if (data.kind !== "text" || !textAreaRef.current) return;

    const observer = new ResizeObserver(([entry]) => {
      const rect = entry?.target.getBoundingClientRect();
      if (!rect) return;

      const nextWidth = Math.round(rect.width);
      const nextHeight = Math.round(rect.height);
      setMeasuredTextBoxSize({ width: nextWidth, height: nextHeight });

      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) => {
          if (node.id !== id || node.data.kind !== "text") return node;

          const params = node.data.params as WorkflowTextParams;
          if (Math.abs((params.textBoxWidth ?? 0) - nextWidth) < 3 && Math.abs((params.textBoxHeight ?? 0) - nextHeight) < 3) {
            return node;
          }

          return {
            ...node,
            data: {
              ...node.data,
              params: {
                ...params,
                textBoxWidth: nextWidth,
                textBoxHeight: nextHeight,
              },
            },
          };
        })
      );
    });

    observer.observe(textAreaRef.current);
    return () => observer.disconnect();
  }, [data.kind, id, reactFlow]);

  const updateTextPrompt = useCallback(
    (value: string) => {
      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) =>
          node.id === id && node.data.kind === "text"
            ? node.data.status === "running"
              ? node
              : {
                ...node,
                data: {
                  ...node.data,
                  status: "ready",
                  params: {
                    ...(node.data.params as WorkflowTextParams),
                    prompt: value,
                  },
                },
              }
            : node
        )
      );
    },
    [id, reactFlow]
  );

  const startTextResizeTracking = useCallback(() => {
    if (data.kind !== "text") return;
    textResizeStartRef.current = {
      width: textFrameWidth,
      height: textFrameHeight,
    };
  }, [data.kind, textFrameHeight, textFrameWidth]);

  const stopTextResizeTracking = useCallback(() => {
    const startSize = textResizeStartRef.current;
    textResizeStartRef.current = null;
    if (!startSize || data.kind !== "text") return;
    if (Math.abs(startSize.width - textFrameWidth) < 3 && Math.abs(startSize.height - textFrameHeight) < 3) return;

    dispatchResizeHistory({
      textBoxWidth: startSize.width,
      textBoxHeight: startSize.height,
    });
  }, [data.kind, dispatchResizeHistory, textFrameHeight, textFrameWidth]);

  const updateImageFrameSize = useCallback(
    (size: { width: number; height: number }) => {
      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) => {
          if (node.id !== id || node.data.kind !== "image") return node;

          const params = node.data.params as WorkflowImageParams;
          return {
            ...node,
            data: {
              ...node.data,
              params: {
                ...params,
                displayImageWidth: size.width,
                displayImageHeight: size.height,
              },
            },
          };
        })
      );
    },
    [id, reactFlow]
  );

  const startImageResize = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, mode: ImageResizeMode) => {
      if (!imageFrameSize) return;

      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      imageResizeRef.current = {
        pointerId: event.pointerId,
        mode,
        startX: event.clientX,
        startY: event.clientY,
        startWidth: imageFrameSize.width,
        startHeight: imageFrameSize.height,
        ratio: imageFrameSize.width / imageFrameSize.height,
      };
    },
    [imageFrameSize]
  );

  const moveImageResize = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      const resizeState = imageResizeRef.current;
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      const deltaX = event.clientX - resizeState.startX;
      const deltaY = event.clientY - resizeState.startY;
      const nextWidth =
        resizeState.mode === "bottom"
          ? (resizeState.startHeight + deltaY) * resizeState.ratio
          : Math.max(resizeState.startWidth + deltaX, (resizeState.startHeight + deltaY) * resizeState.ratio);

      updateImageFrameSize(constrainImageFrameWidth(nextWidth, resizeState.ratio));
    },
    [updateImageFrameSize]
  );

  const stopImageResize = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      const resizeState = imageResizeRef.current;
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      imageResizeRef.current = null;

      if (!imageFrameSize) return;
      if (Math.abs(resizeState.startWidth - imageFrameSize.width) < 3 && Math.abs(resizeState.startHeight - imageFrameSize.height) < 3) return;
      dispatchResizeHistory({
        displayImageWidth: resizeState.startWidth,
        displayImageHeight: resizeState.startHeight,
      });
    },
    [dispatchResizeHistory, imageFrameSize]
  );

  const cancelImageGeneration = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(new CustomEvent(IMAGE_GENERATION_CANCEL_EVENT, { detail: { nodeId: id } }));
    },
    [id]
  );

  const requestImageDownload = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(new CustomEvent(NODE_IMAGE_DOWNLOAD_EVENT, { detail: { nodeId: id } }));
    },
    [id]
  );

  const requestImagePreview = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(new CustomEvent(NODE_IMAGE_PREVIEW_EVENT, { detail: { nodeId: id } }));
    },
    [id]
  );

  return (
    <div className="group relative select-none" style={imageFrameSize ? { width: imageFrameSize.width } : data.kind === "text" ? { width: textFrameWidth } : undefined}>
      <div className={`${data.kind === "image" && !isLongImageStitchNode ? "hidden " : ""}mb-2 flex items-center gap-2 px-2 text-[15px] font-semibold text-zinc-300`}>
        <TitleIcon className="h-4 w-4 text-zinc-400" />
        <span>{displayTitle}</span>
        {data.kind === "image" && !isLongImageStitchNode ? <span className="ml-auto pr-2 text-xs text-zinc-400">上传</span> : null}
      </div>
      {data.kind === "image" && sourceImageUrl && selected && !isImageGenerating && !isLongImageStitchNode ? (
        <ImageToolbar onDownload={requestImageDownload} onPreview={requestImagePreview} />
      ) : null}

      <div
        className={[
          "relative shadow-[0_20px_60px_rgba(0,0,0,0.34)]",
          data.kind === "text" ? "" : "mf-workflow-node-frame rounded-[18px] border bg-[#1f1f21]",
          data.kind === "image" && data.highlighted ? "mf-workflow-node-highlighted" : "",
          data.kind !== "text" && !sourceImageUrl
            ? isCompactImagePlaceholder
              ? "px-4 py-5"
              : isShortImagePlaceholder
                ? "px-6 py-5"
                : "px-8 py-7"
            : "",
          data.kind !== "text" && selected ? "border-[#00f0bd] shadow-[0_0_0_1px_rgba(0,240,189,0.75)]" : data.kind !== "text" ? "border-white/8" : "",
        ].join(" ")}
        style={imageFrameSize ? { height: imageFrameSize.height } : data.kind === "text" ? { width: textFrameWidth, height: textFrameHeight } : undefined}
      >
        {data.kind === "text" && textParams ? (
          <textarea
            ref={textAreaRef}
            value={textParams.prompt}
            readOnly={isNodeRunning}
            aria-busy={isNodeRunning}
            onChange={(event) => updateTextPrompt(event.target.value)}
            onPointerDown={startTextResizeTracking}
            onPointerUp={stopTextResizeTracking}
            onBlur={stopTextResizeTracking}
            placeholder={hasImageReference ? "输入你的需求（留空则自动生成提示词）..." : "输入文字内容..."}
            className={[
              "mf-workflow-node-textarea nodrag nowheel block min-h-[220px] min-w-[420px] rounded-[16px] border bg-[#1a1b1e] px-8 py-7 text-[24px] leading-8 text-zinc-100 outline-none placeholder:text-zinc-600",
              isNodeRunning ? "resize-none cursor-wait" : "resize",
              "max-h-[620px] max-w-[920px] shadow-[0_16px_50px_rgba(0,0,0,0.28)]",
              selected ? "border-[#9b9da7] shadow-[0_0_0_2px_rgba(180,182,194,0.28),0_16px_50px_rgba(0,0,0,0.28)]" : "border-white/18 hover:border-white/32",
            ].join(" ")}
            style={{ width: textFrameWidth, height: textFrameHeight }}
          />
        ) : sourceImageUrl ? (
          <>
            {isLongImageStitchNode ? (
              <>
                <div className="nodrag nowheel h-full w-full overflow-y-auto overflow-x-hidden rounded-[17px] bg-zinc-950/70 overscroll-contain">
                  <div
                    className="w-full bg-top bg-no-repeat"
                    style={{
                      minHeight: "100%",
                      height: longImagePreviewHeight,
                      backgroundImage: `url(${sourceImageUrl})`,
                      backgroundSize: "100% auto",
                    }}
                  />
                </div>
                <div className="pointer-events-none absolute right-3 top-3 rounded-full border border-white/10 bg-black/50 px-2.5 py-1 text-[11px] text-zinc-200 backdrop-blur">
                  上下滚动查看长图
                </div>
              </>
            ) : (
              <div
                className="h-full w-full overflow-hidden rounded-[17px] bg-zinc-950/70 bg-cover bg-center bg-no-repeat"
                style={{ backgroundImage: `url(${sourceImageUrl})` }}
              />
            )}
            <div className="absolute bottom-5 left-5 right-5 flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] text-zinc-200 backdrop-blur">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#52ffd5]" />
              <span className="min-w-0 truncate">{sourceImageName || "已加载图片"}</span>
            </div>
            {imageFrameSize ? (
              <>
                <button
                  type="button"
                  aria-label="向下等比缩放图片"
                  onPointerDown={(event) => startImageResize(event, "bottom")}
                  onPointerMove={moveImageResize}
                  onPointerUp={stopImageResize}
                  onPointerCancel={stopImageResize}
                  className={`nodrag nopan absolute -bottom-2 left-1/2 z-20 flex h-5 w-16 -translate-x-1/2 cursor-ns-resize items-center justify-center rounded-full border border-white/20 bg-[#111214]/90 opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition hover:border-[#52ffd5] hover:bg-[#1b1d20] ${selected ? "opacity-100" : "group-hover:opacity-100"}`}
                >
                  <span className="h-0.5 w-8 rounded-full bg-zinc-400" />
                </button>
                <button
                  type="button"
                  aria-label="右下角等比缩放图片"
                  onPointerDown={(event) => startImageResize(event, "corner")}
                  onPointerMove={moveImageResize}
                  onPointerUp={stopImageResize}
                  onPointerCancel={stopImageResize}
                  className={`nodrag nopan absolute -bottom-2 -right-2 z-20 flex h-7 w-7 cursor-nwse-resize items-center justify-center rounded-full border border-white/20 bg-[#111214]/95 text-zinc-300 opacity-0 shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition hover:border-[#52ffd5] hover:text-[#52ffd5] ${selected ? "opacity-100" : "group-hover:opacity-100"}`}
                >
                  <Maximize2 className="h-3.5 w-3.5 rotate-90" />
                </button>
              </>
            ) : null}
          </>
        ) : isLongImageStitchNode ? (
          <div className="flex h-full flex-col justify-between">
            <div>
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#52ffd5]/20 bg-[#52ffd5]/10 text-[#52ffd5]">
                <Layers3 className="h-6 w-6" />
              </div>
              <p className="text-base font-semibold text-zinc-100">本地长图拼接</p>
              <p className="mt-3 text-sm leading-6 text-zinc-400">
                连接多个已生成图片节点，运行后按画布从上到下的顺序自动拼成长图。
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/18 px-3 py-2 text-xs leading-5 text-zinc-500">
              上游图片节点数量：{data.references?.filter((reference) => reference.sourceNodeKind === "image").length ?? 0}
            </div>
          </div>
        ) : null}

        {isNodeRunning ? (
          <div className="mf-node-running-overlay nodrag nowheel pointer-events-auto absolute inset-0 z-10 flex items-center justify-center rounded-[inherit] bg-black/50 backdrop-blur-[1.5px]">
            <div className="mf-node-running-status flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/18 bg-[#141518]/92 px-2.5 py-1.5 text-[13px] font-semibold text-zinc-100 shadow-[0_16px_40px_rgba(0,0,0,0.38)]">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin text-[#52ffd5]" />
              <span className="whitespace-nowrap">{isLongImageStitchNode ? `拼接中 ${displayProgress}%...` : isVisualReverseRunning ? `反推中 ${displayProgress}%...` : `生成中 ${displayProgress}%...`}</span>
              {isImageGenerating && data.canCancelGeneration ? (
                <button
                  type="button"
                  onClick={cancelImageGeneration}
                  className="mf-node-running-cancel whitespace-nowrap rounded-md border border-white/12 px-1.5 py-0.5 text-[12px] text-zinc-300 transition hover:border-white/24 hover:bg-white/8 hover:text-white"
                >
                  取消
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <Handle
          type="target"
          position={Position.Left}
          id="left"
          style={{ left: handleOffset }}
          className={`!top-1/2 !-translate-y-1/2 ${selected ? "!opacity-100" : "!opacity-0 group-hover:!opacity-100"} ${handleClassName}`}
        >
          <Plus className="pointer-events-none h-3.5 w-3.5" />
        </Handle>
        <Handle
          type="source"
          position={Position.Right}
          id="right"
          style={{ right: handleOffset }}
          className={`!top-1/2 !-translate-y-1/2 ${selected ? "!opacity-100" : "!opacity-0 group-hover:!opacity-100"} ${handleClassName}`}
        >
          <Plus className="pointer-events-none h-3.5 w-3.5" />
        </Handle>
      </div>
    </div>
  );
}
