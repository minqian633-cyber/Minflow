import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "./crop/crop-geometry";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "./expand/expand-geometry";
import type { RedrawProcessMode } from "./redraw/redraw-operation";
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

export type RedrawImageCanvasCommand = {
  type: "redraw-image";
  commandId: string;
  canvasId: string;
  sourceNodeId: string;
  sourceImage: CanvasCommandImageSourceDiagnostic;
  mask: {
    hasMaskPayload: boolean;
    maskPayloadLength: number;
    width: number;
    height: number;
    sourceSizeMatch: boolean | "unknown";
  };
  generation: {
    model: string;
    ratio: string;
    quality: WorkflowImageParams["quality"];
    resolution: WorkflowImageParams["resolution"];
    multiplier: "1x" | "2x" | "4x" | "8x";
    count: number;
    promptPresent: boolean;
    promptLength: number;
    processMode: RedrawProcessMode;
    lockUnmaskedPixels: boolean;
  };
  output: {
    placement: {
      kind: "right-of-source";
    };
    runningResultNode: true;
  };
  history: {
    runningLabel: "局部重绘中";
    successLabel: "局部重绘接出图片" | "局部重绘接出多张图片";
    mediaSource: "image_to_image";
    modelName: string;
  };
  selection: {
    after: "select-result-node";
  };
  diagnosticMetadata: {
    dryRun: true;
    sourceNodeKind: "image" | "other";
    visualOperation: "redraw";
  };
};

export type GenerateImageCanvasCommand = {
  type: "generate-image";
  commandId: string;
  canvasId: string;
  targetNodeId: string;
  targetNodeKind: "image" | "other";
  prompt: {
    present: boolean;
    length: number;
    finalPromptSectionCount: number;
  };
  references: {
    directReferenceCount: number;
    referencedTextPromptCount: number;
    referencedImageCount: number;
    inputArtifactCount: number;
    imageSources: CanvasCommandImageSourceDiagnostic[];
    resolvedFromOptionsNodes: boolean | "unknown";
  };
  generation: {
    model: string;
    ratio: string;
    quality: WorkflowImageParams["quality"];
    resolution: WorkflowImageParams["resolution"];
    multiplier: string;
    count: number;
    mode: "text-to-image" | "image-to-image";
  };
  output: {
    placement: {
      kind: "update-target-node";
    };
    cancellation: {
      canCancel: true;
    };
  };
  history: {
    runningLabel: "图片生成中";
    successLabel: "生成图片" | "生成多张图片";
    mediaSource: "text_to_image" | "image_to_image";
    modelName: string;
  };
  selection: {
    after: "select-target-node";
  };
  diagnosticMetadata: {
    dryRun: true;
    targetNodeKind: "image" | "other";
    visualOperation: "image-generation";
  };
};

export type CanvasCommand =
  | CropImageCanvasCommand
  | OutpaintImageCanvasCommand
  | RedrawImageCanvasCommand
  | GenerateImageCanvasCommand;
