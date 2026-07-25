import { isWorkflowControlMapProcessor } from "./control-map-contract";
import type { WorkflowControlMapProcessor } from "../workflow-types";

export const CONTROL_MAP_PROCESS_COMMAND = "process_control_map_image";
export const CONTROL_MAP_MAX_SOURCE_BYTES = 64 * 1024 * 1024;

export type ControlMapProcessInput = {
  processor: WorkflowControlMapProcessor;
  sourceBlob: Blob;
  sourceFileName?: string;
};

export type ControlMapProcessResult = {
  processor: WorkflowControlMapProcessor;
  blob: Blob;
  width: number;
  height: number;
  mimeType: string;
  fileName: string;
  runtimeName: string;
};

export type ControlMapProcessWireInput = {
  processor: WorkflowControlMapProcessor;
  sourceBase64: string;
  sourceFileName?: string;
  sourceMimeType?: string;
};

export type ControlMapProcessWireResult = {
  processor: WorkflowControlMapProcessor;
  outputBase64: string;
  width: number;
  height: number;
  mimeType: string;
  fileName: string;
  runtimeName: string;
};

export type ControlMapProcessAdapter = {
  process: (input: ControlMapProcessInput) => Promise<ControlMapProcessResult>;
};

function readRecord(value: unknown, errorCode: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(errorCode);
  return Object.fromEntries(Object.entries(value));
}

function readString(record: Record<string, unknown>, key: string, errorCode: string) {
  const value = record[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(errorCode);
  return value.trim();
}

function readPositiveInteger(record: Record<string, unknown>, key: string, errorCode: string) {
  const value = record[key];
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(errorCode);
  }
  return value;
}

export function parseControlMapProcessWireResult(value: unknown): ControlMapProcessWireResult {
  const record = readRecord(value, "control-map-process-invalid-result");
  const processor = record.processor;
  if (!isWorkflowControlMapProcessor(processor)) {
    throw new Error("control-map-process-invalid-processor");
  }
  const mimeType = readString(record, "mimeType", "control-map-process-invalid-mime-type");
  if (mimeType !== "image/png") throw new Error("control-map-process-invalid-mime-type");
  return {
    processor,
    outputBase64: readString(record, "outputBase64", "control-map-process-invalid-output"),
    width: readPositiveInteger(record, "width", "control-map-process-invalid-width"),
    height: readPositiveInteger(record, "height", "control-map-process-invalid-height"),
    mimeType,
    fileName: readString(record, "fileName", "control-map-process-invalid-file-name"),
    runtimeName: readString(record, "runtimeName", "control-map-process-invalid-runtime-name"),
  };
}
