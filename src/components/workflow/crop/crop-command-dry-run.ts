import type {
  CanvasCommandDiagnosticUrlKind,
  CanvasCommandImageSourceDiagnostic,
  CropImageCanvasCommand,
} from "../canvas-command-types";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "./crop-geometry";

type PlanCropCommandDryRunInput = {
  activeCanvasId: string;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  sourceFrameSize: CropSize;
  sourceNaturalSize: CropSize;
  cropFrameRect: CropRect;
  cropPixelRect: CropPixelRect;
  aspectRatioPreset: CropAspectPreset;
  generatedAt: number;
};

export type CropCommandDryRunDiagnostic = {
  valid: boolean;
  normalizedCropPixelRect: CropPixelRect;
  sourceNaturalSize: CropSize;
  outputPlacementIntent: "right-of-source";
  warnings: string[];
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
};

export type CropCommandDryRunResult = {
  command: CropImageCanvasCommand;
  diagnostic: CropCommandDryRunDiagnostic;
};

function getSafeImageUrlKind(url: string | null | undefined): CanvasCommandDiagnosticUrlKind {
  const value = typeof url === "string" ? url.trim() : "";
  if (!value) return "missing";
  if (value.startsWith("data:")) return "data";
  if (value.startsWith("blob:")) return "blob";
  if (/^https?:\/\//i.test(value)) return "remote";
  if (value.startsWith("/") || value.startsWith("file:")) return "local";
  return "unknown";
}

export function createSafeImageUrlDiagnostic(
  url: string | null | undefined,
  imageParams?: Pick<WorkflowImageParams, "sourceImageArtifactId" | "sourceImageWidth" | "sourceImageHeight">
): CanvasCommandImageSourceDiagnostic {
  const value = typeof url === "string" ? url.trim() : "";
  return {
    hasSourceImageUrl: value.length > 0,
    sourceImageUrlKind: getSafeImageUrlKind(value),
    sourceImageUrlLength: value.length,
    sourceImageArtifactId: imageParams?.sourceImageArtifactId,
    width: imageParams?.sourceImageWidth,
    height: imageParams?.sourceImageHeight,
  };
}

export function normalizeCropCommandRect(cropPixelRect: CropPixelRect, sourceNaturalSize: CropSize): CropPixelRect {
  const naturalWidth = Math.max(0, Math.round(sourceNaturalSize.width || 0));
  const naturalHeight = Math.max(0, Math.round(sourceNaturalSize.height || 0));
  const nextRect = {
    x: Math.max(0, Math.round(cropPixelRect.x)),
    y: Math.max(0, Math.round(cropPixelRect.y)),
    width: Math.max(1, Math.round(cropPixelRect.width)),
    height: Math.max(1, Math.round(cropPixelRect.height)),
  };

  if (naturalWidth <= 0 || naturalHeight <= 0) return nextRect;
  nextRect.width = Math.min(nextRect.width, Math.max(1, naturalWidth - nextRect.x));
  nextRect.height = Math.min(nextRect.height, Math.max(1, naturalHeight - nextRect.y));
  return nextRect;
}

export function planCropCommandDryRun(input: PlanCropCommandDryRunInput): CropCommandDryRunResult {
  const sourceImage = createSafeImageUrlDiagnostic(input.sourceImageParams.sourceImageUrl, input.sourceImageParams);
  const normalizedCropPixelRect = normalizeCropCommandRect(input.cropPixelRect, input.sourceNaturalSize);
  const warnings: string[] = [];

  if (!sourceImage.hasSourceImageUrl) warnings.push("missing-source-image-url");
  if (input.sourceNaturalSize.width <= 0 || input.sourceNaturalSize.height <= 0) warnings.push("invalid-source-natural-size");
  if (normalizedCropPixelRect.width <= 0 || normalizedCropPixelRect.height <= 0) warnings.push("invalid-crop-rect");
  if (
    input.sourceNaturalSize.width > 0 &&
    input.sourceNaturalSize.height > 0 &&
    (normalizedCropPixelRect.x >= input.sourceNaturalSize.width || normalizedCropPixelRect.y >= input.sourceNaturalSize.height)
  ) {
    warnings.push("crop-origin-out-of-bounds");
  }

  const command: CropImageCanvasCommand = {
    type: "crop-image",
    commandId: `crop-command-${input.sourceNode.id}-${input.generatedAt}`,
    canvasId: input.activeCanvasId,
    sourceNodeId: input.sourceNode.id,
    sourceImage,
    sourceFrameSize: input.sourceFrameSize,
    sourceNaturalSize: input.sourceNaturalSize,
    cropFrameRect: input.cropFrameRect,
    cropPixelRect: normalizedCropPixelRect,
    aspectRatioPreset: input.aspectRatioPreset,
    output: {
      imageName: `crop-${input.generatedAt}.png`,
      mimeType: "image/png",
      placement: {
        kind: "right-of-source",
      },
    },
    history: {
      label: "裁剪图片",
      mediaSource: "image_to_image",
      modelName: "local-crop",
    },
    selection: {
      after: "select-result-node",
    },
    diagnosticMetadata: {
      dryRun: true,
      sourceNodeKind: input.sourceNode.data.kind === "image" ? "image" : "other",
      visualOperation: "crop",
    },
  };

  return {
    command,
    diagnostic: {
      valid: warnings.length === 0,
      normalizedCropPixelRect,
      sourceNaturalSize: input.sourceNaturalSize,
      outputPlacementIntent: command.output.placement.kind,
      warnings,
      hasSourceImageUrl: sourceImage.hasSourceImageUrl,
      sourceImageUrlKind: sourceImage.sourceImageUrlKind,
      sourceImageUrlLength: sourceImage.sourceImageUrlLength,
    },
  };
}
