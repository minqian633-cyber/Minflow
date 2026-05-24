"use client";

import { Check, ChevronDown, Crop, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  CROP_ASPECT_PRESETS,
  createCenteredCropRect,
  getCropAspectLabel,
  mapFrameCropRectToNaturalPixels,
  moveCropRect,
  resizeCropRectFromHandle,
  type CropAspectPreset,
  type CropHandle,
  type CropPixelRect,
  type CropRect,
  type CropSize,
} from "./crop-geometry";

type ImageCropSubmitPayload = {
  sourceFrameSize: CropSize;
  sourceNaturalSize: CropSize;
  cropFrameRect: CropRect;
  cropPixelRect: CropPixelRect;
  aspectRatioPreset: CropAspectPreset;
};

type ImageCropOverlayProps = {
  frameSize: CropSize;
  naturalSize: CropSize;
  onExit: () => void;
  onSubmit: (payload: ImageCropSubmitPayload) => Promise<void>;
};

type DragState = {
  pointerId: number;
  kind: "move" | "resize";
  handle?: CropHandle;
  startClientX: number;
  startClientY: number;
  startRect: CropRect;
  scaleX: number;
  scaleY: number;
};

const handleClassName =
  "nodrag nopan pointer-events-auto absolute z-50 flex h-4 w-4 items-center justify-center rounded-full border border-white/80 bg-[#1f2024]/95 shadow-[0_8px_24px_rgba(0,0,0,0.42)] transition hover:border-[#52ffd5] hover:bg-[#26282d]";

function getDragDelta(event: ReactPointerEvent<HTMLElement>, drag: DragState) {
  return {
    x: (event.clientX - drag.startClientX) * drag.scaleX,
    y: (event.clientY - drag.startClientY) * drag.scaleY,
  };
}

