import type {
  ControlMapRuntimeInstallState,
  ControlMapRuntimeInstallStage,
} from "./control-map-events";
import type { WorkflowControlMapProcessor } from "../workflow-types";
import { isWorkflowControlMapProcessor } from "./control-map-contract";

export const CONTROL_MAP_RUNTIME_PROGRESS_EVENT = "control-map-runtime://install-progress";
export const CONTROL_MAP_RUNTIME_PROBE_COMMAND = "probe_control_map_runtime";
export const CONTROL_MAP_RUNTIME_INSTALL_COMMAND = "install_control_map_runtime";
export const CONTROL_MAP_RUNTIME_CANCEL_COMMAND = "cancel_control_map_runtime_install";

export type ControlMapRuntimeAvailability =
  | "ready"
  | "install-required"
  | "installing"
  | "unsupported"
  | "error";

export type ControlMapRuntimeArtifactSummary = {
  id: string;
  fileName: string;
  bytes: number;
};

export type ControlMapRuntimeProbeResult = {
  runtimeId: string;
  processor: WorkflowControlMapProcessor;
  availability: ControlMapRuntimeAvailability;
  requiredDownloadBytes: number;
  requiredDiskBytes: number;
  downloadedBytes: number;
  missingArtifacts: ControlMapRuntimeArtifactSummary[];
  installedArtifactIds: string[];
  canResume: boolean;
  activeRequestId?: string;
  message?: string;
  errorMessage?: string;
};

export type ControlMapRuntimeInstallRequest = {
  requestId: string;
  processor: WorkflowControlMapProcessor;
};

export type ControlMapRuntimeCancelRequest = ControlMapRuntimeInstallRequest;

export type ControlMapRuntimeInstallProgress = {
  requestId: string;
  processor: WorkflowControlMapProcessor;
  stage: ControlMapRuntimeInstallStage;
  progressPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSecond?: number;
  etaSeconds?: number;
  currentItem?: string;
  completedItems: number;
  totalItems: number;
  canCancel: boolean;
  canResume: boolean;
  canRetry: boolean;
  message?: string;
  errorMessage?: string;
};

export type ControlMapRuntimeInstallResult = {
  runtimeId: string;
  processor: WorkflowControlMapProcessor;
  ready: boolean;
  installedArtifactIds: string[];
  runtimeRoot?: string;
};

export type ControlMapRuntimeAdapter = {
  probe: (processor: WorkflowControlMapProcessor) => Promise<ControlMapRuntimeProbeResult>;
  install: (
    request: ControlMapRuntimeInstallRequest,
    onProgress: (progress: ControlMapRuntimeInstallProgress) => void
  ) => Promise<ControlMapRuntimeInstallResult>;
  cancel: (request: ControlMapRuntimeCancelRequest) => Promise<void>;
};

const CONTROL_MAP_DOWNLOAD_CONNECTION_ERROR =
  /download failed|download timed out|fetch failed|failed to fetch|networkerror|socket hang up|econn|etimedout|enotfound|proxy|tunnel/i;
const CONTROL_MAP_DOWNLOAD_INTEGRITY_ERROR =
  /downloaded size did not match|downloaded sha-256 did not match/i;
const CONTROL_MAP_DOWNLOAD_FILE =
  /\b([a-z0-9][a-z0-9._-]*\.(?:onnx|pth|whl|zip))\b/i;

export function formatControlMapRuntimeInstallError(error: unknown) {
  const fallback = "Control Map 依赖安装失败";
  const message =
    error instanceof Error
      ? error.message.trim()
      : typeof error === "string"
        ? error.trim()
        : "";
  const failedFile = message.match(CONTROL_MAP_DOWNLOAD_FILE)?.[1];
  const failedSource = failedFile ? `${failedFile} 所在的` : "";

  if (CONTROL_MAP_DOWNLOAD_CONNECTION_ERROR.test(message)) {
    return `${fallback}：${failedSource}官方依赖下载源暂时无法连接。其他可下载文件会继续完成并保留；点击“继续下载”只重试未完成文件。`;
  }
  if (CONTROL_MAP_DOWNLOAD_INTEGRITY_ERROR.test(message)) {
    return `${fallback}：${failedFile ? `${failedFile} ` : ""}官方依赖文件校验失败。其他已完成文件会保留；点击“继续下载”只重试未完成文件。`;
  }
  return message || `${fallback}。`;
}

const availabilityValues: readonly ControlMapRuntimeAvailability[] = [
  "ready",
  "install-required",
  "installing",
  "unsupported",
  "error",
];
const installStageValues: readonly ControlMapRuntimeInstallStage[] = [
  "required",
  "preparing",
  "downloading",
  "verifying",
  "installing",
  "ready",
  "error",
  "cancelled",
];

