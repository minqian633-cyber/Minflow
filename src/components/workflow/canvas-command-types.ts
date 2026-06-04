import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "./crop/crop-geometry";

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

export type CanvasCommand = CropImageCanvasCommand;
