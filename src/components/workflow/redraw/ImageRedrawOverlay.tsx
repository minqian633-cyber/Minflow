"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { WorkflowImageParams } from "../workflow-types";
import ImageRedrawPromptBar from "./ImageRedrawPromptBar";
import ImageRedrawToolbar from "./ImageRedrawToolbar";
import {
  clampRedrawBrushSize,
  createOpenAiEditMaskDataUrl,
  getImageContentRect,
  getNaturalBrushSize,
  hasEditableMaskPixels,
  mapFramePointToNaturalPoint,
  REDRAW_DEFAULT_BRUSH_SIZE,
  REDRAW_MASK_HISTORY_LIMIT,
  type Point2D,
  type RedrawTool,
  type Size2D,
} from "./redraw-mask";

type RedrawSubmitPayload = {
  prompt: string;
  maskDataUrl: string;
  maskWidth: number;
  maskHeight: number;
};

type ImageRedrawOverlayProps = {
  frameSize: Size2D;
  naturalSize: Size2D;
  imageParams: WorkflowImageParams;
  onExit: () => void;
  onUpdateParams: (params: Partial<WorkflowImageParams>) => void;
  onSubmit: (payload: RedrawSubmitPayload) => Promise<void>;
};

type DrawState =
  | {
      pointerId: number;
      kind: "stroke";
      previousPoint: Point2D;
    }
  | {
      pointerId: number;
      kind: "rect";
      startPoint: Point2D;
      currentPoint: Point2D;
    };

function getPointerPoint(event: ReactPointerEvent<HTMLCanvasElement>, frameSize: Size2D, naturalSize: Size2D) {
  const rect = event.currentTarget.getBoundingClientRect();
  return mapFramePointToNaturalPoint(
    {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    },
    frameSize,
    naturalSize,
    "cover"
  );
}

function loadSnapshotIntoCanvas(canvas: HTMLCanvasElement, snapshot: string, afterLoad: () => void) {
  const image = new Image();
  image.onload = () => {
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    afterLoad();
  };
  image.src = snapshot;
}

