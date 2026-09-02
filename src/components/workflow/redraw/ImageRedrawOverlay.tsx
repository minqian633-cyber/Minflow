"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { WorkflowImageParams } from "../workflow-types";
import ImageRedrawPromptBar, { normalizeRedrawImageMultiplier, type RedrawProcessMode } from "./ImageRedrawPromptBar";
import ImageRedrawToolbar from "./ImageRedrawToolbar";
import {
  clampRedrawBrushSize,
  createOpenAiEditMaskDataUrl,
  getImageContentRect,
  getNaturalBrushSize,
  REDRAW_DEFAULT_MASK_COLOR,
  hasEditableMaskPixels,
  mapFramePointToNaturalPoint,
  REDRAW_DEFAULT_BRUSH_SIZE,
  REDRAW_MASK_HISTORY_LIMIT,
  type Point2D,
  type RedrawTool,
  type Size2D,
} from "./redraw-mask";

export type RedrawSubmitPayload = {
  prompt: string;
  maskDataUrl: string;
  maskWidth: number;
  maskHeight: number;
  multiplier: string;
  processMode: RedrawProcessMode;
};

type ImageRedrawOverlayProps = {
  layout?: "node" | "workspace";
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

type RedrawMaskSnapshot = {
  mask: string;
  color: string;
};

function getFramePoint(event: ReactPointerEvent<HTMLCanvasElement>, frameSize: Size2D) {
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  return {
    x: ((event.clientX - rect.left) / rect.width) * frameSize.width,
    y: ((event.clientY - rect.top) / rect.height) * frameSize.height,
  };
}

function getPointerPoint(event: ReactPointerEvent<HTMLCanvasElement>, frameSize: Size2D, naturalSize: Size2D) {
  const framePoint = getFramePoint(event, frameSize);
  return framePoint ? mapFramePointToNaturalPoint(framePoint, frameSize, naturalSize, "cover") : null;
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
  layout = "node",
  frameSize,
  naturalSize,
  imageParams,
  onExit,
  onUpdateParams,
  onSubmit,
}: ImageRedrawOverlayProps) {
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const colorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawStateRef = useRef<DrawState | null>(null);
  const [tool, setTool] = useState<RedrawTool>("brush");
  const [brushSize, setBrushSize] = useState(REDRAW_DEFAULT_BRUSH_SIZE);
  const [maskColor, setMaskColor] = useState(REDRAW_DEFAULT_MASK_COLOR);
  const [processMode, setProcessMode] = useState<RedrawProcessMode>("auto");
  const [prompt, setPrompt] = useState("");
  const [history, setHistory] = useState<RedrawMaskSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<RedrawMaskSnapshot[]>([]);
  const [rectPreview, setRectPreview] = useState<{ start: Point2D; current: Point2D } | null>(null);
  const [cursorPoint, setCursorPoint] = useState<Point2D | null>(null);
  const [renderNonce, setRenderNonce] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contentRect = useMemo(() => getImageContentRect(frameSize, naturalSize, "cover"), [frameSize, naturalSize]);
  const isWorkspace = layout === "workspace";
  const brushCursorDiameter = useMemo(
    () =>
      Math.max(
        6,
        Math.min(
          Math.max(frameSize.width, frameSize.height),
          getNaturalBrushSize(brushSize, frameSize, naturalSize, "cover") * contentRect.scale
        )
      ),
    [brushSize, contentRect.scale, frameSize, naturalSize]
  );

  const schedulePreviewRender = useCallback(() => setRenderNonce((current) => current + 1), []);

  const ensureMaskCanvas = useCallback(() => {
    let canvas = maskCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement("canvas");
      maskCanvasRef.current = canvas;
    }

    let shouldClearHistory = false;
    if (canvas.width !== naturalSize.width || canvas.height !== naturalSize.height) {
      canvas.width = naturalSize.width;
      canvas.height = naturalSize.height;
      shouldClearHistory = true;
    }

    let colorCanvas = colorCanvasRef.current;
    if (!colorCanvas) {
      colorCanvas = document.createElement("canvas");
      colorCanvasRef.current = colorCanvas;
    }
    if (colorCanvas.width !== naturalSize.width || colorCanvas.height !== naturalSize.height) {
      colorCanvas.width = naturalSize.width;
      colorCanvas.height = naturalSize.height;
      shouldClearHistory = true;
    }

    if (shouldClearHistory) {
      setHistory([]);
      setRedoStack([]);
    }

    return canvas;
  }, [naturalSize.height, naturalSize.width]);

  const ensureColorCanvas = useCallback(() => {
    ensureMaskCanvas();
    return colorCanvasRef.current;
  }, [ensureMaskCanvas]);

  const createSnapshot = useCallback(() => {
    const maskCanvas = ensureMaskCanvas();
    const colorCanvas = ensureColorCanvas();

    return {
      mask: maskCanvas.toDataURL("image/png"),
      color: colorCanvas?.toDataURL("image/png") ?? "",
    };
  }, [ensureColorCanvas, ensureMaskCanvas]);

  const pushUndoSnapshot = useCallback(() => {
    const snapshot = createSnapshot();
    setHistory((current) => [...current.slice(Math.max(0, current.length - REDRAW_MASK_HISTORY_LIMIT + 1)), snapshot]);
    setRedoStack([]);
  }, [createSnapshot]);

  const drawBrushSegment = useCallback(
    (from: Point2D, to: Point2D, mode: "draw" | "erase") => {
      const maskCanvas = ensureMaskCanvas();
      const colorCanvas = ensureColorCanvas();
      const maskContext = maskCanvas.getContext("2d");
      const colorContext = colorCanvas?.getContext("2d");
      if (!maskContext || !colorContext) return;

      const lineWidth = getNaturalBrushSize(brushSize, frameSize, naturalSize, "cover");
      const drawToContext = (context: CanvasRenderingContext2D, strokeStyle: string, fillStyle: string) => {
        context.save();
        context.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";
        context.strokeStyle = strokeStyle;
        context.fillStyle = fillStyle;
        context.lineCap = "round";
        context.lineJoin = "round";
        context.lineWidth = lineWidth;
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
        context.beginPath();
        context.arc(to.x, to.y, context.lineWidth / 2, 0, Math.PI * 2);
        context.fill();
        context.restore();
      };
      const [red, green, blue] = maskColor.rgb;
      drawToContext(maskContext, "rgba(255,255,255,1)", "rgba(255,255,255,1)");
      drawToContext(colorContext, `rgba(${red},${green},${blue},1)`, `rgba(${red},${green},${blue},1)`);
      schedulePreviewRender();
    },
    [brushSize, ensureColorCanvas, ensureMaskCanvas, frameSize, maskColor, naturalSize, schedulePreviewRender]
  );

  const drawRect = useCallback(
    (start: Point2D, current: Point2D) => {
      const maskCanvas = ensureMaskCanvas();
      const colorCanvas = ensureColorCanvas();
      const maskContext = maskCanvas.getContext("2d");
      const colorContext = colorCanvas?.getContext("2d");
      if (!maskContext || !colorContext) return;

      const x = Math.min(start.x, current.x);
      const y = Math.min(start.y, current.y);
      const width = Math.abs(current.x - start.x);
      const height = Math.abs(current.y - start.y);
      if (width < 1 || height < 1) return;

      const [red, green, blue] = maskColor.rgb;
      maskContext.save();
      maskContext.globalCompositeOperation = "source-over";
      maskContext.fillStyle = "rgba(255,255,255,1)";
      maskContext.fillRect(x, y, width, height);
      maskContext.restore();
      colorContext.save();
      colorContext.globalCompositeOperation = "source-over";
      colorContext.fillStyle = `rgba(${red},${green},${blue},1)`;
      colorContext.fillRect(x, y, width, height);
      colorContext.restore();
      schedulePreviewRender();
    },
    [ensureColorCanvas, ensureMaskCanvas, maskColor, schedulePreviewRender]
  );

  const renderPreview = useCallback(() => {
    const previewCanvas = previewCanvasRef.current;
    const colorCanvas = ensureColorCanvas();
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

    const colorPreviewCanvas = document.createElement("canvas");
    colorPreviewCanvas.width = previewWidth;
    colorPreviewCanvas.height = previewHeight;
    const colorPreviewContext = colorPreviewCanvas.getContext("2d", { willReadFrequently: true });
    if (!colorPreviewContext || !colorCanvas) return;
    colorPreviewContext.drawImage(
      colorCanvas,
      contentRect.x * dpr,
      contentRect.y * dpr,
      contentRect.width * dpr,
      contentRect.height * dpr
    );

    const colorData = colorPreviewContext.getImageData(0, 0, previewWidth, previewHeight).data;
    const output = previewContext.createImageData(previewWidth, previewHeight);
    const outputData = output.data;
    for (let y = 0; y < previewHeight; y += 1) {
      for (let x = 0; x < previewWidth; x += 1) {
        const index = (y * previewWidth + x) * 4;
        if (colorData[index + 3] <= 8) continue;

        const checker = (Math.floor(x / (8 * dpr)) + Math.floor(y / (8 * dpr))) % 2 === 0;
        const shade = checker ? 1 : 0.72;
        outputData[index] = Math.round(colorData[index] * shade);
        outputData[index + 1] = Math.round(colorData[index + 1] * shade);
        outputData[index + 2] = Math.round(colorData[index + 2] * shade);
        outputData[index + 3] = Math.min(176, colorData[index + 3]);
      }
    }
    previewContext.putImageData(output, 0, 0);

    if (rectPreview) {
      const [maskRed, maskGreen, maskBlue] = maskColor.rgb;
      const x = contentRect.x * dpr + Math.min(rectPreview.start.x, rectPreview.current.x) * contentRect.scale * dpr;
      const y = contentRect.y * dpr + Math.min(rectPreview.start.y, rectPreview.current.y) * contentRect.scale * dpr;
      const width = Math.abs(rectPreview.current.x - rectPreview.start.x) * contentRect.scale * dpr;
      const height = Math.abs(rectPreview.current.y - rectPreview.start.y) * contentRect.scale * dpr;
      previewContext.save();
      previewContext.strokeStyle = `rgba(${maskRed},${maskGreen},${maskBlue},0.92)`;
      previewContext.lineWidth = Math.max(1, 1.5 * dpr);
      previewContext.setLineDash([6 * dpr, 5 * dpr]);
      previewContext.strokeRect(x, y, width, height);
      previewContext.fillStyle = `rgba(${maskRed},${maskGreen},${maskBlue},0.1)`;
      previewContext.fillRect(x, y, width, height);
      previewContext.restore();
    }
  }, [contentRect, ensureColorCanvas, frameSize.height, frameSize.width, maskColor, rectPreview]);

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
    loadSnapshotIntoCanvas(ensureMaskCanvas(), previous.mask, schedulePreviewRender);
    if (previous.color) {
      const colorCanvas = ensureColorCanvas();
      if (colorCanvas) loadSnapshotIntoCanvas(colorCanvas, previous.color, schedulePreviewRender);
    }
  }, [createSnapshot, ensureColorCanvas, ensureMaskCanvas, history, schedulePreviewRender]);

  const redo = useCallback(() => {
    const next = redoStack.at(-1);
    if (!next) return;

    const currentSnapshot = createSnapshot();
    setRedoStack((current) => current.slice(0, -1));
    setHistory((current) => [...current.slice(Math.max(0, current.length - REDRAW_MASK_HISTORY_LIMIT + 1)), currentSnapshot]);
    loadSnapshotIntoCanvas(ensureMaskCanvas(), next.mask, schedulePreviewRender);
    if (next.color) {
      const colorCanvas = ensureColorCanvas();
      if (colorCanvas) loadSnapshotIntoCanvas(colorCanvas, next.color, schedulePreviewRender);
    }
  }, [createSnapshot, ensureColorCanvas, ensureMaskCanvas, redoStack, schedulePreviewRender]);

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
    const framePoint = getFramePoint(event, frameSize);
    if (framePoint) {
      setCursorPoint({
        x: Math.min(Math.max(framePoint.x, 0), frameSize.width),
        y: Math.min(Math.max(framePoint.y, 0), frameSize.height),
      });
    }

    const drawState = drawStateRef.current;
    if (!drawState || drawState.pointerId !== event.pointerId) return;
    const point = framePoint ? mapFramePointToNaturalPoint(framePoint, frameSize, naturalSize, "cover") : null;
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
        multiplier: normalizeRedrawImageMultiplier(imageParams.multiplier),
        processMode,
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
        layout={layout}
        tool={tool}
        brushSize={brushSize}
        maskColor={maskColor}
        canUndo={history.length > 0}
        canRedo={redoStack.length > 0}
        onExit={onExit}
        onToolChange={setTool}
        onBrushSizeChange={(value) => setBrushSize(clampRedrawBrushSize(value))}
        onMaskColorChange={(color) => {
          setMaskColor(color);
          schedulePreviewRender();
        }}
        onUndo={undo}
        onRedo={redo}
      />
      <canvas
        ref={previewCanvasRef}
        className={`nodrag nopan absolute inset-0 z-30 h-full w-full touch-none ${
          tool === "brush" ? "cursor-none" : "cursor-crosshair"
        } ${isWorkspace ? "rounded-[18px]" : "rounded-[17px]"}`}
        style={{ width: frameSize.width, height: frameSize.height }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopPointerAction}
        onPointerCancel={(event) => {
          stopPointerAction(event);
          setCursorPoint(null);
        }}
        onPointerLeave={() => setCursorPoint(null)}
        aria-label="图片局部重绘遮罩"
      />
      {tool === "brush" && cursorPoint ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-[35] rounded-full border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.55)]"
          style={{
            left: cursorPoint.x,
            top: cursorPoint.y,
            width: brushCursorDiameter,
            height: brushCursorDiameter,
            transform: "translate(-50%, -50%)",
            borderColor: maskColor.hex,
          }}
        />
      ) : null}
      <ImageRedrawPromptBar
        layout={layout}
        prompt={prompt}
        error={error}
        imageParams={imageParams}
        processMode={processMode}
        isSubmitting={isSubmitting}
        onPromptChange={setPrompt}
        onUpdateParams={onUpdateParams}
        onProcessModeChange={setProcessMode}
        onSubmit={submitRedraw}
      />
    </>
  );
}
