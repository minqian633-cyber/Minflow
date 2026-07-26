"use client";

import {
  AlertTriangle,
  Check,
  CircleStop,
  Download,
  LoaderCircle,
  PackageCheck,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  getControlMapProcessorLabel,
  type ControlMapRuntimeInstallAction,
  type ControlMapRuntimeInstallStage,
  type ControlMapRuntimeInstallState,
} from "./control-map-events";

export type ControlMapRuntimeInstallDialogProps = {
  state: ControlMapRuntimeInstallState;
  onAction: (action: ControlMapRuntimeInstallAction) => void;
  onClose: () => void;
};

const stageLabels: Record<ControlMapRuntimeInstallStage, string> = {
  required: "需要安装运行组件",
  preparing: "正在准备下载",
  downloading: "正在下载组件",
  verifying: "正在校验文件",
  installing: "正在配置组件",
  ready: "组件已就绪",
  error: "安装未完成",
  cancelled: "安装已取消",
};

function clampProgress(value: number | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function formatControlMapBytes(bytes: number | undefined) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "--";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function formatControlMapEta(seconds: number | undefined) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return "--";
  const rounded = Math.max(0, Math.round(seconds));
  if (rounded < 60) return `${rounded} 秒`;
  const minutes = Math.floor(rounded / 60);
  const remainingSeconds = rounded % 60;
  return remainingSeconds > 0 ? `${minutes} 分 ${remainingSeconds} 秒` : `${minutes} 分钟`;
}

function isActiveStage(stage: ControlMapRuntimeInstallStage) {
  return stage === "preparing" || stage === "downloading" || stage === "verifying" || stage === "installing";
}

function StageIcon({ stage }: { stage: ControlMapRuntimeInstallStage }) {
  if (stage === "ready") return <PackageCheck className="h-5 w-5" />;
  if (stage === "error") return <AlertTriangle className="h-5 w-5" />;
  if (stage === "cancelled") return <CircleStop className="h-5 w-5" />;
  if (stage === "verifying") return <ShieldCheck className="h-5 w-5" />;
  if (isActiveStage(stage)) return <LoaderCircle className="h-5 w-5 animate-spin" />;
  return <Download className="h-5 w-5" />;
}

