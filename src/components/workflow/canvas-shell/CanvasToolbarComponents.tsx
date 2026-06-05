"use client";

import { useCallback, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useReactFlow, useViewport, ViewportPortal } from "@xyflow/react";
import { ChevronDown, Download, Eye, EyeOff, FileText, Grid3X3, Layers3, Map, Moon, Play, Redo2, Scan, Sun, Undo2, Ungroup, WandSparkles } from "lucide-react";
import type { CanvasGroupBounds, CanvasLayoutMode } from "../canvas-groups";
import type { NodeSnapGuide } from "../node-snapping";
import type { WorkflowCanvasGroup } from "../workflow-types";
import { CANVAS_ZOOM_CONTROL_BASE, CANVAS_ZOOM_CONTROL_MAX, CANVAS_ZOOM_CONTROL_MIN, type WorkflowTheme, zoomToControlValue } from "./canvas-view-constants";

const CANVAS_GROUP_TOOLBAR_OFFSET = 18;
const CANVAS_FLOATING_TOOLBAR_MIN_VISUAL_ZOOM = 0.88;
const CANVAS_FLOATING_TOOLBAR_MAX_COUNTER_SCALE = 3.5;

type CanvasControlsProps = {
  edgeFlowEnabled: boolean;
  minimapVisible: boolean;
  theme: WorkflowTheme;
  canUndo: boolean;
  canRedo: boolean;
  undoShortcutLabel: string;
  redoShortcutLabel: string;
  onToggleEdgeFlow: () => void;
  onToggleMinimap: () => void;
  onToggleTheme: () => void;
  onUndo: () => void;
  onRedo: () => void;
};

export function CanvasControls({
  edgeFlowEnabled,
  minimapVisible,
  theme,
  canUndo,
  canRedo,
  undoShortcutLabel,
  redoShortcutLabel,
  onToggleEdgeFlow,
  onToggleMinimap,
  onToggleTheme,
  onUndo,
  onRedo,
}: CanvasControlsProps) {
  const reactFlow = useReactFlow();
  const viewport = useViewport();
  const zoom = zoomToControlValue(viewport.zoom);

  return (
    <div className="absolute bottom-3 left-16 z-30 flex items-center gap-1.5">
      <div className="mf-toolbar flex h-[26px] items-center gap-1.5 rounded-full border border-white/10 bg-[#1d1d20]/90 px-2 text-zinc-400 shadow-lg backdrop-blur">
        <button type="button" onClick={() => reactFlow.fitView({ padding: 0.24 })} className="rounded-full p-0.5 hover:bg-white/10 hover:text-white" title="适配视图">
          <Map className="h-3 w-3" />
        </button>
        <button type="button" className="rounded-full p-0.5 hover:bg-white/10 hover:text-white" title="网格">
          <Grid3X3 className="h-3 w-3" />
        </button>
        <button type="button" onClick={() => reactFlow.zoomTo(1)} className="rounded-full p-0.5 hover:bg-white/10 hover:text-white" title="重置缩放">
          <Scan className="h-3 w-3" />
        </button>
        <input
          aria-label="缩放"
          type="range"
          min={CANVAS_ZOOM_CONTROL_MIN}
          max={CANVAS_ZOOM_CONTROL_MAX}
          value={zoom}
          onChange={(event) => {
            const next = Number(event.target.value);
            reactFlow.zoomTo(next / CANVAS_ZOOM_CONTROL_BASE);
          }}
          className="h-1 w-[52px] accent-[#1effc9]"
        />
      </div>
      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        title={`撤销 (${undoShortcutLabel})`}
        aria-label="撤销"
      >
        <Undo2 className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        title={`重做 (${redoShortcutLabel})`}
        aria-label="重做"
      >
        <Redo2 className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onToggleEdgeFlow}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white"
        data-active={edgeFlowEnabled}
        title={edgeFlowEnabled ? "关闭连线流光" : "开启连线流光"}
        aria-pressed={edgeFlowEnabled}
      >
        <WandSparkles className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onToggleMinimap}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white"
        data-active={minimapVisible}
        title={minimapVisible ? "隐藏缩略图" : "显示缩略图"}
        aria-pressed={minimapVisible}
      >
        {minimapVisible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
      </button>
      <button
        type="button"
        onClick={onToggleTheme}
        className="mf-button flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/10 bg-[#1d1d20]/90 text-zinc-400 hover:bg-white/10 hover:text-white"
        title={theme === "dark" ? "切换亮色主题" : "切换暗色主题"}
        aria-label={theme === "dark" ? "切换亮色主题" : "切换暗色主题"}
      >
        {theme === "dark" ? <Sun className="h-3 w-3" /> : <Moon className="h-3 w-3" />}
      </button>
    </div>
  );
}

