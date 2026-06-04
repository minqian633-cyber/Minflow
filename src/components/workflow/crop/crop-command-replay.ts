import type { CanvasCommandDiagnosticUrlKind, CropImageCanvasCommand } from "../canvas-command-types";

type CropCommandSizeSummary = {
  width: number;
  height: number;
};

type CropCommandRectSummary = CropCommandSizeSummary & {
  x: number;
  y: number;
};

export type CropCommandPlannedSideEffects = {
  wouldResolveSourceImage: boolean;
  wouldExportCrop: boolean;
  wouldStoreAsset: boolean;
  wouldBuildOperation: boolean;
  wouldApplyCanvasStateChange: boolean;
  wouldWriteMediaHistory: boolean;
  wouldSelectResultNode: boolean;
};

export type CropCommandReplayDiagnostic = {
  commandId: string;
  commandType: CropImageCanvasCommand["type"] | "unknown";
  sourceNodeId: string;
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
  sourceFrameSize: CropCommandSizeSummary;
  sourceNaturalSize: CropCommandSizeSummary;
  cropPixelRect: CropCommandRectSummary;
  cropFrameRect: CropCommandRectSummary;
  outputPlacementIntent: CropImageCanvasCommand["output"]["placement"]["kind"] | "unknown";
  historyLabel: CropImageCanvasCommand["history"]["label"] | "unknown";
  selectionIntent: CropImageCanvasCommand["selection"]["after"] | "unknown";
  warnings: string[];
};

export type CropCommandDryRunReplayResult = {
  commandId: string;
  commandType: CropImageCanvasCommand["type"] | "unknown";
  sourceNodeId: string;
  valid: boolean;
  plannedSideEffects: CropCommandPlannedSideEffects;
  diagnostic: CropCommandReplayDiagnostic;
  warnings: string[];
};

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function createSizeSummary(size: { width?: number; height?: number } | null | undefined): CropCommandSizeSummary {
  return {
    width: toFiniteNumber(size?.width),
    height: toFiniteNumber(size?.height),
  };
}

function createRectSummary(
  rect: { x?: number; y?: number; width?: number; height?: number } | null | undefined
): CropCommandRectSummary {
  return {
    x: toFiniteNumber(rect?.x),
    y: toFiniteNumber(rect?.y),
    width: toFiniteNumber(rect?.width),
    height: toFiniteNumber(rect?.height),
  };
}

function hasPositiveSize(size: CropCommandSizeSummary): boolean {
  return size.width > 0 && size.height > 0;
}

function hasPositiveRect(rect: CropCommandRectSummary): boolean {
  return rect.width > 0 && rect.height > 0;
}

function createEmptyPlannedSideEffects(): CropCommandPlannedSideEffects {
  return {
    wouldResolveSourceImage: false,
    wouldExportCrop: false,
    wouldStoreAsset: false,
    wouldBuildOperation: false,
    wouldApplyCanvasStateChange: false,
    wouldWriteMediaHistory: false,
    wouldSelectResultNode: false,
  };
}

function createInvalidReplayResult(warnings: string[]): CropCommandDryRunReplayResult {
  const plannedSideEffects = createEmptyPlannedSideEffects();
  const diagnostic: CropCommandReplayDiagnostic = {
    commandId: "",
    commandType: "unknown",
    sourceNodeId: "",
    hasSourceImageUrl: false,
    sourceImageUrlKind: "missing",
    sourceImageUrlLength: 0,
    sourceFrameSize: { width: 0, height: 0 },
    sourceNaturalSize: { width: 0, height: 0 },
    cropPixelRect: { x: 0, y: 0, width: 0, height: 0 },
    cropFrameRect: { x: 0, y: 0, width: 0, height: 0 },
    outputPlacementIntent: "unknown",
    historyLabel: "unknown",
    selectionIntent: "unknown",
    warnings,
  };

  return {
    commandId: diagnostic.commandId,
    commandType: diagnostic.commandType,
    sourceNodeId: diagnostic.sourceNodeId,
    valid: false,
    plannedSideEffects,
    diagnostic,
    warnings,
  };
}

