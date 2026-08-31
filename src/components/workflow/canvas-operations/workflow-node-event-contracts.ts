import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "../crop/crop-geometry";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "../expand/expand-geometry";
import type { WorkflowAgentParams, WorkflowAnnotationParams, WorkflowImageParams, WorkflowTextParams } from "../workflow-types";

export const IMAGE_GENERATION_CANCEL_EVENT = "minai:workflow-cancel-image-generation";
export const NODE_RESIZE_HISTORY_EVENT = "minflow:workflow-node-resize-history";
export const NODE_IMAGE_DOWNLOAD_EVENT = "minflow:workflow-node-image-download";
export const NODE_IMAGE_PREVIEW_EVENT = "minflow:workflow-node-image-preview";
export const NODE_IMAGE_SET_PRIMARY_EVENT = "minflow:workflow-node-image-set-primary";
export const NODE_IMAGE_REDRAW_SUBMIT_EVENT = "minflow:workflow-node-image-redraw-submit";
export const NODE_IMAGE_REDRAW_EXIT_EVENT = "minflow:workflow-node-redraw-exit";
export const NODE_IMAGE_EXPAND_SUBMIT_EVENT = "minflow:workflow-node-image-expand-submit";
export const NODE_IMAGE_EXPAND_EXIT_EVENT = "minflow:workflow-node-expand-exit";
export const NODE_IMAGE_CROP_SUBMIT_EVENT = "minflow:workflow-node-image-crop-submit";
export const NODE_IMAGE_CROP_EXIT_EVENT = "minflow:workflow-node-crop-exit";
export const AGENT_RUN_EVENT = "minflow:workflow-agent-run";
export const AGENT_CANCEL_EVENT = "minflow:workflow-agent-cancel";

export type ImageGenerationCancelEventDetail = {
  nodeId?: string;
};

export type NodeResizeHistoryEventDetail = {
  nodeId?: string;
  beforeParams?: Partial<WorkflowAgentParams & WorkflowAnnotationParams & WorkflowImageParams & WorkflowTextParams>;
  beforeNodeDimensions?: { width?: number; height?: number };
  label?: string;
};

export type NodeImageDownloadEventDetail = {
  nodeId?: string;
  artifactId?: string;
};

export type NodeImagePreviewEventDetail = {
  nodeId?: string;
};

export type NodeImageSetPrimaryEventDetail = {
  nodeId?: string;
  artifactId?: string;
};

export type RedrawSubmitEventDetail<ProcessMode = string> = {
  nodeId?: string;
  prompt?: string;
  maskDataUrl?: string;
  maskWidth?: number;
  maskHeight?: number;
  multiplier?: string;
  processMode?: ProcessMode;
  onComplete?: (result: { ok: boolean; error?: string }) => void;
};

export type ExpandSubmitEventDetail = {
  nodeId?: string;
  prompt?: string;
  sourceFrameSize?: ExpandSize;
  sourceNaturalSize?: ExpandSize;
  targetFrameRect?: ExpandRect;
  marginsCanvas?: ExpandMargins;
  aspectRatioPreset?: ExpandAspectPreset;
  model?: string;
  resolution?: WorkflowImageParams["resolution"];
  count?: number;
  onComplete?: (result: { ok: boolean; error?: string }) => void;
};

export type CropSubmitEventDetail = {
  nodeId?: string;
  sourceFrameSize?: CropSize;
  sourceNaturalSize?: CropSize;
  cropFrameRect?: CropRect;
  cropPixelRect?: CropPixelRect;
  aspectRatioPreset?: CropAspectPreset;
  onComplete?: (result: { ok: boolean; error?: string }) => void;
};

export type AgentRunEventDetail = {
  nodeId?: string;
};

export type AgentCancelEventDetail = {
  nodeId?: string;
};
