"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import type { NodeProps } from "@xyflow/react";
import { Handle, Position, useReactFlow, useViewport } from "@xyflow/react";
import { Brush, ChevronDown, Crop, Download, Eye, FileText, Grid3X3, ImageIcon, Images, LampDesk, Layers3, LoaderCircle, Maximize2, MessageSquareText, Plus, Scissors, Sparkles } from "lucide-react";
import ImageCropOverlay from "./crop/ImageCropOverlay";
import ImageExpandOverlay from "./expand/ImageExpandOverlay";
import ImageRedrawOverlay from "./redraw/ImageRedrawOverlay";
import { useWorkflowRedrawContext } from "./redraw/redraw-context";
import { DETAIL_PAGE_STITCH_WORKFLOW_ROLE } from "./workflow-detail-page-template";
import {
  constrainImageFrameWidth,
  getImageAspectRatioValue,
  getImageFrameRatio,
  getImageFrameSize,
  isLongImageAspect,
  shouldContainTallImage,
} from "./canvas-core/canvas-image-frame-size";
import {
  IMAGE_GENERATION_CANCEL_EVENT,
  NODE_IMAGE_CROP_EXIT_EVENT,
  NODE_IMAGE_CROP_SUBMIT_EVENT,
  NODE_IMAGE_DOWNLOAD_EVENT,
  NODE_IMAGE_EXPAND_EXIT_EVENT,
  NODE_IMAGE_EXPAND_SUBMIT_EVENT,
  NODE_IMAGE_PREVIEW_EVENT,
  NODE_IMAGE_REDRAW_EXIT_EVENT,
  NODE_IMAGE_REDRAW_SUBMIT_EVENT,
  NODE_IMAGE_SET_PRIMARY_EVENT,
  NODE_RESIZE_HISTORY_EVENT,
} from "./canvas-operations/workflow-node-event-contracts";
import type { WorkflowAnnotationParams, WorkflowArtifact, WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams, WorkflowTextParams } from "./workflow-types";
import type { PointerEvent as ReactPointerEvent } from "react";

const handleClassName =
  "mf-node-handle !z-[12] !flex !h-6 !w-6 !items-center !justify-center !rounded-full !border !border-[var(--mf-node-handle-border)] !bg-[var(--mf-node-handle-bg)] !text-[var(--mf-node-handle-text)] !transition hover:!border-[#52ffd5] hover:!text-[#52ffd5] shadow-[0_0_0_1px_rgba(255,255,255,0.05)]";
const RUNNING_PROGRESS_INITIAL_PERCENT = 8;
const RUNNING_PROGRESS_MAX_PERCENT = 94;
const RUNNING_PROGRESS_EASING_MS = 5200;
const RUNNING_PROGRESS_TICK_MS = 300;
const IMAGE_NODE_TOOLBAR_BASE_SCALE = 1.1;
const IMAGE_BATCH_STACK_MAX_VISIBLE = 3;
const IMAGE_BATCH_STACK_BOUNDING_PADDING = 42;
const IMAGE_NODE_TOOLBAR_MIN_SCALE = 0.55;
const IMAGE_NODE_TOOLBAR_MAX_SCALE = 3.5;
const ANNOTATION_WIDTH_MIN = 80;
const ANNOTATION_WIDTH_MAX = 900;
const ANNOTATION_HEIGHT_MIN = 36;
const ANNOTATION_HEIGHT_MAX = 520;
const ANNOTATION_FONT_SIZE_MIN = 12;
const ANNOTATION_FONT_SIZE_MAX = 160;
const TEXT_WIDTH_MIN = 420;
const TEXT_HEIGHT_MIN = 220;

const imageToolbarActions: Array<{
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  hasMenu?: boolean;
}> = [
  { key: "panorama", label: "全景", icon: Images, badge: "NEW" },
  { key: "multi-angle", label: "多角度", icon: Sparkles },
  { key: "lighting", label: "打光", icon: LampDesk },
  { key: "grid", label: "九宫格", icon: Grid3X3, hasMenu: true },
  { key: "redraw", label: "重绘", icon: Brush, hasMenu: true },
  { key: "grid-slice", label: "宫格切分", icon: Scissors, hasMenu: true },
];

const redrawMenuOptions: Array<{
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { label: "重绘", icon: Brush },
  { label: "扩图", icon: Maximize2 },
  { label: "裁剪", icon: Crop },
];

type ImageResizeMode = "corner" | "bottom";
type TextResizeMode = "corner" | "bottom";
type AnnotationResizeMode = "corner" | "bottom";

type ImageResizeState = {
  pointerId: number;
  mode: ImageResizeMode;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  ratio: number;
};

type AnnotationResizeState = {
  pointerId: number;
  mode: AnnotationResizeMode;
  startX: number;
  startY: number;
  startWidth: number;
  startHeight: number;
  startFontSize: number;
};

function constrainAnnotationFrameSize(size: { width: number; height: number }) {
  return {
    width: Math.min(Math.max(Math.round(size.width), ANNOTATION_WIDTH_MIN), ANNOTATION_WIDTH_MAX),
    height: Math.min(Math.max(Math.round(size.height), ANNOTATION_HEIGHT_MIN), ANNOTATION_HEIGHT_MAX),
  };
}

function constrainAnnotationFontSize(fontSize: number) {
  if (!Number.isFinite(fontSize)) return 28;
  return Math.min(Math.max(Math.round(fontSize), ANNOTATION_FONT_SIZE_MIN), ANNOTATION_FONT_SIZE_MAX);
}

function LazyWorkflowImage({
  src,
  alt,
  fit = "cover",
  className = "",
  style,
}: {
  src: string;
  alt: string;
  fit?: "cover" | "contain";
  className?: string;
  style?: CSSProperties;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Canvas nodes render local/blob asset URLs that next/image cannot optimize.
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={[
        "block h-full w-full select-none",
        fit === "contain" ? "object-contain object-top" : "object-cover object-center",
        className,
      ].filter(Boolean).join(" ")}
      style={style}
    />
  );
}

function readImageDisplayString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readNestedImageDisplayString(value: unknown, path: readonly string[]) {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return readImageDisplayString(current);
}

function isStableWorkflowThumbnailUrl(candidate?: string, source?: string) {
  if (!candidate || candidate === source) return false;
  if (candidate.startsWith("blob:") || candidate.startsWith("data:")) return false;
  const pathname = candidate.replace(/^https?:\/\/[^/]+/i, "");
  return (
    (pathname.startsWith("/api/asset-media/") || pathname.startsWith("/api/history-media/")) &&
    pathname.includes("/thumbnails/")
  );
}

function getWorkflowNodeDisplayImageUrl(data: WorkflowCanvasNode["data"], sourceImageUrl?: string) {
  const thumbnailUrl =
    readImageDisplayString(data.thumbnailUrl) ??
    readNestedImageDisplayString(data, ["asset", "thumbnailUrl"]);
  return isStableWorkflowThumbnailUrl(thumbnailUrl, sourceImageUrl) ? thumbnailUrl : sourceImageUrl;
}

