"use client";

import { Brush, Eraser, LogOut, PaintBucket, Redo2, SquareDashedMousePointer, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";
import type { RedrawMaskColor, RedrawTool } from "./redraw-mask";
import {
  redrawBrushSizeToSliderValue,
  redrawBrushSliderValueToSize,
  REDRAW_BRUSH_SLIDER_MAX,
  REDRAW_BRUSH_SLIDER_MIN,
  REDRAW_MASK_COLORS,
} from "./redraw-mask";

type ImageRedrawToolbarProps = {
  layout?: "node" | "workspace";
  tool: RedrawTool;
  brushSize: number;
  maskColor: RedrawMaskColor;
  canUndo: boolean;
  canRedo: boolean;
  onExit: () => void;
  onToolChange: (tool: RedrawTool) => void;
  onBrushSizeChange: (brushSize: number) => void;
  onMaskColorChange: (color: RedrawMaskColor) => void;
  onUndo: () => void;
  onRedo: () => void;
};

const toolItems: Array<{ tool: RedrawTool; label: string; icon: ComponentType<{ className?: string }> }> = [
  { tool: "brush", label: "画笔", icon: Brush },
  { tool: "rect", label: "选框", icon: SquareDashedMousePointer },
  { tool: "eraser", label: "橡皮擦", icon: Eraser },
];

export default function ImageRedrawToolbar({
  layout = "node",
  tool,
  brushSize,
  maskColor,
  canUndo,
  canRedo,
  onExit,
  onToolChange,
  onBrushSizeChange,
  onMaskColorChange,
  onUndo,
  onRedo,
}: ImageRedrawToolbarProps) {
  const [isColorMenuOpen, setIsColorMenuOpen] = useState(false);
  const colorMenuCloseTimerRef = useRef<number | null>(null);
  const brushSliderValue = redrawBrushSizeToSliderValue(brushSize);
  const isWorkspace = layout === "workspace";

  const clearColorMenuCloseTimer = () => {
    if (colorMenuCloseTimerRef.current === null) return;
    window.clearTimeout(colorMenuCloseTimerRef.current);
    colorMenuCloseTimerRef.current = null;
  };

  const openColorMenu = () => {
    clearColorMenuCloseTimer();
    setIsColorMenuOpen(true);
  };

  const scheduleColorMenuClose = () => {
    clearColorMenuCloseTimer();
    colorMenuCloseTimerRef.current = window.setTimeout(() => {
      colorMenuCloseTimerRef.current = null;
      setIsColorMenuOpen(false);
    }, 240);
  };

  useEffect(
    () => () => {
      if (colorMenuCloseTimerRef.current !== null) {
        window.clearTimeout(colorMenuCloseTimerRef.current);
      }
    },
    []
  );

  return (
    <div
      className={`mf-node-redraw-toolbar nodrag nopan absolute z-40 rounded-xl border border-white/12 bg-[#202123]/96 text-[13px] text-zinc-200 shadow-[0_18px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl ${
        isWorkspace
          ? "right-full top-1/2 mr-4 flex max-h-[min(640px,calc(100vh-160px))] w-14 -translate-y-1/2 flex-col items-center gap-2 overflow-visible px-2 py-3"
          : "bottom-full left-1/2 mb-3 flex w-max max-w-[760px] -translate-x-1/2 items-center gap-2 px-3 py-2"
      }`}
    >
      <button
        type="button"
        onClick={onExit}
        className={`flex items-center gap-1.5 rounded-lg text-zinc-100 transition hover:bg-white/8 ${
          isWorkspace ? "h-9 w-9 justify-center" : "h-8 px-2"
        }`}
      >
        <LogOut className="h-4 w-4 text-zinc-300" />
        {!isWorkspace ? <span>重绘</span> : null}
      </button>
      <div className={isWorkspace ? "h-px w-7 bg-white/10" : "h-7 w-px bg-white/10"} />
      {toolItems.map(({ tool: itemTool, label, icon: Icon }) => (
        <button
          key={itemTool}
          type="button"
          title={label}
          aria-label={label}
          onClick={() => onToolChange(itemTool)}
          className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
            tool === itemTool ? "bg-white/12 text-white" : "text-zinc-400 hover:bg-white/8 hover:text-white"
          }`}
        >
          <Icon className="h-4 w-4" />
        </button>
      ))}
      <div
        className="relative"
        onMouseEnter={openColorMenu}
        onMouseLeave={scheduleColorMenuClose}
      >
        <button
          type="button"
          title="遮罩颜色"
          aria-label="遮罩颜色"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            clearColorMenuCloseTimer();
            setIsColorMenuOpen((current) => !current);
          }}
          className="relative flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/8 hover:text-white"
        >
          <PaintBucket className="h-4 w-4" />
          <span
            className="absolute bottom-1 right-1 h-2 w-2 rounded-full border border-[#202123]"
            style={{ backgroundColor: maskColor.hex }}
          />
        </button>
        {isColorMenuOpen ? (
          <div
            className={`absolute z-50 w-28 ${
              isWorkspace ? "left-full top-1/2 -translate-y-1/2 pl-2" : "left-1/2 top-full -translate-x-1/2 pt-2"
            }`}
            onMouseEnter={openColorMenu}
            onMouseLeave={scheduleColorMenuClose}
          >
            <div className="overflow-hidden rounded-xl border border-white/10 bg-[#242424]/98 py-1 text-sm font-normal text-zinc-300 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl">
              {REDRAW_MASK_COLORS.map((color) => {
                const isSelected = color.id === maskColor.id;
                return (
                  <button
                    key={color.id}
                    type="button"
                    title={color.label}
                    aria-label={color.label}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onMaskColorChange(color);
                      clearColorMenuCloseTimer();
                      setIsColorMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left transition ${
                      isSelected ? "bg-white/12 text-white" : "hover:bg-white/8 hover:text-white"
                    }`}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-[4px] shadow-[0_0_0_1px_rgba(255,255,255,0.18)]"
                      style={{ backgroundColor: color.hex }}
                    />
                    <span>{color.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
      <div className={isWorkspace ? "h-px w-7 bg-white/10" : "h-7 w-px bg-white/10"} />
      <label
        className={`flex items-center gap-2 text-zinc-400 ${isWorkspace ? "h-20 w-full flex-col justify-center px-0" : "h-8 px-1"}`}
        title="画笔粗细"
      >
        <Brush className="h-4 w-4" />
        <input
          type="range"
          min={REDRAW_BRUSH_SLIDER_MIN}
          max={REDRAW_BRUSH_SLIDER_MAX}
          value={brushSliderValue}
          onChange={(event) => onBrushSizeChange(redrawBrushSliderValueToSize(Number(event.target.value)))}
          className={isWorkspace ? "h-20 w-1 accent-[#52ffd5] [writing-mode:vertical-lr]" : "h-1 w-24 accent-[#52ffd5]"}
          aria-label="画笔粗细"
        />
      </label>
      <div className={isWorkspace ? "h-px w-7 bg-white/10" : "h-7 w-px bg-white/10"} />
      <button
        type="button"
        title="撤销"
        aria-label="撤销"
        onClick={onUndo}
        disabled={!canUndo}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/8 hover:text-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-zinc-400"
      >
        <Undo2 className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="重做"
        aria-label="重做"
        onClick={onRedo}
        disabled={!canRedo}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/8 hover:text-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-zinc-400"
      >
        <Redo2 className="h-4 w-4" />
      </button>
    </div>
  );
}