export function ControlMapRuntimeInstallDialog({
  state,
  onAction,
  onClose,
}: ControlMapRuntimeInstallDialogProps) {
  const progress = clampProgress(state.progressPercent);
  const active = isActiveStage(state.stage);
  const showProgress = active || state.stage === "ready";
  const canClose = !active || state.canCancel === true;
  const completedItems = Math.max(0, Math.round(state.completedItems ?? 0));
  const totalItems = Math.max(0, Math.round(state.totalItems ?? 0));

  return (
    <div
      className="absolute inset-0 z-[1900] flex items-center justify-center bg-black/58 p-4 backdrop-blur-sm sm:p-6"
      data-testid="control-map-runtime-install-dialog"
      onPointerDown={() => {
        if (canClose) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="control-map-install-title"
        className="mf-modal-panel w-full max-w-[540px] overflow-hidden rounded-lg border border-white/12 bg-[#191b1e]/98 text-zinc-100 shadow-[0_34px_110px_rgba(0,0,0,0.64)]"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-white/9 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={[
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border",
                state.stage === "error"
                  ? "border-red-400/20 bg-red-400/10 text-red-300"
                  : state.stage === "ready"
                    ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200"
                    : "border-[#52ffd5]/20 bg-[#52ffd5]/10 text-[#67f5d2]",
              ].join(" ")}
            >
              <StageIcon stage={state.stage} />
            </span>
            <div className="min-w-0">
              <h2 id="control-map-install-title" className="truncate text-base font-semibold">
                {stageLabels[state.stage]}
              </h2>
              <p className="mt-0.5 truncate text-xs text-zinc-500">
                {getControlMapProcessorLabel(state.processor)} · Control Map Runtime
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={!canClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/8 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-zinc-500"
            aria-label={active && state.canCancel ? "取消安装" : "关闭"}
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="space-y-5 px-5 py-5 sm:px-6" aria-live="polite">
          {state.stage === "required" ? (
            <div className="grid grid-cols-2 divide-x divide-white/8 border-y border-white/8 py-4">
              <div className="pr-4">
                <p className="text-xs text-zinc-500">需要下载</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-100">
                  {formatControlMapBytes(state.requiredDownloadBytes ?? state.totalBytes)}
                </p>
              </div>
              <div className="pl-4">
                <p className="text-xs text-zinc-500">预计占用</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-100">
                  {formatControlMapBytes(state.requiredDiskBytes)}
                </p>
              </div>
            </div>
          ) : null}

          {showProgress ? (
            <div>
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="min-w-0 truncate pr-4 text-zinc-400">
                  {state.currentItem || state.message || stageLabels[state.stage]}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-zinc-200">{progress}%</span>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-white/8"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
              >
                <div
                  className={[
                    "h-full rounded-full bg-[#48e2bd] transition-[width] duration-300",
                    state.stage === "preparing" ? "animate-pulse" : "",
                  ].join(" ")}
                  style={{ width: `${Math.max(progress, state.stage === "preparing" ? 6 : 0)}%` }}
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-4">
                <div className="min-w-0">
                  <p className="text-zinc-600">已下载</p>
                  <p className="mt-1 truncate tabular-nums text-zinc-300">
                    {formatControlMapBytes(state.downloadedBytes)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-zinc-600">总大小</p>
                  <p className="mt-1 truncate tabular-nums text-zinc-300">
                    {formatControlMapBytes(state.totalBytes)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-zinc-600">速度</p>
                  <p className="mt-1 truncate tabular-nums text-zinc-300">
                    {typeof state.speedBytesPerSecond === "number" &&
                    state.speedBytesPerSecond > 0
                      ? `${formatControlMapBytes(state.speedBytesPerSecond)}/s`
                      : state.stage === "downloading"
                        ? "等待数据"
                        : "--"}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-zinc-600">剩余时间</p>
                  <p className="mt-1 truncate tabular-nums text-zinc-300">
                    {formatControlMapEta(state.etaSeconds)}
                  </p>
                </div>
              </div>

              {totalItems > 0 ? (
                <p className="mt-4 text-xs tabular-nums text-zinc-500">
                  文件 {Math.min(completedItems, totalItems)} / {totalItems}
                </p>
              ) : null}
            </div>
          ) : null}

          {state.message && !showProgress ? (
            <p className="text-sm leading-6 text-zinc-400">{state.message}</p>
          ) : null}

          {state.stage === "error" && state.errorMessage ? (
            <div className="rounded-md border border-red-400/18 bg-red-400/8 px-4 py-3 text-sm leading-6 text-red-100/90">
              {state.errorMessage}
            </div>
          ) : null}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-white/9 px-5 py-4 sm:px-6">
          {state.stage === "required" ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-md border border-white/12 px-4 text-sm text-zinc-300 transition hover:bg-white/7 hover:text-white"
              >
                暂不安装
              </button>
              <button
                type="button"
                onClick={() => onAction("install")}
                className="flex h-10 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
              >
                <Download className="h-4 w-4" />
                下载并安装
              </button>
            </>
          ) : null}

          {active && state.canCancel ? (
            <button
              type="button"
              onClick={() => onAction("cancel")}
              className="flex h-10 items-center gap-2 rounded-md border border-white/12 px-4 text-sm text-zinc-300 transition hover:bg-white/7 hover:text-white"
            >
              <CircleStop className="h-4 w-4" />
              取消
            </button>
          ) : null}

          {state.stage === "ready" ? (
            <button
              type="button"
              onClick={() => onAction("continue")}
              className="flex h-10 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
            >
              <Check className="h-4 w-4" />
              继续生成
            </button>
          ) : null}

          {state.stage === "error" || state.stage === "cancelled" ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="h-10 rounded-md border border-white/12 px-4 text-sm text-zinc-300 transition hover:bg-white/7 hover:text-white"
              >
                关闭
              </button>
              {state.canResume ? (
                <button
                  type="button"
                  onClick={() => onAction("resume")}
                  className="flex h-10 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
                >
                  <RotateCw className="h-4 w-4" />
                  继续下载
                </button>
              ) : state.canRetry ? (
                <button
                  type="button"
                  onClick={() => onAction("retry")}
                  className="flex h-10 items-center gap-2 rounded-md bg-white px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
                >
                  <RefreshCw className="h-4 w-4" />
                  重试
                </button>
              ) : null}
            </>
          ) : null}
        </footer>
      </section>
    </div>
  );
}