export function executeCropCommandDryRun(
  command: CropImageCanvasCommand | null | undefined
): CropCommandDryRunReplayResult {
  if (!command) return createInvalidReplayResult(["missing-command"]);

  const warnings: string[] = [];
  const commandType = command.type === "crop-image" ? command.type : "unknown";
  const sourceFrameSize = createSizeSummary(command.sourceFrameSize);
  const sourceNaturalSize = createSizeSummary(command.sourceNaturalSize);
  const cropPixelRect = createRectSummary(command.cropPixelRect);
  const cropFrameRect = createRectSummary(command.cropFrameRect);
  const hasSourceImageUrl = Boolean(command.sourceImage?.hasSourceImageUrl);
  const sourceImageUrlKind = command.sourceImage?.sourceImageUrlKind ?? "missing";
  const sourceImageUrlLength = Math.max(0, Math.round(toFiniteNumber(command.sourceImage?.sourceImageUrlLength)));
  const sourceImageArtifactId = command.sourceImage?.sourceImageArtifactId;
  const outputPlacementIntent = command.output?.placement?.kind ?? "unknown";
  const historyLabel = command.history?.label ?? "unknown";
  const selectionIntent = command.selection?.after ?? "unknown";

  if (commandType === "unknown") warnings.push("unsupported-command-type");
  if (!command.commandId) warnings.push("missing-command-id");
  if (!command.sourceNodeId) warnings.push("missing-source-node-id");
  if (!hasSourceImageUrl && !sourceImageArtifactId) warnings.push("missing-source-image-reference");
  if (!hasPositiveSize(sourceFrameSize)) warnings.push("invalid-source-frame-size");
  if (!hasPositiveSize(sourceNaturalSize)) warnings.push("invalid-source-natural-size");
  if (!hasPositiveRect(cropPixelRect)) warnings.push("invalid-crop-pixel-rect");
  if (!hasPositiveRect(cropFrameRect)) warnings.push("invalid-crop-frame-rect");
  if (cropPixelRect.x >= sourceNaturalSize.width || cropPixelRect.y >= sourceNaturalSize.height) {
    warnings.push("crop-origin-out-of-bounds");
  }
  if (
    cropPixelRect.x + cropPixelRect.width > sourceNaturalSize.width ||
    cropPixelRect.y + cropPixelRect.height > sourceNaturalSize.height
  ) {
    warnings.push("crop-size-out-of-bounds");
  }
  if (command.output?.mimeType !== "image/png" || !command.output?.imageName) warnings.push("invalid-output-intent");
  if (outputPlacementIntent !== "right-of-source") warnings.push("unsupported-output-placement");
  if (historyLabel !== "裁剪图片" || command.history?.mediaSource !== "image_to_image" || command.history?.modelName !== "local-crop") {
    warnings.push("invalid-history-intent");
  }
  if (selectionIntent !== "select-result-node") warnings.push("invalid-selection-intent");

  const wouldResolveSourceImage = hasSourceImageUrl || Boolean(sourceImageArtifactId);
  const wouldExportCrop =
    wouldResolveSourceImage &&
    hasPositiveSize(sourceNaturalSize) &&
    hasPositiveRect(cropPixelRect) &&
    !warnings.includes("crop-origin-out-of-bounds") &&
    !warnings.includes("crop-size-out-of-bounds");
  const wouldStoreAsset = wouldExportCrop && command.output?.mimeType === "image/png" && Boolean(command.output?.imageName);
  const wouldBuildOperation =
    wouldStoreAsset &&
    outputPlacementIntent === "right-of-source" &&
    historyLabel === "裁剪图片" &&
    selectionIntent === "select-result-node";

  const plannedSideEffects: CropCommandPlannedSideEffects = {
    wouldResolveSourceImage,
    wouldExportCrop,
    wouldStoreAsset,
    wouldBuildOperation,
    wouldApplyCanvasStateChange: wouldBuildOperation,
    wouldWriteMediaHistory: wouldBuildOperation,
    wouldSelectResultNode: selectionIntent === "select-result-node",
  };

  const diagnostic: CropCommandReplayDiagnostic = {
    commandId: command.commandId,
    commandType,
    sourceNodeId: command.sourceNodeId,
    hasSourceImageUrl,
    sourceImageUrlKind,
    sourceImageUrlLength,
    sourceFrameSize,
    sourceNaturalSize,
    cropPixelRect,
    cropFrameRect,
    outputPlacementIntent,
    historyLabel,
    selectionIntent,
    warnings,
  };

  return {
    commandId: diagnostic.commandId,
    commandType: diagnostic.commandType,
    sourceNodeId: diagnostic.sourceNodeId,
    valid: warnings.length === 0,
    plannedSideEffects,
    diagnostic,
    warnings,
  };
}