export function CanvasSnapGuides({ guides, zoom }: { guides: NodeSnapGuide[]; zoom: number }) {
  if (guides.length === 0) return null;

  const lineSize = Math.max(1 / Math.max(zoom, 0.25), 0.6);

  return (
    <ViewportPortal>
      <div className="pointer-events-none absolute left-0 top-0 z-[1000]">
        {guides.map((guide, index) => {
          const isVertical = guide.orientation === "vertical";
          const length = Math.max(1, guide.end - guide.start);
          const dashColor = "rgba(126, 255, 214, 0.72)";
          const dashPattern = isVertical
            ? `repeating-linear-gradient(to bottom, ${dashColor} 0, ${dashColor} 12px, transparent 12px, transparent 22px)`
            : `repeating-linear-gradient(to right, ${dashColor} 0, ${dashColor} 12px, transparent 12px, transparent 22px)`;

          return (
            <div
              key={`${guide.orientation}-${guide.position}-${index}`}
              data-testid="node-snap-guide"
              data-orientation={guide.orientation}
              className="absolute shadow-[0_0_8px_rgba(126,255,214,0.32)]"
              style={{
                transform: isVertical
                  ? `translate(${guide.position}px, ${guide.start}px)`
                  : `translate(${guide.start}px, ${guide.position}px)`,
                width: isVertical ? lineSize : length,
                height: isVertical ? length : lineSize,
                backgroundImage: dashPattern,
              }}
            />
          );
        })}
      </div>
    </ViewportPortal>
  );
}

const layoutModeOptions: Array<{ mode: CanvasLayoutMode; label: string }> = [
  { mode: "grid", label: "宫格布局" },
  { mode: "horizontal", label: "水平布局" },
  { mode: "vertical", label: "垂直布局" },
];

