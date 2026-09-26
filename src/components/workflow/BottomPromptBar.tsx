"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUp, Camera, ChevronDown, FileText, ImageIcon, Layers3, LoaderCircle, Maximize2, Plus, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { useApiSettingsModelOptions, type WorkflowApiModelOption } from "./api-settings/use-api-settings-model-options";
import { DETAIL_PAGE_STITCH_WORKFLOW_ROLE } from "./workflow-detail-page-template";
import type { WorkflowCanvasNode, WorkflowImageParams, WorkflowNodeParams, WorkflowNodeReference, WorkflowTextParams } from "./workflow-types";

type BottomPromptBarProps = {
  selectedNode: WorkflowCanvasNode;
  onUpdateParams: (params: Partial<WorkflowNodeParams>) => void;
  onRunCheck: () => void;
  onPickImage?: () => void;
  onRemoveReference?: (sourceNodeId: string) => void;
  onReorderReferences?: (fromIndex: number, toIndex: number) => void;
  onUpdatePromptHeight?: (height: number) => void;
  resizeScale?: number;
};

const IMAGE_PROMPT_MIN_HEIGHT = 48;
const IMAGE_PROMPT_MAX_HEIGHT = 280;
const aspectRatios = ["自适应", "1:1", "9:16", "16:9", "3:4", "4:3", "3:2", "2:3", "4:5", "5:4", "21:9"];
const resolutions: WorkflowImageParams["resolution"][] = ["1k", "2k", "4k"];
const qualityOptions: Array<{ value: WorkflowImageParams["quality"]; label: string }> = [
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
];
const imageCountOptions = [
  { value: "1x", label: "1张" },
  { value: "2x", label: "2张" },
  { value: "4x", label: "4张" },
  { value: "8x", label: "8张" },
] as const;

function clampImagePromptHeight(height?: number) {
  if (!height || !Number.isFinite(height)) return IMAGE_PROMPT_MIN_HEIGHT;
  return Math.min(IMAGE_PROMPT_MAX_HEIGHT, Math.max(IMAGE_PROMPT_MIN_HEIGHT, Math.round(height)));
}

function getRatioIconClass(ratio: string) {
  if (ratio === "自适应" || ratio === "1:1") return "h-3.5 w-3.5";
  if (ratio === "9:16" || ratio === "3:4" || ratio === "2:3") return "h-4 w-2.5";
  if (ratio === "16:9" || ratio === "4:3" || ratio === "3:2" || ratio === "21:9") return "h-2.5 w-4";
  return "h-3 w-4";
}

function ReferenceChip({
  reference,
  label,
  onRemove,
  dragIndex,
  isDragging,
  isDropTarget,
}: {
  reference: WorkflowNodeReference;
  label: string;
  onRemove?: (sourceNodeId: string) => void;
  dragIndex?: number;
  isDragging?: boolean;
  isDropTarget?: boolean;
}) {
  return (
    <div
      data-reference-chip={dragIndex}
      className={[
        "group/reference relative flex h-12 min-w-[54px] max-w-[180px] items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-2 text-xs text-zinc-300",
        dragIndex === undefined ? "" : "cursor-grab active:cursor-grabbing",
        isDragging ? "opacity-50" : "",
        isDropTarget ? "border-[#52ffd5]/70 ring-1 ring-[#52ffd5]/50" : "",
      ].join(" ")}
    >
      {reference.imageUrl ? (
        <div
          className="h-9 w-9 shrink-0 rounded-md bg-zinc-950 bg-cover bg-center"
          style={{ backgroundImage: `url(${reference.imageUrl})` }}
        />
      ) : (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white/8 text-zinc-400">
          {reference.sourceNodeKind === "image" ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
        </div>
      )}
      <div className="min-w-0">
        <div className="truncate font-medium text-zinc-100">{label}</div>
        <div className="truncate text-[11px] text-zinc-500">@{reference.title}</div>
      </div>
      {onRemove ? (
        <button
          type="button"
          data-reference-remove
          aria-label="移除上游节点"
          title="移除上游节点"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRemove(reference.sourceNodeId);
          }}
          className="absolute right-1 top-1 flex h-[18px] w-[18px] items-center justify-center rounded-full border border-white/20 bg-[#202123]/95 text-zinc-300 opacity-0 shadow-[0_6px_14px_rgba(0,0,0,0.32)] transition hover:border-[#52ffd5]/70 hover:text-[#52ffd5] focus-visible:opacity-100 group-hover/reference:opacity-100"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      ) : null}
    </div>
  );
}