function getWorkflowArtifactDisplayImageUrl(artifact: WorkflowArtifact & { url: string }) {
  const thumbnailUrl = readNestedImageDisplayString(artifact.metadata, ["thumbnailUrl"]);
  return thumbnailUrl && isStableWorkflowThumbnailUrl(thumbnailUrl, artifact.url) ? thumbnailUrl : artifact.url;
}

function formatImageDimensions(width?: number, height?: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || !width || !height || width <= 0 || height <= 0) return null;
  return `${Math.round(width)} × ${Math.round(height)}`;
}

function getRunningProgressPercent(startedAtMs: number, nowMs: number) {
  const elapsed = Math.max(0, nowMs - startedAtMs);
  const easedProgress = RUNNING_PROGRESS_INITIAL_PERCENT + (1 - Math.exp(-elapsed / RUNNING_PROGRESS_EASING_MS)) * 84;

  return Math.min(RUNNING_PROGRESS_MAX_PERCENT, Math.max(6, Math.round(easedProgress)));
}

function getImageNodeToolbarScale(zoom: number) {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.min(IMAGE_NODE_TOOLBAR_MAX_SCALE, Math.max(IMAGE_NODE_TOOLBAR_MIN_SCALE, IMAGE_NODE_TOOLBAR_BASE_SCALE / safeZoom));
}

function getImageBatchStackLayout(depth: number, isPortrait: boolean) {
  const safeDepth = Math.min(Math.max(depth, 1), IMAGE_BATCH_STACK_MAX_VISIBLE);
  const portraitLayouts = [
    { x: 4, y: 4, rotation: 1.4 },
    { x: 8, y: 7, rotation: 2.8 },
    { x: 12, y: 10, rotation: 4.2 },
  ];
  const landscapeLayouts = [
    { x: 5, y: 3, rotation: 0.9 },
    { x: 9, y: 6, rotation: 1.8 },
    { x: 13, y: 9, rotation: 2.7 },
  ];

  return (isPortrait ? portraitLayouts : landscapeLayouts)[safeDepth - 1];
}

function getLatestImageBatchArtifacts(data: WorkflowCanvasNode["data"]) {
  const imageArtifacts = (data.artifacts ?? []).filter(
    (artifact): artifact is WorkflowArtifact & { url: string } => artifact.kind === "image" && typeof artifact.url === "string" && artifact.url.trim().length > 0
  );
  const artifactById = new Map(imageArtifacts.map((artifact) => [artifact.id, artifact]));

  for (const historyEntry of [...(data.history ?? [])].reverse()) {
    if (historyEntry.status !== "success") continue;
    const artifacts = historyEntry.outputArtifactIds.flatMap((artifactId) => {
      const artifact = artifactById.get(artifactId);
      return artifact ? [artifact] : [];
    });
    if (artifacts.length > 1) return artifacts;
  }

  for (const output of data.outputs ?? []) {
    if (output.kind !== "image") continue;
    const artifacts = output.artifactIds.flatMap((artifactId) => {
      const artifact = artifactById.get(artifactId);
      return artifact ? [artifact] : [];
    });
    if (artifacts.length > 1) return artifacts;
  }

  return [];
}