function CanvasLayoutMenuButton({ onLayout, size = "default" }: { onLayout: (mode: CanvasLayoutMode) => void; size?: "default" | "large" }) {
  const [open, setOpen] = useState(false);
  const isLarge = size === "large";

  return (
    <div className="relative">
      <button
        type="button"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
        className={`${isLarge ? "h-10 px-4 text-sm" : "h-8 px-3"} flex items-center gap-2 rounded-full text-zinc-200 transition hover:bg-white/10 hover:text-white`}
      >
        <Grid3X3 className={isLarge ? "h-[18px] w-[18px]" : "h-4 w-4"} />
        <span>布局</span>
        <ChevronDown className={`${isLarge ? "h-4 w-4" : "h-3.5 w-3.5"} text-zinc-500`} />
      </button>
      {open ? (
        <div className="absolute left-0 top-[calc(100%+8px)] z-50 w-36 overflow-hidden rounded-xl border border-white/10 bg-[#242426]/98 p-1.5 text-xs text-zinc-200 shadow-[0_18px_48px_rgba(0,0,0,0.45)] backdrop-blur-xl">
          {layoutModeOptions.map((option) => (
            <button
              key={option.mode}
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                setOpen(false);
                onLayout(option.mode);
              }}
              className="block w-full rounded-lg px-3 py-2.5 text-left transition hover:bg-white/10 hover:text-white"
            >
              {option.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CanvasFloatingToolbar({
  bounds,
  children,
  size = "default",
}: {
  bounds: Pick<CanvasGroupBounds, "centerX" | "top">;
  children: ReactNode;
  size?: "default" | "large";
}) {
  const viewport = useViewport();
  const counterScale = Math.min(
    CANVAS_FLOATING_TOOLBAR_MAX_COUNTER_SCALE,
    Math.max(1, CANVAS_FLOATING_TOOLBAR_MIN_VISUAL_ZOOM / Math.max(viewport.zoom, 0.001))
  );

  return (
    <div
      className={[
        "nodrag nopan pointer-events-auto absolute z-[1200] flex w-max items-center border border-white/12 bg-[#202123]/96 font-semibold text-zinc-100 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-xl",
        size === "large" ? "gap-2 rounded-[22px] px-4 py-2.5 text-sm" : "gap-1 rounded-[18px] px-3 py-2 text-[13px]",
      ].join(" ")}
      style={{
        transform: `translate(${bounds.centerX}px, ${bounds.top - CANVAS_GROUP_TOOLBAR_OFFSET}px) translate(-50%, -100%) scale(${counterScale})`,
        transformOrigin: "center bottom",
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}

export function CanvasMultiSelectToolbar({
  bounds,
  onCreateAsset,
  onCreateGroup,
  onBatchDownload,
  onLayout,
}: {
  bounds: CanvasGroupBounds;
  onCreateAsset: () => void;
  onCreateGroup: () => void;
  onBatchDownload: () => void;
  onLayout: (mode: CanvasLayoutMode) => void;
}) {
  return (
    <CanvasFloatingToolbar bounds={bounds}>
      <button type="button" onClick={onCreateAsset} className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full px-3 text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <FileText className="h-4 w-4" />
        <span>创建资产</span>
      </button>
      <button type="button" onClick={onCreateGroup} className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full px-3 text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <Layers3 className="h-4 w-4" />
        <span>打组</span>
      </button>
      <div className="mx-1 h-7 w-px bg-white/10" />
      <button type="button" onClick={onBatchDownload} className="flex h-8 items-center gap-2 whitespace-nowrap rounded-full px-3 text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <Download className="h-4 w-4" />
        <span>批量下载</span>
      </button>
      <div className="mx-1 h-7 w-px bg-white/10" />
      <CanvasLayoutMenuButton onLayout={onLayout} />
    </CanvasFloatingToolbar>
  );
}

export function CanvasGroupFrame({
  group,
  bounds,
  selected,
  onSelect,
  onMovePointerDown,
}: {
  group: WorkflowCanvasGroup;
  bounds: CanvasGroupBounds;
  selected: boolean;
  onSelect: () => void;
  onMovePointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}) {
  const dragHandleClassName = "nodrag nopan nokey pointer-events-auto absolute cursor-move";
  const viewport = useViewport();
  const labelCounterScale = Math.min(
    CANVAS_FLOATING_TOOLBAR_MAX_COUNTER_SCALE,
    Math.max(1, CANVAS_FLOATING_TOOLBAR_MIN_VISUAL_ZOOM / Math.max(viewport.zoom, 0.001))
  );

  return (
    <div
      className={[
        "pointer-events-none absolute z-[400] rounded-2xl border bg-[rgba(128,128,128,0.22)] shadow-[0_0_34px_rgba(45,255,206,0.08)]",
        selected ? "border-[#6fffe0]/55" : "border-[#58f6d3]/24",
      ].join(" ")}
      style={{
        transform: `translate(${bounds.left}px, ${bounds.top}px)`,
        width: bounds.width,
        height: bounds.height,
      }}
    >
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} left-0 right-0 top-0 h-5 rounded-t-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} bottom-0 left-0 right-0 h-5 rounded-b-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} bottom-0 left-0 top-0 w-5 rounded-l-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <div
        aria-hidden="true"
        className={`${dragHandleClassName} bottom-0 right-0 top-0 w-5 rounded-r-2xl`}
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      />
      <button
        type="button"
        onPointerDown={onMovePointerDown}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
        className="nodrag nopan nokey pointer-events-auto absolute left-1/2 top-0 max-w-[260px] -translate-x-1/2 -translate-y-1/2 cursor-move truncate rounded-full border border-white/12 bg-[#202123]/94 px-4 py-1.5 text-sm font-semibold text-zinc-200 shadow-[0_10px_30px_rgba(0,0,0,0.32)] backdrop-blur-xl transition hover:border-[#6fffe0]/45 hover:text-white"
        style={{
          transform: `translate(-50%, -50%) scale(${labelCounterScale})`,
          transformOrigin: "center center",
        }}
        title={group.name}
      >
        {group.name}
      </button>
    </div>
  );
}

export function CanvasGroupToolbar({
  group,
  bounds,
  onLayout,
  onRunGroup,
  onRename,
  onUngroup,
}: {
  group: WorkflowCanvasGroup;
  bounds: CanvasGroupBounds;
  onLayout: (mode: CanvasLayoutMode) => void;
  onRunGroup: () => void;
  onRename: (name: string) => void;
  onUngroup: () => void;
}) {
  const [draftName, setDraftName] = useState(group.name);

  const commitName = useCallback(() => {
    onRename(draftName);
  }, [draftName, onRename]);

  return (
    <CanvasFloatingToolbar bounds={bounds} size="large">
      <span className="mx-1 h-5 w-5 rounded-full border border-white/25 bg-white/10 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]" />
      <div className="mx-1 h-8 w-px bg-white/10" />
      <CanvasLayoutMenuButton onLayout={onLayout} size="large" />
      <div className="mx-1 h-8 w-px bg-white/10" />
      <button type="button" onClick={onRunGroup} className="flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm text-[#67ffd8] transition hover:bg-[#67ffd8]/10 hover:text-[#a7ffe9]">
        <Play className="h-[18px] w-[18px]" />
        <span>整组执行</span>
      </button>
      <div className="mx-1 h-8 w-px bg-white/10" />
      <input
        value={draftName}
        onChange={(event) => setDraftName(event.target.value)}
        onBlur={commitName}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
        }}
        onPointerDown={(event) => event.stopPropagation()}
        className="h-10 w-52 rounded-full border border-transparent bg-white/[0.03] px-4 text-center text-sm font-semibold text-zinc-100 outline-none transition placeholder:text-zinc-600 hover:border-white/10 focus:border-[#6fffe0]/50 focus:bg-black/20"
        aria-label="组名"
      />
      <div className="mx-1 h-8 w-px bg-white/10" />
      <button type="button" onClick={onUngroup} className="flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm text-zinc-200 transition hover:bg-white/10 hover:text-white">
        <Ungroup className="h-[18px] w-[18px]" />
        <span>解组</span>
      </button>
    </CanvasFloatingToolbar>
  );
}

