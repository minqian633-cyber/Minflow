export type CanvasOperationHistoryWriteFailure = "crop" | "outpaint";

export type SafeErrorDiagnostic = {
  error: string;
};

const historyWriteFailureNotices: Record<CanvasOperationHistoryWriteFailure, string> = {
  crop: "裁剪已完成，但历史库写入失败。",
  outpaint: "扩图已完成，但历史库写入失败。",
};

export function createHistoryWriteFailureNotice(operation: CanvasOperationHistoryWriteFailure) {
  return historyWriteFailureNotices[operation];
}

export function createSafeErrorDiagnostic(error: unknown): SafeErrorDiagnostic {
  return {
    error: error instanceof Error ? error.message : String(error),
  };
}