function getReferenceChipLabel(references: WorkflowNodeReference[], index: number) {
  const reference = references[index];
  if (!reference || reference.sourceNodeKind !== "image") return reference?.label ?? "";
  const imageIndex = references.slice(0, index + 1).filter((candidate) => candidate.sourceNodeKind === "image").length;
  return `图${imageIndex}`;
}

function getOptionKey(option: WorkflowApiModelOption) {
  return `${option.providerId ?? "legacy"}:${option.model}`;
}

function isGptImage2Model(model: string) {
  const normalized = model.trim().toLowerCase().replace(/\s+/g, "-");
  return normalized === "gpt-image-2" || normalized.startsWith("gpt-image-2-") || normalized.startsWith("gpt-image-2_");
}

function createLocalModelOption(
  model: string,
  capability: WorkflowApiModelOption["capability"],
  providerId?: string
): WorkflowApiModelOption {
  return {
    providerId,
    model,
    label: model,
    capability,
  };
}

export default function BottomPromptBar({
  selectedNode,
  onUpdateParams,
  onRunCheck,
  onPickImage,
  onRemoveReference,
  onReorderReferences,
  onUpdatePromptHeight,
  resizeScale = 1,
}: BottomPromptBarProps) {
  const isImage = selectedNode.data.kind === "image";
  const imageParams = selectedNode.data.params as WorkflowImageParams;
  const textParams = selectedNode.data.params as WorkflowTextParams;
  const apiModelOptions = useApiSettingsModelOptions();
  const references = selectedNode.data.references ?? [];
  const isLongImageStitchNode = isImage && selectedNode.data.workflowRole === DETAIL_PAGE_STITCH_WORKFLOW_ROLE;
  const isReversePromptTextNode = !isImage && textParams.mode === "reverse-prompt";
  const modelRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const countRef = useRef<HTMLDivElement | null>(null);
  const imagePromptResizeRef = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const referenceListRef = useRef<HTMLDivElement | null>(null);
  const referenceDragRef = useRef<{ pointerId: number; fromIndex: number; overIndex: number } | null>(null);
  const [referenceDrag, setReferenceDrag] = useState<{ fromIndex: number; overIndex: number } | null>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [countOpen, setCountOpen] = useState(false);
  const isRunning = selectedNode.data.status === "running";
  // 只有普通图片节点支持拖动调整参考图顺序（长图拼接节点按画布位置排序，不依赖引用顺序）。
  const canReorderReferences =
    isImage && !isLongImageStitchNode && references.length > 1 && !isRunning && Boolean(onReorderReferences);
  const selectedProviderId = isImage ? imageParams.providerId : textParams.providerId;
  const selectedRawModel = (isImage ? imageParams.model : textParams.model) || (isImage ? "gpt-image-2" : "全能语言模型G3");
  const modelOptions = useMemo(() => {
    const sourceOptions = isImage ? apiModelOptions.imageModels : apiModelOptions.textModels;
    const hasSelected = sourceOptions.some((option) => option.model === selectedRawModel && (option.providerId ?? "") === (selectedProviderId ?? ""));
    if (hasSelected) return sourceOptions;
    if (isImage) return sourceOptions;
    return [createLocalModelOption(selectedRawModel, "chat", selectedProviderId), ...sourceOptions];
  }, [apiModelOptions.imageModels, apiModelOptions.textModels, isImage, selectedProviderId, selectedRawModel]);
  const selectedOption =
    modelOptions.find((option) => option.model === selectedRawModel && (option.providerId ?? "") === (selectedProviderId ?? "")) ??
    modelOptions.find((option) => option.model === selectedRawModel) ??
    modelOptions[0];
  const selectedModel = selectedOption?.label ?? selectedRawModel;
  const supportsImageQualityControl = isImage && (selectedOption?.supportsImageQuality ?? isGptImage2Model(selectedRawModel));
  const qualityLabel = qualityOptions.find((option) => option.value === imageParams.quality)?.label ?? "高";
  const imageCountLabel = imageCountOptions.find((option) => option.value === imageParams.multiplier)?.label ?? "1张";
  const imagePromptHeight = clampImagePromptHeight(imageParams.promptBoxHeight);
  const closeModelFromPanel = (target: EventTarget | null) => {
    if (!modelOpen || !(target instanceof Node)) return;
    if (modelRef.current?.contains(target)) return;
    setModelOpen(false);
  };
  const closeSettingsFromPanel = (target: EventTarget | null) => {
    if (!settingsOpen || !(target instanceof Node)) return;
    if (settingsRef.current?.contains(target)) return;
    setSettingsOpen(false);
  };
  const closeCountFromPanel = (target: EventTarget | null) => {
    if (!countOpen || !(target instanceof Node)) return;
    if (countRef.current?.contains(target)) return;
    setCountOpen(false);
  };
  const updateImageSettings = (params: Partial<WorkflowImageParams>) => {
    onUpdateParams(params);
  };
  const updateModel = (option: WorkflowApiModelOption) => {
    onUpdateParams({ model: option.model, providerId: option.providerId });
    setModelOpen(false);
  };

  useEffect(() => {
    if (!isImage || !apiModelOptions.loaded) return;
    const hasSelectedImageModel = apiModelOptions.imageModels.some(
      (option) => option.model === selectedRawModel && (option.providerId ?? "") === (selectedProviderId ?? "")
    );
    if (hasSelectedImageModel) return;

    const firstAvailableModel = apiModelOptions.imageModels[0];
    if (!firstAvailableModel) return;
    onUpdateParams({ model: firstAvailableModel.model, providerId: firstAvailableModel.providerId });
  }, [apiModelOptions.imageModels, apiModelOptions.loaded, isImage, onUpdateParams, selectedProviderId, selectedRawModel]);

  const startImagePromptResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!isImage) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    imagePromptResizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: imagePromptHeight,
    };
  };
  const moveImagePromptResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const resizeState = imagePromptResizeRef.current;
    if (!resizeState || resizeState.pointerId !== event.pointerId) return;

    event.preventDefault();
    event.stopPropagation();
    const scale = resizeScale > 0 ? resizeScale : 1;
    onUpdatePromptHeight?.(clampImagePromptHeight(resizeState.startHeight + (event.clientY - resizeState.startY) / scale));
  };
  const stopImagePromptResize = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const resizeState = imagePromptResizeRef.current;
    if (!resizeState || resizeState.pointerId !== event.pointerId) return;

    event.preventDefault();
    event.stopPropagation();
    const scale = resizeScale > 0 ? resizeScale : 1;
    const nextHeight = clampImagePromptHeight(resizeState.startHeight + (event.clientY - resizeState.startY) / scale);
    imagePromptResizeRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    onUpdatePromptHeight?.(nextHeight);
  };

  const handleReferencePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest("[data-reference-remove]")) return;
    const chip = target.closest<HTMLElement>("[data-reference-chip]");
    if (!chip) return;
    const index = Number(chip.dataset.referenceChip);
    if (!Number.isInteger(index)) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    referenceDragRef.current = { pointerId: event.pointerId, fromIndex: index, overIndex: index };
    setReferenceDrag({ fromIndex: index, overIndex: index });
  };
  const handleReferencePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = referenceDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    event.preventDefault();
    event.stopPropagation();
    const container = referenceListRef.current;
    if (!container) return;
    const chips = Array.from(container.querySelectorAll<HTMLElement>("[data-reference-chip]"));
    if (!chips.length) return;

    let overIndex = chips.length - 1;
    for (let index = 0; index < chips.length; index += 1) {
      const rect = chips[index].getBoundingClientRect();
      if (event.clientX < rect.left + rect.width / 2) {
        overIndex = index;
        break;
      }
    }
    if (drag.overIndex === overIndex) return;

    referenceDragRef.current = { ...drag, overIndex };
    setReferenceDrag({ fromIndex: drag.fromIndex, overIndex });
  };
  const handleReferencePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = referenceDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    referenceDragRef.current = null;
    setReferenceDrag(null);
    if (drag.fromIndex !== drag.overIndex) onReorderReferences?.(drag.fromIndex, drag.overIndex);
  };

  useEffect(() => {
    if (!modelOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (modelRef.current?.contains(event.target)) return;
      setModelOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [modelOpen]);

  useEffect(() => {
    if (!settingsOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (settingsRef.current?.contains(event.target)) return;
      setSettingsOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [settingsOpen]);

  useEffect(() => {
    if (!countOpen) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (countRef.current?.contains(event.target)) return;
      setCountOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [countOpen]);

  if (isLongImageStitchNode) {
    return (
      <div className="mf-prompt-bar pointer-events-auto w-full rounded-2xl border border-white/10 bg-[#202123]/96 text-zinc-200 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl">
        <div className="min-h-[88px] px-3 py-3">
          {references.length > 0 ? (
            <div className="mb-2 flex items-center gap-2 overflow-x-auto pr-8">
              {references.map((reference, index) => (
                <ReferenceChip key={reference.id} reference={reference} label={getReferenceChipLabel(references, index)} onRemove={onRemoveReference} />
              ))}
            </div>
          ) : null}
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Layers3 className="h-4 w-4 text-[#52ffd5]" />
              本地长图拼接
            </div>
            <p className="mt-1 text-sm leading-6 text-zinc-400">
              把多个已出图的图片节点连到这里，运行后会按画布从上到下的顺序纵向拼成长图。
            </p>
          </div>
        </div>

        <div className="flex min-h-[46px] items-center gap-2 border-t border-white/8 px-3 py-1.5">
          <div className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-white/8 px-2.5 py-1.5 text-[13px] font-semibold text-zinc-200">
            <Layers3 className="h-3.5 w-3.5 text-[#52ffd5]" />
            {references.length > 0 ? `已连接 ${references.length} 个上游图片节点` : "等待连接上游图片节点"}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onRunCheck}
              disabled={isRunning}
              className={`flex h-9 w-9 items-center justify-center rounded-full border border-white/35 bg-white text-zinc-950 shadow-[0_8px_26px_rgba(255,255,255,0.16)] transition hover:scale-105 hover:bg-zinc-100 active:scale-95 disabled:cursor-wait ${
                isRunning ? "bg-[#8bffdf] text-zinc-950 shadow-[0_0_24px_rgba(82,255,213,0.28)]" : ""
              }`}
              aria-label={isRunning ? "正在拼接" : "运行拼接"}
            >
              {isRunning ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="mf-prompt-bar pointer-events-auto w-full rounded-2xl border border-white/10 bg-[#202123]/96 text-zinc-200 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl"
      onPointerDownCapture={(event) => {
        closeModelFromPanel(event.target);
        closeSettingsFromPanel(event.target);
        closeCountFromPanel(event.target);
      }}
    >
      <div className="min-h-[88px] px-3 py-3">
        {references.length > 0 ? (
          <div
            ref={referenceListRef}
            className="mb-2 flex select-none items-center gap-2 overflow-x-auto pr-8"
            onPointerDown={canReorderReferences ? handleReferencePointerDown : undefined}
            onPointerMove={canReorderReferences ? handleReferencePointerMove : undefined}
            onPointerUp={canReorderReferences ? handleReferencePointerUp : undefined}
            onPointerCancel={canReorderReferences ? handleReferencePointerUp : undefined}
          >
            {references.map((reference, index) => (
              <ReferenceChip
                key={reference.id}
                reference={reference}
                label={getReferenceChipLabel(references, index)}
                onRemove={onRemoveReference}
                dragIndex={canReorderReferences ? index : undefined}
                isDragging={referenceDrag?.fromIndex === index}
                isDropTarget={Boolean(referenceDrag && referenceDrag.overIndex === index && referenceDrag.fromIndex !== index)}
              />
            ))}
          </div>
        ) : null}
        <div className="flex items-start gap-3">
          {isImage ? (
            <button
              type="button"
              onClick={onPickImage}
              className="flex h-12 w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-white/10 text-[11px] text-zinc-500 transition hover:bg-white/6 hover:text-zinc-300"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="leading-4">{imageParams.sourceImageName ? "替换" : "添加"}</span>
            </button>
          ) : null}
          <div className="relative flex-1" style={isImage ? { height: imagePromptHeight } : undefined}>
            <textarea
              value={isImage ? imageParams.prompt : textParams.prompt}
              onChange={(event) => onUpdateParams({ prompt: event.target.value })}
              placeholder={
                isImage
                  ? references.length > 0
                    ? "描述你想要生成的画面内容，按 / 呼出指令，@ 可引用素材"
                  : "描述你想要生成的内容，使用 @ 可快速引用上传的文件，按 / 呼出指令"
                  : isReversePromptTextNode
                    ? "输入你的需求（留空则自动生成提示词），例如：提取图片风格、生成绘画提示词..."
                    : "输入文字内容或提示词..."
              }
              className={[
                "block min-h-[48px] w-full resize-none rounded-xl border border-transparent bg-transparent px-1 py-1.5 text-[14px] leading-6 text-zinc-200 outline-none placeholder:text-zinc-500 focus:border-white/10 focus:bg-white/[0.03]",
                isImage ? "h-full overflow-auto pr-8" : "",
              ].join(" ")}
            />
            {isImage ? (
              <button
                type="button"
                aria-label="上下拉伸提示词输入框"
                title="上下拉伸提示词输入框"
                onPointerDown={startImagePromptResize}
                onPointerMove={moveImagePromptResize}
                onPointerUp={stopImagePromptResize}
                onPointerCancel={stopImagePromptResize}
                className="mf-prompt-resize-grip nodrag nopan absolute bottom-1.5 right-1.5 flex h-7 w-7 cursor-ns-resize items-center justify-center rounded-lg border transition hover:border-[#52ffd5]/60 hover:text-[#52ffd5]"
              >
                <span className="flex flex-col gap-0.5">
                  <span className="h-0.5 w-3 rounded-full bg-current" />
                  <span className="h-0.5 w-3 rounded-full bg-current" />
                </span>
              </button>
            ) : null}
          </div>
          {references.length > 0 ? (
            <button type="button" className="rounded-md p-1.5 text-zinc-500 hover:bg-white/8 hover:text-zinc-200" title="展开引用素材">
              <Maximize2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-[46px] items-center gap-2 border-t border-white/8 px-3 py-1.5">
        <div ref={modelRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setModelOpen((open) => !open);
              setSettingsOpen(false);
              setCountOpen(false);
            }}
            className="flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2 py-1.5 text-[13px] font-semibold outline-none transition hover:bg-white/7"
            aria-haspopup="listbox"
            aria-expanded={modelOpen}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="max-w-[188px] truncate">{selectedModel}</span>
            <ChevronDown className={["h-3.5 w-3.5 text-zinc-500 transition", modelOpen ? "rotate-180" : ""].join(" ")} />
          </button>
          {modelOpen ? (
            <div className="absolute bottom-[calc(100%+8px)] left-0 z-40 min-w-full overflow-hidden rounded-xl border border-white/10 bg-[#242424]/98 py-1 text-sm font-semibold text-zinc-300 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl" role="listbox">
              {modelOptions.map((option) => (
                <button
                  key={getOptionKey(option)}
                  type="button"
                  onClick={() => updateModel(option)}
                  className={`block w-full whitespace-nowrap px-3 py-2 text-left transition ${
                    getOptionKey(selectedOption ?? option) === getOptionKey(option) ? "bg-white/12 text-white" : "hover:bg-white/8 hover:text-white"
                  }`}
                  role="option"
                  aria-selected={getOptionKey(selectedOption ?? option) === getOptionKey(option)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {isImage ? (
          <>
            <div ref={settingsRef} className="relative">
              <button
                type="button"
                onClick={() => setSettingsOpen((open) => !open)}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-white/8 px-2 py-1.5 text-[13px] outline-none hover:bg-white/12"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {imageParams.aspectRatio} · {qualityLabel} · {imageParams.resolution.toUpperCase()}
                <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
              </button>
              {settingsOpen ? (
                <div className="absolute bottom-[calc(100%+10px)] left-0 z-40 w-[356px] rounded-2xl border border-white/10 bg-[#242424]/98 p-3 text-zinc-300 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl">
                  <div className="mb-3 text-sm font-semibold text-zinc-400">分辨率</div>
                  <div className="mb-4 grid grid-cols-3 gap-2">
                    {resolutions.map((resolution) => (
                      <button
                        key={resolution}
                        type="button"
                        onClick={() => updateImageSettings({ resolution })}
                        className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
                          imageParams.resolution === resolution ? "border-white/70 bg-white/12 text-white" : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                        }`}
                      >
                        {resolution.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <div className="mb-3 text-sm font-semibold text-zinc-400">比例</div>
                  <div className="grid grid-cols-5 gap-2">
                    {aspectRatios.map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => updateImageSettings({ aspectRatio: ratio })}
                        className={`flex h-16 flex-col items-center justify-center gap-1 rounded-lg border text-xs ${
                          imageParams.aspectRatio === ratio ? "border-white/70 bg-white/12 text-white" : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                        }`}
                      >
                        <span className={`block rounded-[2px] border border-current ${getRatioIconClass(ratio)}`} />
                        {ratio}
                      </button>
                    ))}
                  </div>
                  <div className={`mb-3 mt-4 text-sm font-semibold ${supportsImageQualityControl ? "text-zinc-400" : "text-zinc-600"}`}>图像质量</div>
                  <div className={`grid grid-cols-3 gap-2 ${supportsImageQualityControl ? "" : "opacity-60"}`}>
                    {qualityOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        disabled={!supportsImageQualityControl}
                        title={supportsImageQualityControl ? undefined : "当前模型不使用图像质量参数"}
                        onClick={() => updateImageSettings({ quality: option.value })}
                        className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
                          !supportsImageQualityControl
                            ? imageParams.quality === option.value
                              ? "cursor-not-allowed border-white/15 bg-white/[0.04] text-zinc-500"
                              : "cursor-not-allowed border-white/8 bg-white/[0.02] text-zinc-600"
                            : imageParams.quality === option.value
                              ? "border-white/70 bg-white/12 text-white"
                              : "border-white/10 bg-white/[0.03] text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onUpdateParams({ cameraControl: !imageParams.cameraControl })}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2 py-1.5 text-[13px] ${
                imageParams.cameraControl ? "border-[#00d7aa]/50 bg-[#00d7aa]/16 text-[#52ffd5]" : "border-white/12 hover:bg-white/8"
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              摄影机控制
            </button>
            <button
              type="button"
              onClick={() => onUpdateParams({ panorama: !imageParams.panorama })}
              className={`whitespace-nowrap rounded-xl border px-2 py-1.5 text-[13px] ${
                imageParams.panorama ? "border-[#00d7aa]/50 bg-[#00d7aa]/16 text-[#52ffd5]" : "border-white/12 hover:bg-white/8"
              }`}
            >
              全景图
            </button>
            <div ref={countRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setCountOpen((open) => !open);
                  setSettingsOpen(false);
                }}
                disabled={isRunning}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-white/8 px-2 py-1.5 text-[13px] font-semibold outline-none transition hover:bg-white/12 disabled:cursor-wait disabled:opacity-70"
                title="选择本次生成张数"
              >
                {imageCountLabel}
                <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
              </button>
              {countOpen ? (
                <div className="absolute bottom-[calc(100%+8px)] right-0 z-40 w-20 overflow-hidden rounded-xl border border-white/10 bg-[#242424]/98 py-1 text-center text-sm font-semibold text-zinc-300 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl">
                  {imageCountOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        updateImageSettings({ multiplier: option.value });
                        setCountOpen(false);
                      }}
                      className={`block w-full px-3 py-2 transition ${
                        imageParams.multiplier === option.value ? "bg-white/12 text-white" : "hover:bg-white/8 hover:text-white"
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onRunCheck}
            disabled={isRunning}
            className={`flex h-9 w-9 items-center justify-center rounded-full border border-white/35 bg-white text-zinc-950 shadow-[0_8px_26px_rgba(255,255,255,0.16)] transition hover:scale-105 hover:bg-zinc-100 active:scale-95 disabled:cursor-wait ${
              isRunning ? "bg-[#8bffdf] text-zinc-950 shadow-[0_0_24px_rgba(82,255,213,0.28)]" : ""
            }`}
            aria-label={isRunning ? "正在运行" : "运行"}
          >
            {isRunning ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
