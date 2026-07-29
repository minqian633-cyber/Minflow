"use client";

import { PackageOpen } from "lucide-react";
import type { SyntheticEvent } from "react";
import type { CanvasProjectExportState } from "../canvas-persistence/use-canvas-project-actions";

type CanvasProjectExportOverlayProps = {
  state: CanvasProjectExportState;
};

function stopCanvasEvent(event: SyntheticEvent) {
  event.preventDefault();
  event.stopPropagation();
}

function getExportProgress(state: CanvasProjectExportState) {
  if (state.phase === "collecting-assets" && state.totalItems > 0) {
    return Math.min(100, Math.max(0, (state.completedItems / state.totalItems) * 100));
  }
  if (state.phase === "compressing") return Math.min(100, Math.max(0, state.percent));
  if (
    state.phase === "selecting-location" ||
    state.phase === "writing-file" ||
    state.phase === "starting-download"
  ) {
    return 100;
  }
  return null;
}

function getExportMessage(state: CanvasProjectExportState) {
  if (state.phase === "collecting-assets") {
    return state.totalItems > 0
      ? `正在读取项目图片 ${state.completedItems}/${state.totalItems}`
      : "项目中没有需要打包的图片，正在准备项目文件…";
  }
  if (state.phase === "compressing") return `正在压缩项目包 ${Math.round(state.percent)}%`;
  if (state.phase === "selecting-location") return "项目包已准备完成，正在打开保存窗口…";
  if (state.phase === "writing-file") return "正在把项目包写入所选位置…";
  if (state.phase === "starting-download") return "项目包已准备完成，正在开始下载…";
  return "正在整理画布、流程和项目资料…";
}

export function CanvasProjectExportOverlay({ state }: CanvasProjectExportOverlayProps) {
  const progress = getExportProgress(state);

  return (
    <div
      className="mf-canvas-blocking-overlay absolute inset-0 z-[2100] flex items-center justify-center p-5"
      data-testid="canvas-project-export-overlay"
      data-phase={state.phase}
      aria-busy="true"
      onPointerDown={stopCanvasEvent}
      onPointerMove={stopCanvasEvent}
      onDoubleClick={stopCanvasEvent}
      onContextMenu={stopCanvasEvent}
      onDragOver={stopCanvasEvent}
      onDrop={stopCanvasEvent}
    >
      <section
        className="mf-canvas-blocking-card w-[min(380px,calc(100vw-40px))] rounded-2xl border px-6 py-5 shadow-2xl"
        role="status"
        aria-live="polite"
        aria-label="正在导出项目包"
      >
        <div className="flex items-start gap-3.5">
          <span className="mf-canvas-blocking-icon mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
            <PackageOpen className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold tracking-wide">正在导出项目包</h2>
            <p className="mt-1.5 text-xs leading-5 text-[var(--mf-blocking-muted)]">{getExportMessage(state)}</p>
          </div>
        </div>

        <div
          className="mf-canvas-blocking-progress mt-5 h-1.5 overflow-hidden rounded-full"
          role="progressbar"
          aria-label="项目包导出进度"
          aria-valuemin={progress === null ? undefined : 0}
          aria-valuemax={progress === null ? undefined : 100}
          aria-valuenow={progress === null ? undefined : Math.round(progress)}
        >
          <span
            className={
              progress === null
                ? "mf-canvas-blocking-progress-indeterminate block h-full rounded-full"
                : "mf-canvas-blocking-progress-value block h-full rounded-full transition-[width] duration-200"
            }
            style={progress === null ? undefined : { width: `${progress}%` }}
          />
        </div>

        <p className="mt-3 text-[11px] leading-5 text-[var(--mf-blocking-muted)]">
          导出完成前画布会保持锁定，请不要关闭页面。
        </p>
      </section>
    </div>
  );
}