export default function ImageCropOverlay({ frameSize, naturalSize, onExit, onSubmit }: ImageCropOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const [cropRect, setCropRect] = useState<CropRect>(() => createCenteredCropRect(frameSize, naturalSize, "original"));
  const [aspectPreset, setAspectPreset] = useState<CropAspectPreset>("original");
  const [menuOpen, setMenuOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cropPixelRect = useMemo(
    () => mapFrameCropRectToNaturalPixels(cropRect, frameSize, naturalSize, "cover"),
    [cropRect, frameSize, naturalSize]
  );
  const canSubmit = cropPixelRect.width > 0 && cropPixelRect.height > 0 && !isSubmitting;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onExit();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onExit]);

  const applyPreset = useCallback(
    (preset: CropAspectPreset) => {
      setAspectPreset(preset);
      setError(null);
      setMenuOpen(false);
      if (preset !== "custom") {
        setCropRect(createCenteredCropRect(frameSize, naturalSize, preset));
      }
    },
    [frameSize, naturalSize]
  );

  const startDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, kind: DragState["kind"], handle?: CropHandle) => {
      if (isSubmitting) return;
      const overlayRect = overlayRef.current?.getBoundingClientRect();
      if (!overlayRef.current || !overlayRect || overlayRect.width <= 0 || overlayRect.height <= 0) return;

      event.preventDefault();
      event.stopPropagation();
      overlayRef.current.setPointerCapture(event.pointerId);
      dragStateRef.current = {
        pointerId: event.pointerId,
        kind,
        handle,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startRect: cropRect,
        scaleX: frameSize.width / overlayRect.width,
        scaleY: frameSize.height / overlayRect.height,
      };
      setIsDragging(true);
      setError(null);
      setMenuOpen(false);
      if (kind === "resize") setAspectPreset("custom");
    },
    [cropRect, frameSize.height, frameSize.width, isSubmitting]
  );

  const moveDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;

      event.preventDefault();
      event.stopPropagation();
      const delta = getDragDelta(event, drag);
      setCropRect(
        drag.kind === "move"
          ? moveCropRect(frameSize, drag.startRect, delta)
          : resizeCropRectFromHandle(frameSize, drag.startRect, drag.handle ?? "bottom-right", delta)
      );
    },
    [frameSize]
  );

  const stopDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragStateRef.current = null;
    setIsDragging(false);
  }, []);

  const submitCrop = async () => {
    if (!canSubmit) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        sourceFrameSize: frameSize,
        sourceNaturalSize: naturalSize,
        cropFrameRect: cropRect,
        cropPixelRect,
        aspectRatioPreset: aspectPreset,
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "裁剪失败");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      ref={overlayRef}
      className="nodrag nopan absolute inset-0 z-40 touch-none select-none"
      aria-label="图片裁剪编辑"
      onPointerDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerMove={moveDrag}
      onPointerUp={stopDrag}
      onPointerCancel={stopDrag}
    >
      <div className="pointer-events-none absolute left-0 top-0 bg-black/52" style={{ width: frameSize.width, height: cropRect.y }} />
      <div
        className="pointer-events-none absolute left-0 bg-black/52"
        style={{ top: cropRect.y + cropRect.height, width: frameSize.width, height: Math.max(0, frameSize.height - cropRect.y - cropRect.height) }}
      />
      <div
        className="pointer-events-none absolute bg-black/52"
        style={{ left: 0, top: cropRect.y, width: cropRect.x, height: cropRect.height }}
      />
      <div
        className="pointer-events-none absolute bg-black/52"
        style={{ left: cropRect.x + cropRect.width, top: cropRect.y, width: Math.max(0, frameSize.width - cropRect.x - cropRect.width), height: cropRect.height }}
      />

      <div
        className="pointer-events-auto absolute z-40 cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45),0_18px_48px_rgba(0,0,0,0.28)]"
        style={{ left: cropRect.x, top: cropRect.y, width: cropRect.width, height: cropRect.height }}
        onPointerDown={(event) => startDrag(event, "move")}
      >
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute bottom-0 top-0 w-px bg-white/38" style={{ left: `${100 / 3}%` }} />
          <div className="absolute bottom-0 top-0 w-px bg-white/38" style={{ left: `${200 / 3}%` }} />
          <div className="absolute left-0 right-0 h-px bg-white/38" style={{ top: `${100 / 3}%` }} />
          <div className="absolute left-0 right-0 h-px bg-white/38" style={{ top: `${200 / 3}%` }} />
        </div>
      </div>

      {(
        [
          ["top-left", cropRect.x, cropRect.y, "-translate-x-1/2 -translate-y-1/2 cursor-nwse-resize"],
          ["top", cropRect.x + cropRect.width / 2, cropRect.y, "-translate-x-1/2 -translate-y-1/2 cursor-ns-resize"],
          ["top-right", cropRect.x + cropRect.width, cropRect.y, "translate-x-1/2 -translate-y-1/2 cursor-nesw-resize"],
          ["right", cropRect.x + cropRect.width, cropRect.y + cropRect.height / 2, "translate-x-1/2 -translate-y-1/2 cursor-ew-resize"],
          ["bottom-right", cropRect.x + cropRect.width, cropRect.y + cropRect.height, "translate-x-1/2 translate-y-1/2 cursor-nwse-resize"],
          ["bottom", cropRect.x + cropRect.width / 2, cropRect.y + cropRect.height, "-translate-x-1/2 translate-y-1/2 cursor-ns-resize"],
          ["bottom-left", cropRect.x, cropRect.y + cropRect.height, "-translate-x-1/2 translate-y-1/2 cursor-nesw-resize"],
          ["left", cropRect.x, cropRect.y + cropRect.height / 2, "-translate-x-1/2 -translate-y-1/2 cursor-ew-resize"],
        ] as Array<[CropHandle, number, number, string]>
      ).map(([handle, left, top, className]) => (
        <button
          key={handle}
          type="button"
          aria-label="拖动裁剪边框"
          onPointerDown={(event) => startDrag(event, "resize", handle)}
          className={`${handleClassName} ${className}`}
          style={{ left, top }}
        >
          <span className="h-1.5 w-1.5 rounded-full bg-white" />
        </button>
      ))}

      <div
        className="pointer-events-auto absolute z-50 flex min-h-[48px] w-max max-w-[min(560px,calc(100vw-80px))] -translate-x-1/2 items-center gap-2 rounded-xl border border-white/10 bg-[#202123]/96 px-3 py-2 text-[13px] font-semibold text-zinc-200 shadow-[0_24px_80px_rgba(0,0,0,0.52)] backdrop-blur-xl"
        style={{ left: frameSize.width / 2, top: -58 }}
      >
        <button type="button" onClick={onExit} className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 transition hover:bg-white/8 hover:text-white" aria-label="关闭裁剪">
          <X className="h-4 w-4" />
        </button>
        <div className="h-7 w-px bg-white/10" />
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            disabled={isSubmitting}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-white/8 px-2.5 text-zinc-100 transition hover:bg-white/12 disabled:cursor-wait disabled:opacity-70"
            aria-label="裁剪比例"
          >
            <Crop className="h-3.5 w-3.5 text-zinc-300" />
            <span>{getCropAspectLabel(aspectPreset)}</span>
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
          </button>
          {menuOpen ? (
            <div className="absolute left-0 top-[calc(100%+8px)] z-50 w-28 overflow-hidden rounded-xl border border-white/10 bg-[#242424]/98 py-1 text-sm font-normal text-zinc-300 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl">
              {CROP_ASPECT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => applyPreset(preset.value)}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left transition ${
                    aspectPreset === preset.value ? "bg-white/12 text-white" : "hover:bg-white/8 hover:text-white"
                  }`}
                >
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={submitCrop}
          disabled={!canSubmit}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-zinc-950 shadow-[0_8px_26px_rgba(255,255,255,0.14)] transition hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-60"
        >
          <Check className="h-3.5 w-3.5" />
          确认
        </button>
        {error ? <div className="absolute left-3 top-[calc(100%+8px)] rounded-lg border border-red-400/25 bg-red-950/80 px-3 py-1.5 text-xs text-red-200 shadow-lg">{error}</div> : null}
        {isDragging ? <span className="sr-only">正在调整裁剪框</span> : null}
      </div>
    </div>
  );
}