function isControlMapRuntimeAvailability(value: unknown): value is ControlMapRuntimeAvailability {
  return availabilityValues.some((candidate) => candidate === value);
}

function isControlMapRuntimeInstallStage(value: unknown): value is ControlMapRuntimeInstallStage {
  return installStageValues.some((candidate) => candidate === value);
}

function readRecord(value: unknown, errorCode: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(errorCode);
  return Object.fromEntries(Object.entries(value));
}

function readExactRecord(value: unknown, keys: readonly string[], errorCode: string) {
  const record = readRecord(value, errorCode);
  if (Object.keys(record).some((key) => !keys.includes(key))) throw new Error(errorCode);
  return record;
}

function readString(record: Record<string, unknown>, key: string, errorCode: string) {
  const value = record[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(errorCode);
  return value.trim();
}

function readOptionalString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readNonNegativeNumber(record: Record<string, unknown>, key: string, errorCode: string) {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new Error(errorCode);
  return value;
}

function readOptionalNonNegativeNumber(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function readBoolean(record: Record<string, unknown>, key: string, errorCode: string) {
  const value = record[key];
  if (typeof value !== "boolean") throw new Error(errorCode);
  return value;
}

function readProcessor(record: Record<string, unknown>, errorCode: string) {
  const processor = record.processor;
  if (!isWorkflowControlMapProcessor(processor)) throw new Error(errorCode);
  return processor;
}

function readStringArray(record: Record<string, unknown>, key: string, errorCode: string) {
  const value = record[key];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item.trim())) {
    throw new Error(errorCode);
  }
  return value.map((item) => item.trim());
}

function readArtifactSummaries(record: Record<string, unknown>) {
  const value = record.missingArtifacts;
  if (!Array.isArray(value)) throw new Error("control-map-runtime-invalid-missing-artifacts");
  return value.map((item): ControlMapRuntimeArtifactSummary => {
    const artifact = readRecord(item, "control-map-runtime-invalid-artifact");
    return {
      id: readString(artifact, "id", "control-map-runtime-invalid-artifact-id"),
      fileName: readString(artifact, "fileName", "control-map-runtime-invalid-artifact-name"),
      bytes: readNonNegativeNumber(artifact, "bytes", "control-map-runtime-invalid-artifact-bytes"),
    };
  });
}

export function parseControlMapRuntimeInstallRequest(
  value: unknown
): ControlMapRuntimeInstallRequest {
  const record = readExactRecord(
    value,
    ["requestId", "processor"],
    "control-map-runtime-invalid-install-request"
  );
  return {
    requestId: readString(record, "requestId", "control-map-runtime-invalid-request-id"),
    processor: readProcessor(record, "control-map-runtime-invalid-processor"),
  };
}

export function parseControlMapRuntimeProbeResult(value: unknown): ControlMapRuntimeProbeResult {
  const record = readRecord(value, "control-map-runtime-invalid-probe");
  const availability = record.availability;
  if (!isControlMapRuntimeAvailability(availability)) {
    throw new Error("control-map-runtime-invalid-availability");
  }

  return {
    runtimeId: readString(record, "runtimeId", "control-map-runtime-invalid-runtime-id"),
    processor: readProcessor(record, "control-map-runtime-invalid-processor"),
    availability,
    requiredDownloadBytes: readNonNegativeNumber(
      record,
      "requiredDownloadBytes",
      "control-map-runtime-invalid-download-bytes"
    ),
    requiredDiskBytes: readNonNegativeNumber(
      record,
      "requiredDiskBytes",
      "control-map-runtime-invalid-disk-bytes"
    ),
    downloadedBytes: readNonNegativeNumber(
      record,
      "downloadedBytes",
      "control-map-runtime-invalid-downloaded-bytes"
    ),
    missingArtifacts: readArtifactSummaries(record),
    installedArtifactIds: readStringArray(
      record,
      "installedArtifactIds",
      "control-map-runtime-invalid-installed-artifacts"
    ),
    canResume: readBoolean(record, "canResume", "control-map-runtime-invalid-resume"),
    activeRequestId: readOptionalString(record, "activeRequestId"),
    message: readOptionalString(record, "message"),
    errorMessage: readOptionalString(record, "errorMessage"),
  };
}

