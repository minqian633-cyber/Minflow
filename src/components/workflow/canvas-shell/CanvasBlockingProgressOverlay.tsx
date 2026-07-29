"use client";

import { AlertTriangle, ArrowLeft, LoaderCircle, RotateCcw } from "lucide-react";
import type { SyntheticEvent } from "react";
import type { CanvasProjectLoadState } from "../canvas-persistence/use-canvas-persistence";

type CanvasBlockingProgressOverlayProps = {
  state: CanvasProjectLoadState;
  onRetry: () => void;
  onExit: () => void;
};

function stopCanvasEvent(event: SyntheticEvent) {
  event.preventDefault();
  event.stopPropagation();
}

function getLoadMessage(state: CanvasProjectLoadState) {
  if (state.phase === "hydrating") {
    if (typeof state.completedItems === "number" && typeof state.totalItems === "number") {
      return `正在恢复画布资源 ${state.completedItems}/${state.totalItems}`;
    }
    return "正在准备画布资源…";
  }
  if (state.phase === "applying") return "正在恢复节点、连线和画布位置…";
  if (state.phase === "error") return "未能安全加载项目。为避免覆盖原数据，画布已保持锁定。";
  return "正在读取项目文件…";
}

export function CanvasBlockingProgressOverlay({
  state,
  onRetry,
  onExit,
}: CanvasBlockingProgressOverlayProps) {
  if (state.phase === "ready") return null;

  const completedItems = state.completedItems;
  const totalItems = state.totalItems;
  const progressAvailable =
    state.phase === "hydrating" &&
    typeof completedItems === "number" &&
    typeof totalItems === "number" &&
    totalItems > 0;
  const progressPercent = progressAvailable
    ? Math.min(100, Math.max(0, (completedItems / totalItems) * 100))
    : null;
  const failed = state.phase === "error";

  return (
    <div
      className="mf-canvas-blocking-overlay absolute inset-0 z-[2100] flex items-center justify-center p-5"
      data-testid="canvas-project-loading-overlay"
      data-phase={state.phase}
      aria-busy={!failed}
      onPointerDown={stopCanvasEvent}
      onPointerMove={stopCanvasEvent}
      onDoubleClick={stopCanvasEvent}
      onContextMenu={stopCanvasEvent}
      onDragOver={stopCanvasEvent}
      onDrop={stopCanvasEvent}
    >
      <section
        className="mf-canvas-blocking-card w-[min(380px,calc(100vw-40px))] rounded-2xl border px-6 py-5 shadow-2xl"
        role={failed ? "alertdialog" : "status"}
        aria-live="polite"
        aria-label={failed ? "项目加载失败" : "正在加载项目"}
      >
        <div className="flex items-start gap-3.5">
          <span className="mf-canvas-blocking-icon mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl">
            {failed ? (
              <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" />
            ) : (
              <LoaderCircle className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold tracking-wide">{failed ? "项目加载失败" : "正在加载项目"}</h2>
            <p className="mt-1.5 text-xs leading-5 text-[var(--mf-blocking-muted)]">{getLoadMessage(state)}</p>
          </div>
        </div>

        {!failed ? (
          <div
            className="mf-canvas-blocking-progress mt-5 h-1.5 overflow-hidden rounded-full"
            role="progressbar"
            aria-label="项目加载进度"
            aria-valuemin={progressAvailable ? 0 : undefined}
            aria-valuemax={progressAvailable ? 100 : undefined}
            aria-valuenow={progressPercent === null ? undefined : Math.round(progressPercent)}
          >
            <span
              className={
                progressPercent === null
                  ? "mf-canvas-blocking-progress-indeterminate block h-full rounded-full"
                  : "mf-canvas-blocking-progress-value block h-full rounded-full transition-[width] duration-200"
              }
              style={progressPercent === null ? undefined : { width: `${progressPercent}%` }}
            />
          </div>
        ) : null}

        <div className={`mt-5 flex items-center ${failed ? "justify-end gap-2" : "justify-start"}`}>
          {failed ? (
            <button
              type="button"
              className="mf-canvas-blocking-primary-button inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-bold transition"
              onClick={onRetry}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              重新加载
            </button>
          ) : null}
          <button
            type="button"
            className="mf-canvas-blocking-secondary-button inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition"
            onClick={onExit}
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            返回全部项目
          </button>
        </div>
      </section>
    </div>
  );
}
