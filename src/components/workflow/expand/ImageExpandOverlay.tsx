"use client";

import { ArrowUp, ChevronDown, LoaderCircle, Maximize2, Sparkles, X } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useApiSettingsModelOptions, type WorkflowApiModelOption } from "../api-settings/use-api-settings-model-options";
import type { WorkflowImageParams } from "../workflow-types";
import {
  computePresetExpandRect,
  createSourceExpandRect,
  EXPAND_ASPECT_PRESETS,
  getExpandAspectLabel,
  getExpandMargins,
  hasExpandMargins,
  resizeExpandRectFromHandle,
  type ExpandAspectPreset,
  type ExpandHandle,
  type ExpandMargins,
  type ExpandRect,
  type ExpandSize,
} from "./expand-geometry";

type ImageExpandSubmitPayload = {
  prompt: string;
  sourceFrameSize: ExpandSize;
  sourceNaturalSize: ExpandSize;
  targetFrameRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  aspectRatioPreset: ExpandAspectPreset;
  model: string;
  resolution: WorkflowImageParams["resolution"];
  count: number;
};

type ImageExpandOverlayProps = {
  frameSize: ExpandSize;
  naturalSize: ExpandSize;
  imageParams: WorkflowImageParams;
  onExit: () => void;
  onUpdateParams: (params: Partial<WorkflowImageParams>) => void;
  onSubmit: (payload: ImageExpandSubmitPayload) => Promise<void>;
};

type DragState = {
  pointerId: number;
  handle: ExpandHandle;
  startClientX: number;
  startClientY: number;
  startRect: ExpandRect;
  scaleX: number;
  scaleY: number;
};

const resolutions: WorkflowImageParams["resolution"][] = ["1k", "2k", "4k"];
const countOptions = [1, 2, 3, 4] as const;
const handleClassName =
  "nodrag nopan pointer-events-auto absolute z-50 flex h-5 w-5 items-center justify-center rounded-full border border-white/55 bg-[#1b1c20]/95 text-zinc-200 shadow-[0_8px_22px_rgba(0,0,0,0.4)] transition hover:border-[#52ffd5] hover:text-[#52ffd5]";

function getResolutionLabel(resolution: WorkflowImageParams["resolution"]) {
  return resolution.toUpperCase();
}

function getSafeCount(multiplier: string) {
  const count = Number.parseInt(multiplier, 10);
  if (!Number.isFinite(count)) return 1;
  return Math.min(Math.max(count, 1), 4);
}

function getModelOptionKey(option: Pick<WorkflowApiModelOption, "model" | "providerId">) {
  return `${option.providerId ?? "legacy"}:${option.model}`;
}