export default function ImageRedrawOverlay({
  frameSize,
  naturalSize,
  imageParams,
  onExit,
  onUpdateParams,
  onSubmit,
}: ImageRedrawOverlayProps) {
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawStateRef = useRef<DrawState | null>(null);
  const [tool, setTool] = useState<RedrawTool>("brush");
  const [brushSize, setBrushSize] = useState(REDRAW_DEFAULT_BRUSH_SIZE);
  const [prompt, setPrompt] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [rectPreview, setRectPreview] = useState<{ start: Point2D; current: Point2D } | null>(null);
  const [renderNonce, setRenderNonce] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contentRect = useMemo(() => getImageContentRect(frameSize, naturalSize, "cover"), [frameSize, naturalSize]);

  const schedulePreviewRender = useCallback(() => setRenderNonce((current) => current + 1), []);

  const ensureMaskCanvas = useCallback(() => {
    let canvas = maskCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement("canvas");
      maskCanvasRef.current = canvas;
    }

    if (canvas.width !== naturalSize.width || canvas.height !== naturalSize.height) {
      canvas.width = naturalSize.width;
      canvas.height = naturalSize.height;
      setHistory([]);
      setRedoStack([]);
    }

    return canvas;
  }, [naturalSize.height, naturalSize.width]);

  const createSnapshot = useCallback(() => {
    const canvas = ensureMaskCanvas();
    return canvas.toDataURL("image/png");
  }, [ensureMaskCanvas]);

  const pushUndoSnapshot = useCallback(() => {
    const snapshot = createSnapshot();
    setHistory((current) => [...current.slice(Math.max(0, current.length - REDRAW_MASK_HISTORY_LIMIT + 1)), snapshot]);
    setRedoStack([]);
  }, [createSnapshot]);

  const drawBrushSegment = useCallback(
    (from: Point2D, to: Point2D, mode: "draw" | "erase") => {
      const canvas = ensureMaskCanvas();
      const context = canvas.getContext("2d");
      if (!context) return;

      context.save();
      context.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";
      context.strokeStyle = "rgba(255,255,255,1)";
      context.fillStyle = "rgba(255,255,255,1)";
      context.lineCap = "round";
      context.lineJoin = "round";
      context.lineWidth = getNaturalBrushSize(brushSize, frameSize, naturalSize, "cover");
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
      context.beginPath();
      context.arc(to.x, to.y, context.lineWidth / 2, 0, Math.PI * 2);
      context.fill();
      context.restore();
      schedulePreviewRender();
    },
    [brushSize, ensureMaskCanvas, frameSize, naturalSize, schedulePreviewRender]
  );

  const drawRect = useCallback(
    (start: Point2D, current: Point2D) => {
      const canvas = ensureMaskCanvas();
      const context = canvas.getContext("2d");
      if (!context) return;

      const x = Math.min(start.x, current.x);
      const y = Math.min(start.y, current.y);
      const width = Math.abs(current.x - start.x);
      const height = Math.abs(current.y - start.y);
      if (width < 1 || height < 1) return;

      context.save();
      context.globalCompositeOperation = "source-over";
      context.fillStyle = "rgba(255,255,255,1)";
      context.fillRect(x, y, width, height);
      context.restore();
      schedulePreviewRender();
    },
    [ensureMaskCanvas, schedulePreviewRender]
  );

  const renderPreview = useCallback(() => {
    const previewCanvas = previewCanvasRef.current;
    const maskCanvas = ensureMaskCanvas();
    if (!previewCanvas) return;

    const dpr = window.devicePixelRatio || 1;
    const previewWidth = Math.max(1, Math.round(frameSize.width * dpr));
    const previewHeight = Math.max(1, Math.round(frameSize.height * dpr));
    if (previewCanvas.width !== previewWidth || previewCanvas.height !== previewHeight) {
      previewCanvas.width = previewWidth;
      previewCanvas.height = previewHeight;
    }

    const previewContext = previewCanvas.getContext("2d", { willReadFrequently: true });
    if (!previewContext) return;
    previewContext.clearRect(0, 0, previewWidth, previewHeight);

    const alphaCanvas = document.createElement("canvas");
    alphaCanvas.width = previewWidth;
    alphaCanvas.height = previewHeight;
    const alphaContext = alphaCanvas.getContext("2d", { willReadFrequently: true });
    if (!alphaContext) return;
    alphaContext.drawImage(
      maskCanvas,
      contentRect.x * dpr,
      contentRect.y * dpr,
      contentRect.width * dpr,
      contentRect.height * dpr
    );

    const alphaData = alphaContext.getImageData(0, 0, previewWidth, previewHeight).data;
    const output = previewContext.createImageData(previewWidth, previewHeight);
    const outputData = output.data;
    for (let y = 0; y < previewHeight; y += 1) {
      for (let x = 0; x < previewWidth; x += 1) {
        const index = (y * previewWidth + x) * 4;
        if (alphaData[index + 3] <= 8) continue;

        const checker = (Math.floor(x / (8 * dpr)) + Math.floor(y / (8 * dpr))) % 2 === 0;
        outputData[index] = checker ? 244 : 178;
        outputData[index + 1] = checker ? 248 : 186;
        outputData[index + 2] = checker ? 250 : 196;
        outputData[index + 3] = 176;
      }
    }
    previewContext.putImageData(output, 0, 0);

    if (rectPreview) {
      const x = contentRect.x * dpr + Math.min(rectPreview.start.x, rectPreview.current.x) * contentRect.scale * dpr;
      const y = contentRect.y * dpr + Math.min(rectPreview.start.y, rectPreview.current.y) * contentRect.scale * dpr;
      const width = Math.abs(rectPreview.current.x - rectPreview.start.x) * contentRect.scale * dpr;
      const height = Math.abs(rectPreview.current.y - rectPreview.start.y) * contentRect.scale * dpr;
      previewContext.save();
      previewContext.strokeStyle = "rgba(82,255,213,0.9)";
      previewContext.lineWidth = Math.max(1, 1.5 * dpr);
      previewContext.setLineDash([6 * dpr, 5 * dpr]);
      previewContext.strokeRect(x, y, width, height);
      previewContext.fillStyle = "rgba(82,255,213,0.1)";
      previewContext.fillRect(x, y, width, height);
      previewContext.restore();
    }
  }, [contentRect, ensureMaskCanvas, frameSize.height, frameSize.width, rectPreview]);

  useEffect(() => {
    ensureMaskCanvas();
    renderPreview();
  }, [ensureMaskCanvas, renderNonce, renderPreview]);

  const undo = useCallback(() => {
    const previous = history.at(-1);
    if (!previous) return;

    const currentSnapshot = createSnapshot();
    setHistory((current) => current.slice(0, -1));
    setRedoStack((current) => [...current, currentSnapshot]);
    loadSnapshotIntoCanvas(ensureMaskCanvas(), previous, schedulePreviewRender);
  }, [createSnapshot, ensureMaskCanvas, history, schedulePreviewRender]);

  const redo = useCallback(() => {
    const next = redoStack.at(-1);
    if (!next) return;

    const currentSnapshot = createSnapshot();
    setRedoStack((current) => current.slice(0, -1));
    setHistory((current) => [...current.slice(Math.max(0, current.length - REDRAW_MASK_HISTORY_LIMIT + 1)), currentSnapshot]);
    loadSnapshotIntoCanvas(ensureMaskCanvas(), next, schedulePreviewRender);
  }, [createSnapshot, ensureMaskCanvas, redoStack, schedulePreviewRender]);

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !event.isPrimary || isSubmitting) return;
    const point = getPointerPoint(event, frameSize, naturalSize);
    if (!point) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setError(null);
    pushUndoSnapshot();

    if (tool === "rect") {
      drawStateRef.current = { pointerId: event.pointerId, kind: "rect", startPoint: point, currentPoint: point };
      setRectPreview({ start: point, current: point });
      return;
    }

    drawStateRef.current = { pointerId: event.pointerId, kind: "stroke", previousPoint: point };
    drawBrushSegment(point, point, tool === "eraser" ? "erase" : "draw");
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drawState = drawStateRef.current;
    if (!drawState || drawState.pointerId !== event.pointerId) return;
    const point = getPointerPoint(event, frameSize, naturalSize);
    if (!point) return;

    event.preventDefault();
    event.stopPropagation();
    if (drawState.kind === "rect") {
      drawState.currentPoint = point;
      setRectPreview({ start: drawState.startPoint, current: point });
      return;
    }

    drawBrushSegment(drawState.previousPoint, point, tool === "eraser" ? "erase" : "draw");
    drawState.previousPoint = point;
  };

  const stopPointerAction = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drawState = drawStateRef.current;
    if (!drawState || drawState.pointerId !== event.pointerId) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drawState.kind === "rect") {
      drawRect(drawState.startPoint, drawState.currentPoint);
      setRectPreview(null);
    }
    drawStateRef.current = null;
    schedulePreviewRender();
  };

  const submitRedraw = async () => {
    if (isSubmitting) return;
    const maskCanvas = ensureMaskCanvas();
    if (!hasEditableMaskPixels(maskCanvas)) {
      setError("请先涂抹或框选需要重绘的区域");
      return;
    }

    const maskDataUrl = createOpenAiEditMaskDataUrl(maskCanvas);
    if (!maskDataUrl) {
      setError("重绘遮罩生成失败，请重新涂抹区域");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        prompt: prompt.trim() || "根据周围内容自然修复/补全选中区域",
        maskDataUrl,
        maskWidth: maskCanvas.width,
        maskHeight: maskCanvas.height,
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : "局部重绘失败");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <ImageRedrawToolbar
        tool={tool}
        brushSize={brushSize}
        canUndo={history.length > 0}
        canRedo={redoStack.length > 0}
        onExit={onExit}
        onToolChange={setTool}
        onBrushSizeChange={(value) => setBrushSize(clampRedrawBrushSize(value))}
        onUndo={undo}
        onRedo={redo}
      />
      <canvas
        ref={previewCanvasRef}
        className="nodrag nopan absolute inset-0 z-30 h-full w-full cursor-crosshair rounded-[17px] touch-none"
        style={{ width: frameSize.width, height: frameSize.height }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopPointerAction}
        onPointerCancel={stopPointerAction}
        aria-label="图片局部重绘遮罩"
      />
      <ImageRedrawPromptBar
        prompt={prompt}
        error={error}
        imageParams={imageParams}
        isSubmitting={isSubmitting}
        onPromptChange={setPrompt}
        onUpdateParams={onUpdateParams}
        onSubmit={submitRedraw}
      />
    </>
  );
}
