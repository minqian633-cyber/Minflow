"use client";

import { ImageIcon, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import ImageRedrawOverlay, { type RedrawSubmitPayload } from "./ImageRedrawOverlay";
import type { Size2D } from "./redraw-mask";

export type ImageRedrawWorkspaceProps = {
  node: WorkflowCanvasNode;
  onClose: () => void;
  onUpdateParams: (params: Partial<WorkflowImageParams>) => void;
  onSubmit: (payload: RedrawSubmitPayload) => Promise<void>;
};

function getInitialNaturalSize(imageParams: WorkflowImageParams): Size2D | null {
  if (
    Number.isFinite(imageParams.sourceImageWidth) &&
    Number.isFinite(imageParams.sourceImageHeight) &&
    (imageParams.sourceImageWidth ?? 0) > 0 &&
    (imageParams.sourceImageHeight ?? 0) > 0
  ) {
    return {
      width: imageParams.sourceImageWidth as number,
      height: imageParams.sourceImageHeight as number,
    };
  }
  return null;
}

function getWorkspaceFrameSize(naturalSize: Size2D, viewport: Size2D): Size2D {
  const ratio = naturalSize.width / naturalSize.height;
  const maxWidth = Math.max(320, Math.min(1120, viewport.width - 340));
  const maxHeight = Math.max(260, viewport.height - 96);
  const width = Math.max(240, Math.min(maxWidth, maxHeight * ratio));
  return { width, height: width / ratio };
}

export function ImageRedrawWorkspace({ node, onClose, onUpdateParams, onSubmit }: ImageRedrawWorkspaceProps) {
  const imageParams = node.data.params as WorkflowImageParams;
  const sourceImageUrl = imageParams.sourceImageUrl;
  const explicitNaturalSize = useMemo(() => getInitialNaturalSize(imageParams), [imageParams]);
  const [loadedNaturalSize, setLoadedNaturalSize] = useState<Size2D | null>(null);
  const naturalSize = useMemo(
    () => explicitNaturalSize ?? loadedNaturalSize ?? { width: 1024, height: 768 },
    [explicitNaturalSize, loadedNaturalSize]
  );
  const [viewport, setViewport] = useState<Size2D>(() => ({
    width: typeof window === "undefined" ? 1440 : window.innerWidth,
    height: typeof window === "undefined" ? 900 : window.innerHeight,
  }));

  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", updateViewport);
    return () => window.removeEventListener("resize", updateViewport);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const frameSize = useMemo(
    () => getWorkspaceFrameSize(naturalSize, viewport),
    [naturalSize, viewport]
  );

  if (!sourceImageUrl) return null;

  return (
    <div
      aria-label="图片重绘工作区"
      aria-modal="true"
      className="mf-image-redraw-workspace nodrag nopan nowheel nokey absolute inset-0 z-[1850] flex flex-col bg-[#090a0c]/96 p-5 text-zinc-100 backdrop-blur-xl"
      data-testid="image-redraw-workspace"
      onPointerDown={onClose}
      role="dialog"
    >
      <header className="flex h-11 shrink-0 items-center justify-between px-2">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#52ffd5]/35 bg-[#52ffd5]/10 text-[#52ffd5]">
            <ImageIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span>图片重绘</span>
              <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium tracking-wide text-zinc-400">
                WORKSPACE
              </span>
            </div>
            <div className="truncate text-xs text-zinc-500">{imageParams.sourceImageName || node.data.title || "当前图片"}</div>
          </div>
        </div>
        <button
          type="button"
          aria-label="关闭重绘工作区"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition hover:bg-white/10 hover:text-white"
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center px-6 py-5" onPointerDown={(event) => event.stopPropagation()}>
        {frameSize ? (
          <div className="relative" style={{ width: frameSize.width, height: frameSize.height }}>
            <div className="absolute -top-6 left-0 text-xs font-medium tabular-nums text-zinc-500">
              {Math.round(naturalSize.width)} × {Math.round(naturalSize.height)}
            </div>
            <div className="absolute inset-0 rounded-[20px] border border-[#52ffd5]/55 bg-zinc-950 shadow-[0_24px_90px_rgba(0,0,0,0.58),0_0_0_1px_rgba(82,255,213,0.1)]">
              {/* eslint-disable-next-line @next/next/no-img-element -- Redraw workspace renders local/blob asset URLs. */}
              <img
                src={sourceImageUrl}
                alt={imageParams.sourceImageName || node.data.title || "待重绘图片"}
                className="absolute inset-0 h-full w-full rounded-[18px] object-cover"
                draggable={false}
                onLoad={(event) => {
                  const image = event.currentTarget;
                  if (image.naturalWidth > 0 && image.naturalHeight > 0) {
                    setLoadedNaturalSize({ width: image.naturalWidth, height: image.naturalHeight });
                  }
                }}
              />
              <ImageRedrawOverlay
                layout="workspace"
                frameSize={frameSize}
                naturalSize={naturalSize}
                imageParams={imageParams}
                onExit={onClose}
                onUpdateParams={onUpdateParams}
                onSubmit={onSubmit}
              />
            </div>
          </div>
        ) : (
          <div className="flex h-56 w-[min(680px,75vw)] items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-sm text-zinc-500">
            正在读取图片尺寸…
          </div>
        )}
      </div>
    </div>
  );
}