function ImageToolbar({
  nodeId,
  onDownload,
  onPreview,
}: {
  nodeId: string;
  onDownload: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onPreview: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const { startRedraw, startExpand, startCrop, startMultiAngle } = useWorkflowRedrawContext();
  const viewport = useViewport();
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);
  const [selectedRedrawOption, setSelectedRedrawOption] = useState(redrawMenuOptions[0].label);
  const toolbarScale = getImageNodeToolbarScale(viewport.zoom);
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
    <div
      className="mf-node-toolbar nodrag nopan absolute bottom-full left-1/2 z-30 mb-3 flex w-max max-w-[760px] origin-bottom items-center gap-1 rounded-xl border border-white/12 bg-[#202123]/96 px-3 py-2 text-[13px] font-normal text-zinc-100 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-xl"
      style={{
        transform: `translateX(-50%) scale(${toolbarScale})`,
        transformOrigin: "center bottom",
      }}
    >
      {imageToolbarActions.map((action) => {
        const isRedrawAction = action.key === "redraw";
        const isMultiAngleAction = action.key === "multi-angle";
        const selectedRedrawMenuOption = redrawMenuOptions.find((option) => option.label === selectedRedrawOption) ?? redrawMenuOptions[0];
        const Icon = isRedrawAction ? selectedRedrawMenuOption.icon : action.icon;
        const label = isRedrawAction ? selectedRedrawMenuOption.label : action.label;

        return (
          <div
            key={action.key}
            className="relative"
            onMouseEnter={() => {
              if (isRedrawAction) setOpenMenuKey(action.key);
            }}
            onMouseLeave={() => {
              if (isRedrawAction) setOpenMenuKey((current) => (current === action.key ? null : current));
            }}
          >
            <button
              type="button"
              onClick={(event) => {
                if (isMultiAngleAction) {
                  event.preventDefault();
                  event.stopPropagation();
                  startMultiAngle(nodeId);
                  setOpenMenuKey(null);
                  return;
                }
                if (!isRedrawAction) return;
                event.preventDefault();
                event.stopPropagation();
                if (selectedRedrawOption === "重绘") {
                  startRedraw(nodeId);
                  setOpenMenuKey(null);
                  return;
                }
                if (selectedRedrawOption === "扩图") {
                  startExpand(nodeId);
                  setOpenMenuKey(null);
                  return;
                }
                if (selectedRedrawOption === "裁剪") {
                  startCrop(nodeId);
                  setOpenMenuKey(null);
                  return;
                }
                setOpenMenuKey((current) => (current === action.key ? null : action.key));
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-zinc-100 transition hover:bg-white/8"
            >
              <Icon className="h-4 w-4 text-zinc-300" />
              <span>{label}</span>
              {action.badge ? <span className="rounded bg-[#14d8f4] px-1.5 py-0.5 text-[10px] font-black text-zinc-950">{action.badge}</span> : null}
              {action.hasMenu ? <span className="text-[10px] text-zinc-500">⌄</span> : null}
            </button>
            {isRedrawAction && openMenuKey === action.key ? (
              <div className="absolute left-1/2 top-full z-40 w-28 -translate-x-1/2 pt-2">
                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#242424]/98 py-1 text-sm font-normal text-zinc-300 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl">
                  {redrawMenuOptions.map((option) => {
                    const OptionIcon = option.icon;
                    const isSelected = selectedRedrawOption === option.label;
                    return (
                      <button
                        key={option.label}
                        type="button"
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          setSelectedRedrawOption(option.label);
                          setOpenMenuKey(null);
                          if (option.label === "重绘") {
                            startRedraw(nodeId);
                          } else if (option.label === "扩图") {
                            startExpand(nodeId);
                          } else if (option.label === "裁剪") {
                            startCrop(nodeId);
                          }
                        }}
                        className={`flex w-full items-center gap-2 px-3 py-2 text-left transition ${
                          isSelected ? "bg-white/12 text-white" : "hover:bg-white/8 hover:text-white"
                        }`}
                      >
                        <OptionIcon className="h-3.5 w-3.5 text-zinc-400" />
                        <span>{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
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

function DownloadOnlyToolbar({
  onDownload,
}: {
  onDownload: (event: ReactMouseEvent<HTMLButtonElement>) => void;
}) {
  const viewport = useViewport();
  const toolbarScale = getImageNodeToolbarScale(viewport.zoom);

  return (
    <div
      className="mf-node-toolbar nodrag nopan absolute bottom-full left-1/2 z-30 mb-3 flex h-10 w-10 origin-bottom items-center justify-center rounded-xl border border-white/12 bg-[#202123]/96 text-zinc-100 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-xl"
      style={{
        transform: `translateX(-50%) scale(${toolbarScale})`,
        transformOrigin: "center bottom",
      }}
    >
      <button
        type="button"
        title="下载"
        aria-label="下载长图"
        onClick={onDownload}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-white/8 hover:text-white"
      >
        <Download className="h-4 w-4" />
      </button>
    </div>
  );
}

function WorkflowNode({ id, data, selected }: NodeProps<WorkflowCanvasNode>) {
  const reactFlow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const { activeNodeId, activeMode } = useWorkflowRedrawContext();
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const annotationTextAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageResizeRef = useRef<ImageResizeState | null>(null);
  const annotationResizeRef = useRef<AnnotationResizeState | null>(null);
  const textResizeRef = useRef<{
    pointerId: number;
    mode: TextResizeMode;
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);
  const annotationResizeStartRef = useRef<{ width: number; height: number; fontSize: number } | null>(null);
  const annotationTextBeforeEditRef = useRef<string | null>(null);
  const textParams = data.kind === "text" ? (data.params as WorkflowTextParams) : null;
  const annotationParams = data.kind === "annotation" ? (data.params as WorkflowAnnotationParams) : null;
  const imageParams = data.kind === "image" ? (data.params as WorkflowImageParams) : null;
  const sourceImageUrl = imageParams?.sourceImageUrl;
  const sourceImageName = imageParams?.sourceImageName;
  const isLongImageStitchNode = data.kind === "image" && data.workflowRole === DETAIL_PAGE_STITCH_WORKFLOW_ROLE;
  const isReversePromptTextNode = data.kind === "text" && textParams?.mode === "reverse-prompt";
  const displayTitle = isLongImageStitchNode ? "详情页长图拼接节点" : isReversePromptTextNode ? "视觉反推" : data.kind === "annotation" ? "文字标注" : data.title;
  const TitleIcon = isLongImageStitchNode ? Layers3 : data.kind === "image" ? ImageIcon : data.kind === "annotation" ? MessageSquareText : isReversePromptTextNode ? Eye : FileText;
  const textBoxWidth = textParams?.textBoxWidth ?? 620;
  const textBoxHeight = textParams?.textBoxHeight ?? 300;
  const annotationBoxWidth = annotationParams?.width ?? 260;
  const annotationBoxHeight = annotationParams?.height ?? 48;
  const annotationFontSize = constrainAnnotationFontSize(annotationParams?.fontSize ?? 28);
  const [measuredImageSize, setMeasuredImageSize] = useState<{ url: string; width: number; height: number } | null>(null);
  const [isImageBatchExpanded, setIsImageBatchExpanded] = useState(false);
  const [isTextEditing, setIsTextEditing] = useState(false);
  const [isAnnotationEditing, setIsAnnotationEditing] = useState(false);
  const measuredSourceImageSize = measuredImageSize?.url === sourceImageUrl ? measuredImageSize : null;
  const sourceImageWidth = imageParams?.sourceImageWidth || measuredSourceImageSize?.width;
  const sourceImageHeight = imageParams?.sourceImageHeight || measuredSourceImageSize?.height;
  const imageBatchArtifacts = useMemo(
    () => (data.kind === "image" && !isLongImageStitchNode ? getLatestImageBatchArtifacts(data) : []),
    [data, isLongImageStitchNode]
  );
  const hasImageBatch = imageBatchArtifacts.length > 1;
  const imageFrameSize = useMemo(
    () => {
      if (!imageParams) return null;

      const displayWidth = imageParams.displayImageWidth;
      const displayHeight = imageParams.displayImageHeight;
      const fallbackRatio = getImageAspectRatioValue(imageParams.aspectRatio);
      if (displayWidth && displayHeight) {
        const resizeRatio = getImageFrameRatio(sourceImageWidth, sourceImageHeight, fallbackRatio);

        return constrainImageFrameWidth(displayWidth, resizeRatio);
      }

      return getImageFrameSize(sourceImageWidth, sourceImageHeight, imageParams.aspectRatio);
    },
    [imageParams, sourceImageHeight, sourceImageWidth]
  );
  const shouldContainSourceImage = shouldContainTallImage(
    sourceImageWidth,
    sourceImageHeight,
    imageParams ? getImageAspectRatioValue(imageParams.aspectRatio) : 16 / 9
  );
  const isLongSourceImage = isLongImageAspect(
    sourceImageWidth,
    sourceImageHeight,
    imageParams ? getImageAspectRatioValue(imageParams.aspectRatio) : 16 / 9
  );
  const displayImageUrl =
    data.kind === "image" && isLongSourceImage ? sourceImageUrl : getWorkflowNodeDisplayImageUrl(data, sourceImageUrl);
  const isCompactImagePlaceholder = data.kind === "image" && !sourceImageUrl && (imageFrameSize?.width ?? 0) < 250;
  const isShortImagePlaceholder = data.kind === "image" && !sourceImageUrl && (imageFrameSize?.height ?? 0) < 190;
  const isImageGenerating = data.kind === "image" && data.status === "running";
  const isVisualReverseRunning = data.kind === "text" && data.status === "running" && textParams?.mode === "reverse-prompt";
  const isNodeRunning = isImageGenerating || isVisualReverseRunning;
  const isRedrawActive =
    data.kind === "image" &&
    activeNodeId === id &&
    activeMode === "redraw" &&
    selected &&
    Boolean(sourceImageUrl) &&
    !isImageGenerating &&
    !isLongImageStitchNode &&
    !hasImageBatch;
  const isExpandActive =
    data.kind === "image" &&
    activeNodeId === id &&
    activeMode === "expand" &&
    selected &&
    Boolean(sourceImageUrl) &&
    !isImageGenerating &&
    !isLongImageStitchNode &&
    !hasImageBatch;
  const isCropActive =
    data.kind === "image" &&
    activeNodeId === id &&
    activeMode === "crop" &&
    selected &&
    Boolean(sourceImageUrl) &&
    !isImageGenerating &&
    !isLongImageStitchNode &&
    !hasImageBatch;
  const handleOffset = data.kind === "text" ? -42 : -34;
  const textFrameWidth = Math.max(Math.round(textBoxWidth), TEXT_WIDTH_MIN);
  const textFrameHeight = Math.max(Math.round(textBoxHeight), TEXT_HEIGHT_MIN);
  const annotationFrame = constrainAnnotationFrameSize({ width: annotationBoxWidth, height: annotationBoxHeight });
  const textPlaceholder = isReversePromptTextNode ? "输入你的需求（留空则自动生成提示词）..." : "输入文字内容...";
  const textBoxClassName = [
    "mf-workflow-node-textarea block min-h-[220px] min-w-[420px] rounded-[16px] border bg-[#1a1b1e] px-8 py-7 text-[24px] leading-8 text-zinc-100 outline-none placeholder:text-zinc-600",
    "shadow-[0_16px_50px_rgba(0,0,0,0.28)]",
    selected ? "border-[#9b9da7] shadow-[0_0_0_2px_rgba(180,182,194,0.28),0_16px_50px_rgba(0,0,0,0.28)]" : "border-white/18 hover:border-white/32",
  ].join(" ");
  const annotationBoxClassName = [
    "mf-workflow-annotation-box block resize-none rounded-none border-0 bg-transparent p-0 font-extrabold leading-[1.16] outline-none",
    "whitespace-pre-wrap break-words shadow-none",
    selected ? "outline outline-1 outline-offset-4 outline-[var(--mf-annotation-selected-outline)]" : "",
  ].join(" ");
  const annotationTextStyle: CSSProperties = {
    width: annotationFrame.width,
    height: annotationFrame.height,
    fontSize: annotationFontSize,
    lineHeight: 1.16,
  };
  const longImagePreviewHeight =
    isLongImageStitchNode && imageFrameSize && sourceImageWidth && sourceImageHeight
      ? Math.max(imageFrameSize.height, Math.round((imageFrameSize.width * sourceImageHeight) / sourceImageWidth))
      : imageFrameSize?.height;
  const batchGridGap = 24;
  const batchGridColumns = hasImageBatch ? 2 : 1;
  const batchGridRows = hasImageBatch ? Math.ceil(imageBatchArtifacts.length / batchGridColumns) : 1;
  const primaryBatchArtifact = hasImageBatch
    ? imageBatchArtifacts.find((artifact) => artifact.id === imageParams?.sourceImageArtifactId || artifact.url === sourceImageUrl)
    : undefined;
  const stackedBatchArtifacts = hasImageBatch
    ? imageBatchArtifacts.filter((artifact) => artifact.id !== primaryBatchArtifact?.id).slice(0, IMAGE_BATCH_STACK_MAX_VISIBLE)
    : [];
  const hasCollapsedImageBatch = hasImageBatch && !isImageBatchExpanded && Boolean(imageFrameSize);
  const isPortraitImageBatch = Boolean(imageFrameSize && imageFrameSize.height > imageFrameSize.width);
  const sourceImageDimensions = formatImageDimensions(sourceImageWidth, sourceImageHeight);
  const collapsedBatchFrameSize =
    imageFrameSize && hasCollapsedImageBatch
      ? {
          width: imageFrameSize.width + IMAGE_BATCH_STACK_BOUNDING_PADDING,
          height: imageFrameSize.height + IMAGE_BATCH_STACK_BOUNDING_PADDING,
        }
      : null;
  const batchFrameSize =
    imageFrameSize && hasImageBatch && isImageBatchExpanded
      ? {
          width: imageFrameSize.width * batchGridColumns + batchGridGap * (batchGridColumns - 1),
          height: imageFrameSize.height * batchGridRows + batchGridGap * (batchGridRows - 1),
        }
      : collapsedBatchFrameSize ?? imageFrameSize;
  const runningStartedAtMs = useMemo(
    () =>
      typeof data.runningStartedAt === "string" && Number.isFinite(Date.parse(data.runningStartedAt))
        ? Date.parse(data.runningStartedAt)
        : null,
    [data.runningStartedAt]
  );
  const [displayProgress, setDisplayProgress] = useState(0);
  const displayProgressRef = useRef(0);

  const dispatchResizeHistory = useCallback(
    (
      beforeParams: Partial<WorkflowAnnotationParams> | Partial<WorkflowImageParams> | Partial<WorkflowTextParams>,
      label?: string
    ) => {
      window.dispatchEvent(
        new CustomEvent(NODE_RESIZE_HISTORY_EVENT, {
          detail: {
            nodeId: id,
            beforeParams,
            label,
          },
        })
      );
    },
    [id]
  );

  useEffect(() => {
    if (!isNodeRunning) {
      if (displayProgressRef.current !== 0) {
        displayProgressRef.current = 0;
        setDisplayProgress(0);
      }
      return;
    }

    const startedAtMs = runningStartedAtMs ?? Date.now();
    const updateProgress = () => {
      const nextProgress = getRunningProgressPercent(startedAtMs, Date.now());
      if (nextProgress === displayProgressRef.current) return;
      displayProgressRef.current = nextProgress;
      setDisplayProgress(nextProgress);
    };

    updateProgress();
    const timer = window.setInterval(() => {
      updateProgress();
    }, RUNNING_PROGRESS_TICK_MS);
    return () => window.clearInterval(timer);
  }, [isNodeRunning, runningStartedAtMs]);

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
    if (!isTextEditing || data.kind !== "text") return;

    const focusTimer = window.requestAnimationFrame(() => {
      const textArea = textAreaRef.current;
      if (!textArea) return;

      textArea.focus();
      const cursorPosition = textArea.value.length;
      textArea.setSelectionRange(cursorPosition, cursorPosition);
    });

    return () => window.cancelAnimationFrame(focusTimer);
  }, [data.kind, isTextEditing]);

  useEffect(() => {
    if (!isAnnotationEditing || data.kind !== "annotation") return;

    const focusAnnotationTextArea = () => {
      const textArea = annotationTextAreaRef.current;
      if (!textArea) return;

      textArea.focus({ preventScroll: true });
      const cursorPosition = textArea.value.length;
      textArea.setSelectionRange(cursorPosition, cursorPosition);
    };

    const focusTimer = window.requestAnimationFrame(focusAnnotationTextArea);
    const retryTimers = [window.setTimeout(focusAnnotationTextArea, 40), window.setTimeout(focusAnnotationTextArea, 160)];

    return () => {
      window.cancelAnimationFrame(focusTimer);
      retryTimers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [data.kind, isAnnotationEditing]);

  useEffect(() => {
    if (data.kind !== "annotation" || !data.autoFocusAnnotation) return;

    const focusTimer = window.requestAnimationFrame(() => {
      annotationTextBeforeEditRef.current = annotationParams?.text ?? "";
      setIsAnnotationEditing(true);
      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) =>
          node.id === id && node.data.kind === "annotation"
            ? {
                ...node,
                data: {
                  ...node.data,
                  autoFocusAnnotation: undefined,
                },
              }
            : node
        )
      );
    });

    return () => window.cancelAnimationFrame(focusTimer);
  }, [annotationParams?.text, data.autoFocusAnnotation, data.kind, id, reactFlow]);

  useEffect(() => {
    if (selected || !isTextEditing) return;

    const clearTimer = window.requestAnimationFrame(() => {
      setIsTextEditing(false);
    });

    return () => window.cancelAnimationFrame(clearTimer);
  }, [isTextEditing, selected]);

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

  const updateAnnotationText = useCallback(
    (value: string) => {
      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) =>
          node.id === id && node.data.kind === "annotation"
            ? {
                ...node,
                data: {
                  ...node.data,
                  params: {
                    ...(node.data.params as WorkflowAnnotationParams),
                    text: value,
                  },
                },
              }
            : node
        )
      );
    },
    [id, reactFlow]
  );

  const updateAnnotationFrameSize = useCallback(
    (size: { width: number; height: number; fontSize?: number }) => {
      const nextSize = constrainAnnotationFrameSize(size);
      const nextFontSize = size.fontSize === undefined ? null : constrainAnnotationFontSize(size.fontSize);
      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) =>
          node.id === id && node.data.kind === "annotation"
            ? {
                ...node,
                data: {
                  ...node.data,
                  params: {
                    ...(node.data.params as WorkflowAnnotationParams),
                    width: nextSize.width,
                    height: nextSize.height,
                    ...(nextFontSize === null ? {} : { fontSize: nextFontSize }),
                  },
                },
              }
            : node
        )
      );
    },
    [id, reactFlow]
  );

  const startTextResize = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, mode: TextResizeMode) => {
      if (data.kind !== "text" || isNodeRunning) return;

      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      textResizeRef.current = {
        pointerId: event.pointerId,
        mode,
        startX: event.clientX,
        startY: event.clientY,
        startWidth: textFrameWidth,
        startHeight: textFrameHeight,
      };
    },
    [data.kind, isNodeRunning, textFrameHeight, textFrameWidth]
  );

  const moveTextResize = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const resizeState = textResizeRef.current;
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      const nextWidth =
        resizeState.mode === "bottom"
          ? resizeState.startWidth
          : Math.max(TEXT_WIDTH_MIN, resizeState.startWidth + (event.clientX - resizeState.startX));
      const nextHeight = Math.max(TEXT_HEIGHT_MIN, resizeState.startHeight + (event.clientY - resizeState.startY));

      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) =>
          node.id === id && node.data.kind === "text"
            ? {
                ...node,
                data: {
                  ...node.data,
                  params: {
                    ...(node.data.params as WorkflowTextParams),
                    textBoxWidth: nextWidth,
                    textBoxHeight: nextHeight,
                  },
                },
              }
            : node
        )
      );
    },
    [id, reactFlow]
  );

  const stopTextResize = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const resizeState = textResizeRef.current;
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      textResizeRef.current = null;

      if (
        Math.abs(resizeState.startWidth - textFrameWidth) < 3 &&
        Math.abs(resizeState.startHeight - textFrameHeight) < 3
      ) {
        return;
      }

      dispatchResizeHistory(
        {
          textBoxWidth: resizeState.startWidth,
          textBoxHeight: resizeState.startHeight,
        },
        "调整文本节点大小"
      );
    },
    [dispatchResizeHistory, textFrameHeight, textFrameWidth]
  );

  const startTextEditing = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (isNodeRunning) return;
      event.preventDefault();
      event.stopPropagation();
      setIsTextEditing(true);
    },
    [isNodeRunning]
  );

  const stopTextEditing = useCallback(() => {
    setIsTextEditing(false);
  }, []);

  const startAnnotationEditing = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      annotationTextBeforeEditRef.current = annotationParams?.text ?? "";
      setIsAnnotationEditing(true);
    },
    [annotationParams?.text]
  );

  const stopAnnotationEditing = useCallback(() => {
    const beforeText = annotationTextBeforeEditRef.current;
    annotationTextBeforeEditRef.current = null;
    setIsAnnotationEditing(false);
    if (data.kind !== "annotation" || beforeText === null || beforeText === (annotationParams?.text ?? "")) return;

    dispatchResizeHistory({
      text: beforeText,
    }, "编辑文字标注");
  }, [annotationParams?.text, data.kind, dispatchResizeHistory]);

  useEffect(() => {
    if (selected || !isAnnotationEditing) return;

    const clearTimer = window.requestAnimationFrame(() => {
      stopAnnotationEditing();
    });

    return () => window.cancelAnimationFrame(clearTimer);
  }, [isAnnotationEditing, selected, stopAnnotationEditing]);

  useEffect(() => {
    if (!isAnnotationEditing || data.kind !== "annotation") return;

    const handleAnnotationKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.activeElement === annotationTextAreaRef.current) return;
      if (event.key.length !== 1 && event.key !== "Backspace" && event.key !== "Enter") return;

      const textArea = annotationTextAreaRef.current;
      if (!textArea) return;

      event.preventDefault();
      textArea.focus({ preventScroll: true });

      if (event.key.length === 1) {
        updateAnnotationText(`${annotationParams?.text ?? ""}${event.key}`);
        return;
      }

      if (event.key === "Enter") {
        updateAnnotationText(`${annotationParams?.text ?? ""}\n`);
        return;
      }

      updateAnnotationText((annotationParams?.text ?? "").slice(0, -1));
    };

    window.addEventListener("keydown", handleAnnotationKeyDown);
    return () => window.removeEventListener("keydown", handleAnnotationKeyDown);
  }, [annotationParams?.text, data.kind, isAnnotationEditing, updateAnnotationText]);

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

  const updateImageParams = useCallback(
    (params: Partial<WorkflowImageParams>) => {
      reactFlow.setNodes((currentNodes) =>
        currentNodes.map((node) => {
          if (node.id !== id || node.data.kind !== "image" || node.data.status === "running") return node;

          return {
            ...node,
            data: {
              ...node.data,
              params: {
                ...(node.data.params as WorkflowImageParams),
                ...params,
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

  const startAnnotationResize = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>, mode: AnnotationResizeMode) => {
      if (data.kind !== "annotation") return;

      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      annotationResizeStartRef.current = {
        width: annotationFrame.width,
        height: annotationFrame.height,
        fontSize: annotationFontSize,
      };
      annotationResizeRef.current = {
        pointerId: event.pointerId,
        mode,
        startX: event.clientX,
        startY: event.clientY,
        startWidth: annotationFrame.width,
        startHeight: annotationFrame.height,
        startFontSize: annotationFontSize,
      };
    },
    [annotationFontSize, annotationFrame.height, annotationFrame.width, data.kind]
  );

  const moveAnnotationResize = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      const resizeState = annotationResizeRef.current;
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      const deltaX = event.clientX - resizeState.startX;
      const deltaY = event.clientY - resizeState.startY;
      const nextWidth = resizeState.mode === "bottom" ? resizeState.startWidth : resizeState.startWidth + deltaX;
      const nextHeight = resizeState.startHeight + deltaY;
      const widthScale = nextWidth / resizeState.startWidth;
      const heightScale = nextHeight / resizeState.startHeight;
      const nextScale = Math.max(0.1, resizeState.mode === "bottom" ? heightScale : Math.max(widthScale, heightScale));
      updateAnnotationFrameSize({
        width: nextWidth,
        height: nextHeight,
        fontSize: resizeState.startFontSize * nextScale,
      });
    },
    [updateAnnotationFrameSize]
  );

  const stopAnnotationResize = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      const resizeState = annotationResizeRef.current;
      const startSize = annotationResizeStartRef.current;
      if (!resizeState || resizeState.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      annotationResizeRef.current = null;
      annotationResizeStartRef.current = null;

      if (!startSize) return;
      if (
        Math.abs(startSize.width - annotationFrame.width) < 3 &&
        Math.abs(startSize.height - annotationFrame.height) < 3 &&
        Math.abs(startSize.fontSize - annotationFontSize) < 1
      )
        return;
      dispatchResizeHistory({
        width: startSize.width,
        height: startSize.height,
        fontSize: startSize.fontSize,
      }, "调整文字标注大小");
    },
    [annotationFontSize, annotationFrame.height, annotationFrame.width, dispatchResizeHistory]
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

  const requestBatchImageDownload = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>, artifactId: string) => {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(new CustomEvent(NODE_IMAGE_DOWNLOAD_EVENT, { detail: { nodeId: id, artifactId } }));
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

  const requestPrimaryImage = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>, artifactId: string) => {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(new CustomEvent(NODE_IMAGE_SET_PRIMARY_EVENT, { detail: { nodeId: id, artifactId } }));
      setIsImageBatchExpanded(false);
    },
    [id]
  );

  const submitImageRedraw = useCallback(
    (payload: { prompt: string; maskDataUrl: string; maskWidth: number; maskHeight: number; multiplier?: string; processMode?: string }) =>
      new Promise<void>((resolve, reject) => {
        window.dispatchEvent(
          new CustomEvent(NODE_IMAGE_REDRAW_SUBMIT_EVENT, {
            detail: {
              nodeId: id,
              ...payload,
              onComplete: (result: { ok: boolean; error?: string }) => {
                if (result.ok) {
                  resolve();
                  return;
                }
                reject(new Error(result.error || "局部重绘失败"));
              },
            },
          })
        );
      }),
    [id]
  );

  const submitImageExpand = useCallback(
    (payload: {
      prompt: string;
      sourceFrameSize: { width: number; height: number };
      sourceNaturalSize: { width: number; height: number };
      targetFrameRect: { x: number; y: number; width: number; height: number };
      marginsCanvas: { left: number; top: number; right: number; bottom: number };
      aspectRatioPreset: string;
      model: string;
      resolution: WorkflowImageParams["resolution"];
      count: number;
    }) =>
      new Promise<void>((resolve, reject) => {
        window.dispatchEvent(
          new CustomEvent(NODE_IMAGE_EXPAND_SUBMIT_EVENT, {
            detail: {
              nodeId: id,
              ...payload,
              onComplete: (result: { ok: boolean; error?: string }) => {
                if (result.ok) {
                  resolve();
                  return;
                }
                reject(new Error(result.error || "扩图失败"));
              },
            },
          })
        );
      }),
    [id]
  );

  const submitImageCrop = useCallback(
    (payload: {
      sourceFrameSize: { width: number; height: number };
      sourceNaturalSize: { width: number; height: number };
      cropFrameRect: { x: number; y: number; width: number; height: number };
      cropPixelRect: { x: number; y: number; width: number; height: number };
      aspectRatioPreset: string;
    }) =>
      new Promise<void>((resolve, reject) => {
        window.dispatchEvent(
          new CustomEvent(NODE_IMAGE_CROP_SUBMIT_EVENT, {
            detail: {
              nodeId: id,
              ...payload,
              onComplete: (result: { ok: boolean; error?: string }) => {
                if (result.ok) {
                  resolve();
                  return;
                }
                reject(new Error(result.error || "裁剪失败"));
              },
            },
          })
        );
      }),
    [id]
  );

  const toggleImageBatchExpanded = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsImageBatchExpanded((current) => !current);
  }, []);

  return (
    <div
      className="group relative select-none"
      style={
        data.kind === "annotation"
          ? { width: annotationFrame.width }
          : batchFrameSize
            ? { width: batchFrameSize.width, height: batchFrameSize.height }
            : data.kind === "text"
              ? { width: textFrameWidth, height: textFrameHeight }
              : undefined
      }
    >
      <div className={`${data.kind === "annotation" || (data.kind === "image" && !isLongImageStitchNode) ? "hidden " : ""}mb-2 flex items-center gap-2 px-2 text-[15px] font-semibold text-zinc-300`}>
        <TitleIcon className="h-4 w-4 text-zinc-400" />
        <span>{displayTitle}</span>
        {data.kind === "image" && !isLongImageStitchNode ? <span className="ml-auto pr-2 text-xs text-zinc-400">上传</span> : null}
      </div>
      {data.kind === "image" && sourceImageUrl && selected && !isImageGenerating && !isLongImageStitchNode && (!hasImageBatch || !isImageBatchExpanded) && !isRedrawActive && !isExpandActive && !isCropActive ? (
        <ImageToolbar nodeId={id} onDownload={requestImageDownload} onPreview={requestImagePreview} />
      ) : null}
      {data.kind === "image" && sourceImageUrl && selected && !isImageGenerating && isLongImageStitchNode ? (
        <DownloadOnlyToolbar onDownload={requestImageDownload} />
      ) : null}

      {data.kind === "image" && sourceImageUrl && !isLongImageStitchNode && !isImageBatchExpanded && sourceImageDimensions && imageFrameSize ? (
        <div
          className="mf-image-dimension-label pointer-events-none absolute -top-6 z-20 whitespace-nowrap text-[12px] font-medium leading-none tabular-nums"
          style={{ left: imageFrameSize.width, transform: "translateX(-100%)" }}
        >
          {sourceImageDimensions}
        </div>
      ) : null}

      {hasCollapsedImageBatch && imageFrameSize ? (
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          {stackedBatchArtifacts.map((artifact, index) => {
            const depth = stackedBatchArtifacts.length - index;
            const layout = getImageBatchStackLayout(depth, isPortraitImageBatch);

            return (
              <div
                key={artifact.id}
                className={[
                  "mf-image-batch-stack-card absolute overflow-hidden rounded-[17px] border",
                  index === 0 ? "mf-image-batch-stack-card-farthest" : "",
                ].join(" ")}
                style={{
                  width: imageFrameSize.width,
                  height: imageFrameSize.height,
                  left: 0,
                  top: 0,
                  zIndex: index + 1,
                  transform: `translate(${layout.x}px, ${layout.y}px) rotate(${layout.rotation}deg)`,
                  transformOrigin: "50% 50%",
                }}
              >
                <LazyWorkflowImage
                  src={getWorkflowArtifactDisplayImageUrl(artifact)}
                  alt=""
                  fit={shouldContainTallImage(artifact.width, artifact.height) ? "contain" : "cover"}
                />
              </div>
            );
          })}
        </div>
      ) : null}

      <div
        className={[
          data.kind === "text" || data.kind === "annotation" ? "relative rounded-[16px]" : "relative shadow-[0_20px_60px_rgba(0,0,0,0.34)]",
          data.kind === "text" || data.kind === "annotation" ? "" : "mf-workflow-node-frame rounded-[18px] border bg-[#1f1f21]",
          hasCollapsedImageBatch ? "z-10" : "",
          data.kind === "image" && data.highlighted ? "mf-workflow-node-highlighted" : "",
          data.kind !== "text" && data.kind !== "annotation" && !sourceImageUrl
            ? isCompactImagePlaceholder
              ? "px-4 py-5"
              : isShortImagePlaceholder
                ? "px-6 py-5"
                : "px-8 py-7"
            : "",
          data.kind !== "text" && data.kind !== "annotation" && selected ? "border-[#00f0bd] shadow-[0_0_0_1px_rgba(0,240,189,0.75)]" : data.kind !== "text" && data.kind !== "annotation" ? "border-white/8" : "",
        ].join(" ")}
        style={
          data.kind === "annotation"
            ? { width: annotationFrame.width, height: annotationFrame.height }
            : hasCollapsedImageBatch && imageFrameSize
              ? { width: imageFrameSize.width, height: imageFrameSize.height }
              : batchFrameSize
                ? { height: batchFrameSize.height }
                : data.kind === "text"
                  ? { width: textFrameWidth, height: textFrameHeight }
                  : undefined
      }
    >
        {data.kind === "text" && textParams ? (
          <>
            {isTextEditing ? (
              <textarea
                ref={textAreaRef}
                value={textParams.prompt}
                readOnly={isNodeRunning}
                aria-busy={isNodeRunning}
                onChange={(event) => updateTextPrompt(event.target.value)}
                onBlur={stopTextEditing}
                placeholder={textPlaceholder}
                className={[
                  textBoxClassName,
                  "nodrag nowheel",
                  isNodeRunning ? "resize-none cursor-wait" : "resize-none cursor-text",
                ].join(" ")}
                style={{ width: textFrameWidth, height: textFrameHeight }}
              />
            ) : (
              <div
                role="textbox"
                aria-readonly="true"
                aria-label={displayTitle}
                onDoubleClick={startTextEditing}
                className={[
                  textBoxClassName,
                  "overflow-hidden whitespace-pre-wrap break-words",
                  isNodeRunning ? "cursor-wait" : "cursor-grab active:cursor-grabbing",
                ].join(" ")}
                style={{ width: textFrameWidth, height: textFrameHeight }}
              >
                {textParams.prompt.trim() ? (
                  textParams.prompt
                ) : (
                  <span className="mf-workflow-node-text-placeholder">{textPlaceholder}</span>
                )}
              </div>
            )}
            {!isNodeRunning ? (
              <>
                <button
                  type="button"
                  aria-label="向下拉伸文本节点"
                  onPointerDown={(event) => startTextResize(event, "bottom")}
                  onPointerMove={moveTextResize}
                  onPointerUp={stopTextResize}
                  onPointerCancel={stopTextResize}
                  className={`mf-image-resize-control mf-node-selection-control nodrag nopan absolute -bottom-2 left-1/2 z-20 flex h-5 w-16 -translate-x-1/2 cursor-ns-resize items-center justify-center rounded-full border opacity-0 transition ${selected ? "opacity-100" : "group-hover:opacity-100"}`}
                >
                  <span className="h-0.5 w-8 rounded-full bg-[var(--mf-image-control-muted)]" />
                </button>
                <button
                  type="button"
                  aria-label="右下角拉伸文本节点"
                  onPointerDown={(event) => startTextResize(event, "corner")}
                  onPointerMove={moveTextResize}
                  onPointerUp={stopTextResize}
                  onPointerCancel={stopTextResize}
                  className={`mf-image-resize-control mf-node-selection-control nodrag nopan absolute -bottom-2 -right-2 z-20 flex h-7 w-7 cursor-nwse-resize items-center justify-center rounded-full border opacity-0 transition ${selected ? "opacity-100" : "group-hover:opacity-100"}`}
                >
                  <Maximize2 className="h-3.5 w-3.5 rotate-90" />
                </button>
              </>
            ) : null}
          </>
        ) : data.kind === "annotation" && annotationParams && isAnnotationEditing ? (
          <textarea
            ref={annotationTextAreaRef}
            autoFocus
            value={annotationParams.text}
            onChange={(event) => updateAnnotationText(event.target.value)}
            onBlur={stopAnnotationEditing}
            placeholder="输入标注..."
            className={[annotationBoxClassName, "nodrag nowheel h-full w-full resize-none cursor-text"].join(" ")}
            style={annotationTextStyle}
          />
        ) : data.kind === "annotation" && annotationParams ? (
          <div
            role="textbox"
            aria-readonly="true"
            aria-label="文字标注"
            onDoubleClick={startAnnotationEditing}
            className={[annotationBoxClassName, "h-full w-full overflow-hidden cursor-grab active:cursor-grabbing"].join(" ")}
            style={annotationTextStyle}
          >
            {annotationParams.text.trim() ? (
              annotationParams.text
            ) : (
              <span className="mf-workflow-annotation-placeholder">双击输入标注</span>
            )}
          </div>
        ) : sourceImageUrl ? (
          <>
            {isLongImageStitchNode ? (
              <>
                <div className="nowheel h-full w-full overflow-y-auto overflow-x-hidden rounded-[17px] bg-zinc-950/70 overscroll-contain">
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
            ) : hasImageBatch && imageFrameSize ? (
              <>
                {isImageBatchExpanded ? (
                  <div
                    className="grid h-full w-full"
                    style={{
                      gridTemplateColumns: `repeat(${batchGridColumns}, ${imageFrameSize.width}px)`,
                      gridAutoRows: `${imageFrameSize.height}px`,
                      gap: batchGridGap,
                    }}
                  >
                    {imageBatchArtifacts.map((artifact) => {
                      const isPrimaryArtifact = artifact.id === imageParams?.sourceImageArtifactId || artifact.url === sourceImageUrl;
                      const batchActionTopClass = isPrimaryArtifact ? "top-[68px]" : "top-4";
                      const artifactDimensions = formatImageDimensions(
                        artifact.width ?? (isPrimaryArtifact ? sourceImageWidth : undefined),
                        artifact.height ?? (isPrimaryArtifact ? sourceImageHeight : undefined)
                      );

                      return (
                        <div key={artifact.id} className="relative" style={{ width: imageFrameSize.width, height: imageFrameSize.height }}>
                          {artifactDimensions ? (
                            <div className="mf-image-dimension-label pointer-events-none absolute -top-6 right-0 z-20 whitespace-nowrap text-[12px] font-medium leading-none tabular-nums">
                              {artifactDimensions}
                            </div>
                          ) : null}
                          <div
                            className={[
                              "mf-image-batch-grid-card group/image relative h-full w-full overflow-hidden rounded-[17px]",
                              isPrimaryArtifact ? "mf-image-batch-primary ring-2" : "",
                            ].join(" ")}
                          >
                            <LazyWorkflowImage
                              src={getWorkflowArtifactDisplayImageUrl(artifact)}
                              alt={artifact.label || data.title}
                              fit={shouldContainTallImage(artifact.width, artifact.height) ? "contain" : "cover"}
                            />
                            {isPrimaryArtifact ? (
                              <button
                                type="button"
                                onClick={toggleImageBatchExpanded}
                                className="mf-image-batch-toggle nodrag nopan absolute right-3 top-3 z-20 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-sm font-semibold backdrop-blur transition"
                                aria-label="收起多图结果"
                              >
                                <ChevronDown className="h-4 w-4" />
                                {imageBatchArtifacts.length}张
                              </button>
                            ) : null}
                            <div className={`nodrag nopan absolute right-4 ${batchActionTopClass} flex items-center gap-2 opacity-0 transition group-hover/image:opacity-100`}>
                              <button
                                type="button"
                                disabled={isPrimaryArtifact}
                                onClick={(event) => requestPrimaryImage(event, artifact.id)}
                                className="mf-image-batch-action rounded-full border px-4 py-2 text-[13px] font-semibold backdrop-blur transition disabled:cursor-default disabled:text-[var(--mf-accent)]"
                              >
                                {isPrimaryArtifact ? "主图" : "设为主图"}
                              </button>
                              <button
                                type="button"
                                aria-label="下载图片"
                                onClick={(event) => requestBatchImageDownload(event, artifact.id)}
                                className="mf-image-batch-action flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur transition"
                              >
                                <Download className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <LazyWorkflowImage
                    src={displayImageUrl ?? sourceImageUrl}
                    alt={sourceImageName || data.title}
                    fit={shouldContainSourceImage ? "contain" : "cover"}
                    className="rounded-[17px] bg-zinc-950/70"
                  />
                )}
                {!isImageBatchExpanded ? (
                  <button
                    type="button"
                    onClick={toggleImageBatchExpanded}
                    className="mf-image-batch-toggle nodrag nopan absolute right-3 top-3 z-20 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-sm font-semibold backdrop-blur transition"
                    aria-label="展开多图结果"
                  >
                    <Maximize2 className="h-4 w-4" />
                    {imageBatchArtifacts.length}张
                  </button>
                ) : null}
              </>
            ) : (
              <LazyWorkflowImage
                src={displayImageUrl ?? sourceImageUrl}
                alt={sourceImageName || data.title}
                fit={shouldContainSourceImage ? "contain" : "cover"}
                className="rounded-[17px] bg-zinc-950/70"
              />
            )}
            {isRedrawActive && imageFrameSize && sourceImageWidth && sourceImageHeight && imageParams ? (
              <ImageRedrawOverlay
                frameSize={imageFrameSize}
                naturalSize={{ width: sourceImageWidth, height: sourceImageHeight }}
                imageParams={imageParams}
                onExit={() => {
                  window.dispatchEvent(new CustomEvent(NODE_IMAGE_REDRAW_EXIT_EVENT, { detail: { nodeId: id } }));
                }}
                onUpdateParams={updateImageParams}
                onSubmit={submitImageRedraw}
              />
            ) : null}
            {isExpandActive && imageFrameSize && sourceImageWidth && sourceImageHeight && imageParams ? (
              <ImageExpandOverlay
                frameSize={imageFrameSize}
                naturalSize={{ width: sourceImageWidth, height: sourceImageHeight }}
                imageParams={imageParams}
                onExit={() => {
                  window.dispatchEvent(new CustomEvent(NODE_IMAGE_EXPAND_EXIT_EVENT, { detail: { nodeId: id } }));
                }}
                onUpdateParams={updateImageParams}
                onSubmit={submitImageExpand}
              />
            ) : null}
            {isCropActive && imageFrameSize && sourceImageWidth && sourceImageHeight ? (
              <ImageCropOverlay
                frameSize={imageFrameSize}
                naturalSize={{ width: sourceImageWidth, height: sourceImageHeight }}
                onExit={() => {
                  window.dispatchEvent(new CustomEvent(NODE_IMAGE_CROP_EXIT_EVENT, { detail: { nodeId: id } }));
                }}
                onSubmit={submitImageCrop}
              />
            ) : null}
            {!hasImageBatch && !isRedrawActive && !isExpandActive && !isCropActive ? (
            <div className="absolute bottom-5 left-5 right-5 flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/45 px-2.5 py-1.5 text-[11px] text-zinc-200 backdrop-blur">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#52ffd5]" />
              <span className="min-w-0 truncate">{sourceImageName || "已加载图片"}</span>
            </div>
            ) : null}
            {imageFrameSize && !isRedrawActive && !isExpandActive && !isCropActive ? (
              <>
                <button
                  type="button"
                  aria-label="向下等比缩放图片"
                  onPointerDown={(event) => startImageResize(event, "bottom")}
                  onPointerMove={moveImageResize}
                  onPointerUp={stopImageResize}
                  onPointerCancel={stopImageResize}
                  className={`mf-image-resize-control mf-node-selection-control nodrag nopan absolute -bottom-2 left-1/2 z-20 flex h-5 w-16 -translate-x-1/2 cursor-ns-resize items-center justify-center rounded-full border opacity-0 transition ${selected ? "opacity-100" : "group-hover:opacity-100"}`}
                >
                  <span className="h-0.5 w-8 rounded-full bg-[var(--mf-image-control-muted)]" />
                </button>
                <button
                  type="button"
                  aria-label="右下角等比缩放图片"
                  onPointerDown={(event) => startImageResize(event, "corner")}
                  onPointerMove={moveImageResize}
                  onPointerUp={stopImageResize}
                  onPointerCancel={stopImageResize}
                  className={`mf-image-resize-control mf-node-selection-control nodrag nopan absolute -bottom-2 -right-2 z-20 flex h-7 w-7 cursor-nwse-resize items-center justify-center rounded-full border opacity-0 transition ${selected ? "opacity-100" : "group-hover:opacity-100"}`}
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

        {data.kind === "annotation" ? (
          <>
            <button
              type="button"
              aria-label="调整文字标注大小"
              onPointerDown={(event) => startAnnotationResize(event, "corner")}
              onPointerMove={moveAnnotationResize}
              onPointerUp={stopAnnotationResize}
              onPointerCancel={stopAnnotationResize}
              className={`mf-node-selection-control nodrag nopan absolute -bottom-4 -right-4 z-20 flex h-4 w-4 cursor-nwse-resize items-center justify-center rounded-sm border border-[var(--mf-annotation-selected-outline)] bg-[var(--mf-canvas-bg)] text-[var(--mf-annotation-selected-outline)] opacity-0 shadow-none transition ${selected ? "opacity-100" : "group-hover:opacity-100"}`}
            >
              <Maximize2 className="h-2.5 w-2.5 rotate-90" />
            </button>
          </>
        ) : (
          <>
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
          </>
        )}
      </div>
    </div>
  );
}

function areWorkflowNodePropsEqual(previous: NodeProps<WorkflowCanvasNode>, next: NodeProps<WorkflowCanvasNode>) {
  return previous.id === next.id && previous.selected === next.selected && previous.data === next.data;
}

export default memo(WorkflowNode, areWorkflowNodePropsEqual);
