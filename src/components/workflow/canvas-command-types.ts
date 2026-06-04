import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "./crop/crop-geometry";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "./expand/expand-geometry";
import type { WorkflowImageParams } from "./workflow-types";

export type CanvasCommandDiagnosticUrlKind = "missing" | "data" | "blob" | "local" | "remote" | "unknown";

export type CanvasCommandImageSourceDiagnostic = {
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
  sourceImageArtifactId?: string;
  width?: number;
  height?: number;
};

export type CropImageCanvasCommand = {
  type: "crop-image";
  commandId: string;
  canvasId: string;
  sourceNodeId: string;
  sourceImage: CanvasCommandImageSourceDiagnostic;
  sourceFrameSize: CropSize;
  sourceNaturalSize: CropSize;
  cropFrameRect: CropRect;
  cropPixelRect: CropPixelRect;
  aspectRatioPreset: CropAspectPreset;
  output: {
    imageName: string;
    mimeType: "image/png";
    placement: {
      kind: "right-of-source";
    };
  };
  history: {
    label: "裁剪图片";
    mediaSource: "image_to_image";
    modelName: "local-crop";
  };
  selection: {
    after: "select-result-node";
  };
  diagnosticMetadata: {
    dryRun: true;
    sourceNodeKind: "image" | "other";
    visualOperation: "crop";
  };
};

export type OutpaintImageCanvasCommand = {
  type: "outpaint-image";
  commandId: string;
  canvasId: string;
  sourceNodeId: string;
  sourceImage: CanvasCommandImageSourceDiagnostic;
  sourceFrameSize: ExpandSize;
  sourceNaturalSize: ExpandSize;
  targetFrameRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  aspectRatioPreset: ExpandAspectPreset;
  generation: {
    model: string;
    resolution: WorkflowImageParams["resolution"];
    count: number;
    promptPresent: boolean;
    promptLength: number;
  };
  output: {
    placement: {
      kind: "target-frame";
    };
    resultNodeGap: "default";
  };
  history: {
    label: "扩图接出图片" | "扩图接出多张图片";
    mediaSource: "image_to_image";
    modelName: string;
  };
  selection: {
    after: "select-first-result-node";
  };
  diagnosticMetadata: {
    dryRun: true;
    sourceNodeKind: "image" | "other";
    visualOperation: "outpaint";
  };
};

export type CanvasCommand = CropImageCanvasCommand | OutpaintImageCanvasCommand;