export function parseControlMapRuntimeInstallProgress(value: unknown): ControlMapRuntimeInstallProgress {
  const record = readRecord(value, "control-map-runtime-invalid-progress");
  const stage = record.stage;
  if (!isControlMapRuntimeInstallStage(stage)) {
    throw new Error("control-map-runtime-invalid-stage");
  }

  return {
    requestId: readString(record, "requestId", "control-map-runtime-invalid-request-id"),
    processor: readProcessor(record, "control-map-runtime-invalid-processor"),
    stage,
    progressPercent: Math.min(
      100,
      readNonNegativeNumber(record, "progressPercent", "control-map-runtime-invalid-percent")
    ),
    downloadedBytes: readNonNegativeNumber(
      record,
      "downloadedBytes",
      "control-map-runtime-invalid-downloaded-bytes"
    ),
    totalBytes: readNonNegativeNumber(record, "totalBytes", "control-map-runtime-invalid-total-bytes"),
    speedBytesPerSecond: readOptionalNonNegativeNumber(record, "speedBytesPerSecond"),
    etaSeconds: readOptionalNonNegativeNumber(record, "etaSeconds"),
    currentItem: readOptionalString(record, "currentItem"),
    completedItems: readNonNegativeNumber(
      record,
      "completedItems",
      "control-map-runtime-invalid-completed-items"
    ),
    totalItems: readNonNegativeNumber(record, "totalItems", "control-map-runtime-invalid-total-items"),
    canCancel: readBoolean(record, "canCancel", "control-map-runtime-invalid-cancel"),
    canResume: readBoolean(record, "canResume", "control-map-runtime-invalid-resume"),
    canRetry: readBoolean(record, "canRetry", "control-map-runtime-invalid-retry"),
    message: readOptionalString(record, "message"),
    errorMessage: readOptionalString(record, "errorMessage"),
  };
}

export function parseControlMapRuntimeInstallResult(value: unknown): ControlMapRuntimeInstallResult {
  const record = readRecord(value, "control-map-runtime-invalid-install-result");
  return {
    runtimeId: readString(record, "runtimeId", "control-map-runtime-invalid-runtime-id"),
    processor: readProcessor(record, "control-map-runtime-invalid-processor"),
    ready: readBoolean(record, "ready", "control-map-runtime-invalid-ready"),
    installedArtifactIds: readStringArray(
      record,
      "installedArtifactIds",
      "control-map-runtime-invalid-installed-artifacts"
    ),
    runtimeRoot: readOptionalString(record, "runtimeRoot"),
  };
}

export function mapControlMapRuntimeProbeToInstallState(
  nodeId: string,
  probe: ControlMapRuntimeProbeResult
): ControlMapRuntimeInstallState {
  if (probe.availability === "ready") {
    return {
      nodeId,
      processor: probe.processor,
      stage: "ready",
      progressPercent: 100,
      downloadedBytes: probe.requiredDownloadBytes,
      totalBytes: probe.requiredDownloadBytes,
      requiredDownloadBytes: 0,
      requiredDiskBytes: probe.requiredDiskBytes,
      completedItems: probe.installedArtifactIds.length,
      totalItems: probe.installedArtifactIds.length,
      canCancel: false,
      message: probe.message,
    };
  }

  if (probe.availability === "install-required") {
    return {
      nodeId,
      processor: probe.processor,
      stage: "required",
      downloadedBytes: probe.downloadedBytes,
      totalBytes: probe.requiredDownloadBytes,
      requiredDownloadBytes: Math.max(0, probe.requiredDownloadBytes - probe.downloadedBytes),
      requiredDiskBytes: probe.requiredDiskBytes,
      completedItems: probe.installedArtifactIds.length,
      totalItems: probe.installedArtifactIds.length + probe.missingArtifacts.length,
      canCancel: false,
      canResume: probe.canResume,
      message: probe.message,
    };
  }

  return {
    nodeId,
    processor: probe.processor,
    stage: probe.availability === "installing" ? "preparing" : "error",
    downloadedBytes: probe.downloadedBytes,
    totalBytes: probe.requiredDownloadBytes,
    requiredDownloadBytes: Math.max(0, probe.requiredDownloadBytes - probe.downloadedBytes),
    requiredDiskBytes: probe.requiredDiskBytes,
    completedItems: probe.installedArtifactIds.length,
    totalItems: probe.installedArtifactIds.length + probe.missingArtifacts.length,
    canCancel: probe.availability === "installing",
    canRetry: probe.availability === "error",
    message: probe.message,
    errorMessage:
      probe.errorMessage ??
      (probe.availability === "unsupported" ? "当前平台暂不支持本地 ControlNet 运行环境。" : undefined),
  };
}

export function mapControlMapRuntimeProgressToInstallState(
  nodeId: string,
  progress: ControlMapRuntimeInstallProgress
): ControlMapRuntimeInstallState {
  return {
    nodeId,
    processor: progress.processor,
    stage: progress.stage,
    progressPercent: progress.progressPercent,
    downloadedBytes: progress.downloadedBytes,
    totalBytes: progress.totalBytes,
    speedBytesPerSecond: progress.speedBytesPerSecond,
    etaSeconds: progress.etaSeconds,
    currentItem: progress.currentItem,
    completedItems: progress.completedItems,
    totalItems: progress.totalItems,
    canCancel: progress.canCancel,
    canResume: progress.canResume,
    canRetry: progress.canRetry,
    message: progress.message,
    errorMessage: progress.errorMessage,
  };
}
