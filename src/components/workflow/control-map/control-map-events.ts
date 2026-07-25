import { isWorkflowControlMapProcessor } from "./control-map-contract";
import type { WorkflowControlMapProcessor } from "../workflow-types";

export const CONTROL_MAP_RUN_REQUEST_EVENT = "minflow:control-map-run-request";
export const CONTROL_MAP_RUNTIME_INSTALL_STATE_EVENT = "minflow:control-map-runtime-install-state";
export const CONTROL_MAP_RUNTIME_INSTALL_ACTION_EVENT = "minflow:control-map-runtime-install-action";

export type ControlMapRuntimeInstallStage =
  | "required"
  | "preparing"
  | "downloading"
  | "verifying"
  | "installing"
  | "ready"
  | "error"
  | "cancelled";

export type ControlMapRunRequest = {
  nodeId: string;
  processor: WorkflowControlMapProcessor;
};

export type ControlMapRuntimeInstallState = ControlMapRunRequest & {
  stage: ControlMapRuntimeInstallStage;
  progressPercent?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  requiredDownloadBytes?: number;
  requiredDiskBytes?: number;
  speedBytesPerSecond?: number;
  etaSeconds?: number;
  currentItem?: string;
  completedItems?: number;
  totalItems?: number;
  message?: string;
  errorMessage?: string;
  canCancel?: boolean;
  canRetry?: boolean;
  canResume?: boolean;
};

export type ControlMapRuntimeInstallStateEventDetail = {
  state: ControlMapRuntimeInstallState | null;
};

export type ControlMapRuntimeInstallAction =
  | "install"
  | "cancel"
  | "retry"
  | "resume"
  | "continue"
  | "close";

export type ControlMapRuntimeInstallActionEventDetail = ControlMapRunRequest & {
  action: ControlMapRuntimeInstallAction;
};

const CONTROL_MAP_RUNTIME_INSTALL_STAGES = [
  "required",
  "preparing",
  "downloading",
  "verifying",
  "installing",
  "ready",
  "error",
  "cancelled",
] as const satisfies readonly ControlMapRuntimeInstallStage[];

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function isControlMapRuntimeInstallState(value: unknown): value is ControlMapRuntimeInstallState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ControlMapRuntimeInstallState>;

  return (
    isNonEmptyString(candidate.nodeId) &&
    isWorkflowControlMapProcessor(candidate.processor) &&
    CONTROL_MAP_RUNTIME_INSTALL_STAGES.some((stage) => stage === candidate.stage)
  );
}

export function isControlMapRunRequest(value: unknown): value is ControlMapRunRequest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ControlMapRunRequest>;
  return isNonEmptyString(candidate.nodeId) && isWorkflowControlMapProcessor(candidate.processor);
}

export function isControlMapRuntimeInstallActionEventDetail(
  value: unknown
): value is ControlMapRuntimeInstallActionEventDetail {
  if (!isControlMapRunRequest(value)) return false;
  const action = (value as Partial<ControlMapRuntimeInstallActionEventDetail>).action;
  return (
    action === "install" ||
    action === "cancel" ||
    action === "retry" ||
    action === "resume" ||
    action === "continue" ||
    action === "close"
  );
}

export function requestControlMapRun(detail: ControlMapRunRequest) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ControlMapRunRequest>(CONTROL_MAP_RUN_REQUEST_EVENT, { detail }));
}

export function publishControlMapRuntimeInstallState(state: ControlMapRuntimeInstallState | null) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ControlMapRuntimeInstallStateEventDetail>(CONTROL_MAP_RUNTIME_INSTALL_STATE_EVENT, {
      detail: { state },
    })
  );
}

export function dispatchControlMapRuntimeInstallAction(
  request: ControlMapRunRequest,
  action: ControlMapRuntimeInstallAction
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<ControlMapRuntimeInstallActionEventDetail>(CONTROL_MAP_RUNTIME_INSTALL_ACTION_EVENT, {
      detail: { ...request, action },
    })
  );
}

export function getControlMapProcessorLabel(processor: WorkflowControlMapProcessor) {
  const labels: Record<WorkflowControlMapProcessor, string> = {
    canny: "Canny",
    lineart: "线稿",
    depth: "深度",
    pose: "姿态",
  };
  return labels[processor];
}