export default function ImageExpandOverlay({
  frameSize,
  naturalSize,
  imageParams,
  onExit,
  onUpdateParams,
  onSubmit,
}: ImageExpandOverlayProps) {
  const apiModelOptions = useApiSettingsModelOptions();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const sourceRect = useMemo(() => createSourceExpandRect(frameSize), [frameSize]);
  const [targetRect, setTargetRect] = useState<ExpandRect>(() => createSourceExpandRect(frameSize));
  const [aspectPreset, setAspectPreset] = useState<ExpandAspectPreset>("original");
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const margins = useMemo(() => getExpandMargins(sourceRect, targetRect), [sourceRect, targetRect]);
  const canSubmit = hasExpandMargins(margins) && !isSubmitting;
  const count = getSafeCount(imageParams.multiplier);
  const selectedRawModel = imageParams.model.trim() || "gpt-image-2";
  const selectedProviderId = imageParams.providerId?.trim() || undefined;
  const modelOptions = useMemo(() => {
    const hasSelected = apiModelOptions.imageModels.some(
      (option) => option.model === selectedRawModel && (option.providerId ?? "") === (selectedProviderId ?? "")
    );
    if (hasSelected) return apiModelOptions.imageModels;
    return [
      {
        model: selectedRawModel,
        providerId: selectedProviderId,
        label: selectedRawModel,
        capability: "image" as const,
      },
      ...apiModelOptions.imageModels,
    ];
  }, [apiModelOptions.imageModels, selectedProviderId, selectedRawModel]);
  const selectedModelOption =
    modelOptions.find(
      (option) => option.model === selectedRawModel && (option.providerId ?? "") === (selectedProviderId ?? "")
    ) ?? modelOptions[0];
  const sourceLeftInTarget = sourceRect.x - targetRect.x;
  const sourceTopInTarget = sourceRect.y - targetRect.y;
  const sourceRightInTarget = sourceLeftInTarget + sourceRect.width;
  const sourceBottomInTarget = sourceTopInTarget + sourceRect.height;

  const applyPreset = useCallback(
    (preset: ExpandAspectPreset) => {
      setAspectPreset(preset);
      setError(null);
      if (preset === "custom") return;
      setTargetRect(computePresetExpandRect(sourceRect, preset, naturalSize));
    },
    [naturalSize, sourceRect]
  );

  const startDrag = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, handle: ExpandHandle) => {
      if (isSubmitting) return;
      const overlayRect = overlayRef.current?.getBoundingClientRect();
      if (!overlayRect || overlayRect.width <= 0 || overlayRect.height <= 0) return;

      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragStateRef.current = {
        pointerId: event.pointerId,
        handle,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startRect: targetRect,
        scaleX: frameSize.width / overlayRect.width,
        scaleY: frameSize.height / overlayRect.height,
      };
      setIsDragging(true);
      setAspectPreset("custom");
      setError(null);
    },
    [frameSize.height, frameSize.width, isSubmitting, targetRect]
  );

  const moveDrag = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const dragState = dragStateRef.current;
      if (!dragState || dragState.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      setTargetRect(
        resizeExpandRectFromHandle(sourceRect, dragState.startRect, dragState.handle, {
          x: (event.clientX - dragState.startClientX) * dragState.scaleX,
          y: (event.clientY - dragState.startClientY) * dragState.scaleY,
        })
      );
    },
    [sourceRect]
  );

  const stopDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const dragState = dragStateRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);
  }, []);

  const submitExpand = async () => {
    if (isSubmitting) return;
    if (!hasExpandMargins(margins)) {
      setError("请先选择更大的比例或向外拖动扩图框");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        prompt: "",
        sourceFrameSize: frameSize,
        sourceNaturalSize: naturalSize,
        targetFrameRect: targetRect,
        marginsCanvas: margins,
        aspectRatioPreset: aspectPreset,
        model: selectedModelOption.model,
        resolution: imageParams.resolution,
        count,
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "扩图失败");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div ref={overlayRef} className="nodrag nopan pointer-events-none absolute inset-0 z-40" aria-label="图片扩图编辑">
      <div
        className="pointer-events-none absolute rounded-[18px] border border-white/70 shadow-[0_0_0_1px_rgba(0,0,0,0.45),0_24px_80px_rgba(0,0,0,0.42)]"
        style={{ left: targetRect.x, top: targetRect.y, width: targetRect.width, height: targetRect.height }}
      >
        {margins.top > 0 ? (
          <div className="absolute left-0 top-0 bg-black/45 [background-image:linear-gradient(45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(-45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,rgba(255,255,255,.08)_75%),linear-gradient(-45deg,transparent_75%,rgba(255,255,255,.08)_75%)] [background-position:0_0,0_6px,6px_-6px,-6px_0] [background-size:12px_12px]" style={{ left: 0, top: 0, width: targetRect.width, height: sourceTopInTarget }} />
        ) : null}
        {margins.bottom > 0 ? (
          <div className="absolute left-0 bg-black/45 [background-image:linear-gradient(45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(-45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,rgba(255,255,255,.08)_75%),linear-gradient(-45deg,transparent_75%,rgba(255,255,255,.08)_75%)] [background-position:0_0,0_6px,6px_-6px,-6px_0] [background-size:12px_12px]" style={{ top: sourceBottomInTarget, width: targetRect.width, height: targetRect.height - sourceBottomInTarget }} />
        ) : null}
        {margins.left > 0 ? (
          <div className="absolute bg-black/45 [background-image:linear-gradient(45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(-45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,rgba(255,255,255,.08)_75%),linear-gradient(-45deg,transparent_75%,rgba(255,255,255,.08)_75%)] [background-position:0_0,0_6px,6px_-6px,-6px_0] [background-size:12px_12px]" style={{ left: 0, top: sourceTopInTarget, width: sourceLeftInTarget, height: sourceRect.height }} />
        ) : null}
        {margins.right > 0 ? (
          <div className="absolute bg-black/45 [background-image:linear-gradient(45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(-45deg,rgba(255,255,255,.08)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,rgba(255,255,255,.08)_75%),linear-gradient(-45deg,transparent_75%,rgba(255,255,255,.08)_75%)] [background-position:0_0,0_6px,6px_-6px,-6px_0] [background-size:12px_12px]" style={{ left: sourceRightInTarget, top: sourceTopInTarget, width: targetRect.width - sourceRightInTarget, height: sourceRect.height }} />
        ) : null}
        <div
          className="absolute border border-[#52ffd5]/70"
          style={{ left: sourceLeftInTarget, top: sourceTopInTarget, width: sourceRect.width, height: sourceRect.height }}
        />
        {isDragging ? (
          <div className="absolute inset-0">
            <div className="absolute bottom-0 top-0 w-px bg-white/60" style={{ left: `${100 / 3}%` }} />
            <div className="absolute bottom-0 top-0 w-px bg-white/60" style={{ left: `${200 / 3}%` }} />
            <div className="absolute left-0 right-0 h-px bg-white/60" style={{ top: `${100 / 3}%` }} />
            <div className="absolute left-0 right-0 h-px bg-white/60" style={{ top: `${200 / 3}%` }} />
          </div>
        ) : null}
      </div>

      {(
        [
          ["top-left", targetRect.x, targetRect.y, "-translate-x-1/2 -translate-y-1/2 cursor-nwse-resize"],
          ["top", targetRect.x + targetRect.width / 2, targetRect.y, "-translate-x-1/2 -translate-y-1/2 cursor-ns-resize"],
          ["top-right", targetRect.x + targetRect.width, targetRect.y, "translate-x-1/2 -translate-y-1/2 cursor-nesw-resize"],
          ["right", targetRect.x + targetRect.width, targetRect.y + targetRect.height / 2, "translate-x-1/2 -translate-y-1/2 cursor-ew-resize"],
          ["bottom-right", targetRect.x + targetRect.width, targetRect.y + targetRect.height, "translate-x-1/2 translate-y-1/2 cursor-nwse-resize"],
          ["bottom", targetRect.x + targetRect.width / 2, targetRect.y + targetRect.height, "-translate-x-1/2 translate-y-1/2 cursor-ns-resize"],
          ["bottom-left", targetRect.x, targetRect.y + targetRect.height, "-translate-x-1/2 translate-y-1/2 cursor-nesw-resize"],
          ["left", targetRect.x, targetRect.y + targetRect.height / 2, "-translate-x-1/2 -translate-y-1/2 cursor-ew-resize"],
        ] as Array<[ExpandHandle, number, number, string]>
      ).map(([handle, left, top, className]) => (
        <button
          key={handle}
          type="button"
          aria-label="拖动扩图边框"
          onPointerDown={(event) => startDrag(event, handle)}
          onPointerMove={moveDrag}
          onPointerUp={stopDrag}
          onPointerCancel={stopDrag}
          className={`${handleClassName} ${className}`}
          style={{ left, top }}
        >
          {handle.includes("-") ? <Maximize2 className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
        </button>
      ))}

      <div
        className="pointer-events-auto absolute z-50 flex min-h-[48px] w-max max-w-[min(720px,calc(100vw-80px))] -translate-x-1/2 items-center gap-2 rounded-xl border border-white/10 bg-[#202123]/96 px-3 py-2 text-[13px] font-semibold text-zinc-200 shadow-[0_24px_80px_rgba(0,0,0,0.52)] backdrop-blur-xl"
        style={{ left: targetRect.x + targetRect.width / 2, top: targetRect.y + targetRect.height + 18 }}
      >
        <button type="button" onClick={onExit} className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-white/8 hover:text-white" aria-label="关闭扩图">
          <X className="h-4 w-4" />
        </button>
        <div className="h-7 w-px bg-white/10" />
        <label className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1.5 hover:bg-white/7">
          <Sparkles className="h-3.5 w-3.5" />
          <select
            value={getModelOptionKey(selectedModelOption)}
            onChange={(event) => {
              const option = modelOptions.find((candidate) => getModelOptionKey(candidate) === event.target.value);
              if (option) onUpdateParams({ model: option.model, providerId: option.providerId });
            }}
            className="max-w-[150px] bg-transparent outline-none"
            disabled={isSubmitting}
          >
            {modelOptions.map((option) => (
              <option key={getModelOptionKey(option)} value={getModelOptionKey(option)} className="bg-[#202123] text-zinc-100">
                {option.providerName ? `${option.label} · ${option.providerName}` : option.label}
              </option>
            ))}
          </select>
          <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
        </label>
        <select
          value={aspectPreset}
          onChange={(event) => applyPreset(event.target.value as ExpandAspectPreset)}
          className="rounded-lg bg-white/8 px-2 py-1.5 outline-none hover:bg-white/12"
          disabled={isSubmitting}
          aria-label="扩图比例"
        >
          {EXPAND_ASPECT_PRESETS.map((preset) => (
            <option key={preset.value} value={preset.value} className="bg-[#202123] text-zinc-100">
              {preset.label}
            </option>
          ))}
        </select>
        <select
          value={imageParams.resolution}
          onChange={(event) => onUpdateParams({ resolution: event.target.value as WorkflowImageParams["resolution"] })}
          className="rounded-lg bg-white/8 px-2 py-1.5 outline-none hover:bg-white/12"
          disabled={isSubmitting}
          aria-label="扩图分辨率"
        >
          {resolutions.map((resolution) => (
            <option key={resolution} value={resolution} className="bg-[#202123] text-zinc-100">
              {getResolutionLabel(resolution)}
            </option>
          ))}
        </select>
        <select
          value={count}
          onChange={(event) => onUpdateParams({ multiplier: `${Number(event.target.value)}x` })}
          className="rounded-lg bg-white/8 px-2 py-1.5 outline-none hover:bg-white/12"
          disabled={isSubmitting}
          aria-label="扩图张数"
        >
          {countOptions.map((option) => (
            <option key={option} value={option} className="bg-[#202123] text-zinc-100">
              {option}张
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={submitExpand}
          disabled={!canSubmit}
          className={`ml-1 flex h-9 w-9 items-center justify-center rounded-full border border-white/35 bg-white text-zinc-950 shadow-[0_8px_26px_rgba(255,255,255,0.16)] transition hover:scale-105 hover:bg-zinc-100 active:scale-95 disabled:cursor-default disabled:opacity-45 ${
            isSubmitting ? "bg-[#8bffdf] text-zinc-950 shadow-[0_0_24px_rgba(82,255,213,0.28)]" : ""
          }`}
          title={canSubmit ? "生成扩图" : "请先向外扩展画布范围"}
          aria-label={isSubmitting ? "正在扩图" : "生成扩图"}
        >
          {isSubmitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
        {error ? <div className="absolute left-3 top-[calc(100%+8px)] rounded-lg border border-red-400/25 bg-red-950/80 px-3 py-1.5 text-xs text-red-200 shadow-lg">{error}</div> : null}
        <span className="sr-only">{getExpandAspectLabel(aspectPreset)}</span>
      </div>
    </div>
  );
}
