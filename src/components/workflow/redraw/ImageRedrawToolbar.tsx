"use client";

import { Brush, Eraser, LogOut, PaintBucket, Redo2, SquareDashedMousePointer, Undo2 } from "lucide-react";
import { useState, type ComponentType } from "react";
import type { RedrawMaskColor, RedrawTool } from "./redraw-mask";
import {
  redrawBrushSizeToSliderValue,
  redrawBrushSliderValueToSize,
  REDRAW_BRUSH_SLIDER_MAX,
  REDRAW_BRUSH_SLIDER_MIN,
  REDRAW_MASK_COLORS,
} from "./redraw-mask";

type ImageRedrawToolbarProps = {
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
  const brushSliderValue = redrawBrushSizeToSliderValue(brushSize);

  return (
    <div className="mf-node-redraw-toolbar nodrag nopan absolute bottom-full left-1/2 z-40 mb-3 flex w-max max-w-[760px] -translate-x-1/2 items-center gap-2 rounded-xl border border-white/12 bg-[#202123]/96 px-3 py-2 text-[13px] text-zinc-200 shadow-[0_18px_60px_rgba(0,0,0,0.45)] backdrop-blur-xl">
      <button
        type="button"
        onClick={onExit}
        className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-zinc-100 transition hover:bg-white/8"
      >
        <LogOut className="h-4 w-4 text-zinc-300" />
        <span>重绘</span>
      </button>
      <div className="h-7 w-px bg-white/10" />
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
        onMouseEnter={() => setIsColorMenuOpen(true)}
        onMouseLeave={() => setIsColorMenuOpen(false)}
      >
        <button
          type="button"
          title="遮罩颜色"
          aria-label="遮罩颜色"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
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
          <div className="absolute left-1/2 top-full z-50 w-28 -translate-x-1/2 pt-2">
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
      <div className="h-7 w-px bg-white/10" />
      <label className="flex h-8 items-center gap-2 px-1 text-zinc-400" title="画笔粗细">
        <Brush className="h-4 w-4" />
        <input
          type="range"
          min={REDRAW_BRUSH_SLIDER_MIN}
          max={REDRAW_BRUSH_SLIDER_MAX}
          value={brushSliderValue}
          onChange={(event) => onBrushSizeChange(redrawBrushSliderValueToSize(Number(event.target.value)))}
          className="h-1 w-24 accent-[#52ffd5]"
          aria-label="画笔粗细"
        />
      </label>
      <div className="h-7 w-px bg-white/10" />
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
