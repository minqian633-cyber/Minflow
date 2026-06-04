import type { CanvasCommandDiagnosticUrlKind, CropImageCanvasCommand } from "../canvas-command-types";
import type { CropSourceImageResolverDryRunResult } from "./crop-source-image-resolver";

export type CropPlannedExportContract = {
  wouldLoadSourceImage: boolean;
  wouldCreateCanvas: boolean;
  wouldDrawCropRect: boolean;
  wouldCreateBlob: boolean;
  outputMimeType: "image/png";
  outputWidth: number;
  outputHeight: number;
  requiresExecutableImageUrl: boolean;
  requiresBrowserCanvas: boolean;
  warnings: string[];
};

export type CropPlannedStorageContract = {
  wouldStoreAsset: boolean;
  storageSource: "generated";
  imageNameIntent: string;
  outputWidth: number;
  outputHeight: number;
  requiresBlob: boolean;
  wouldReturnAssetId: boolean;
  wouldReturnStoredAssetMetadata: boolean;
  warnings: string[];
};

export type CropPlannedRuntimeDisplayContract = {
  wouldCreateObjectUrl: boolean;
  wouldTrackObjectUrl: boolean;
  objectUrlIsRuntimeOnly: true;
  shouldNotEnterCommand: true;
  shouldNotBePersistedAsStableHistoryUrl: true;
};

export type CropExportStorageRequirements = {
  needsExecutableImageUrl: boolean;
  needsBrowserCanvas: boolean;
  needsBlob: boolean;
  needsIndexedDbStorage: boolean;
  needsRuntimeObjectUrl: boolean;
  needsObjectUrlTracking: boolean;
  canProceedWithoutSideEffects: false;
};

export type CropExportStorageDiagnostic = {
  commandId: string;
  commandType: CropImageCanvasCommand["type"] | "unknown";
  sourceNodeId: string;
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
  hasSourceImageArtifactId: boolean;
  outputMimeType: "image/png" | "unknown";
  outputWidth: number;
  outputHeight: number;
  resolverValid?: boolean;
  warnings: string[];
};

export type CropExportStorageDryRunResult = {
  valid: boolean;
  plannedExport: CropPlannedExportContract;
  plannedStorage: CropPlannedStorageContract;
  plannedRuntimeDisplay: CropPlannedRuntimeDisplayContract;
  requirements: CropExportStorageRequirements;
  diagnostic: CropExportStorageDiagnostic;
  warnings: string[];
};

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function toPositiveInteger(value: unknown): number {
  return Math.max(0, Math.round(toFiniteNumber(value)));
}

function createRequirements(): CropExportStorageRequirements {
  return {
    needsExecutableImageUrl: true,
    needsBrowserCanvas: true,
    needsBlob: true,
    needsIndexedDbStorage: true,
    needsRuntimeObjectUrl: true,
    needsObjectUrlTracking: true,
    canProceedWithoutSideEffects: false,
  };
}

function createRuntimeDisplayPlan(wouldStoreAsset: boolean): CropPlannedRuntimeDisplayContract {
  return {
    wouldCreateObjectUrl: wouldStoreAsset,
    wouldTrackObjectUrl: wouldStoreAsset,
    objectUrlIsRuntimeOnly: true,
    shouldNotEnterCommand: true,
    shouldNotBePersistedAsStableHistoryUrl: true,
  };
}

function createInvalidResult(warnings: string[]): CropExportStorageDryRunResult {
  const plannedExport: CropPlannedExportContract = {
    wouldLoadSourceImage: false,
    wouldCreateCanvas: false,
    wouldDrawCropRect: false,
    wouldCreateBlob: false,
    outputMimeType: "image/png",
    outputWidth: 0,
    outputHeight: 0,
    requiresExecutableImageUrl: true,
    requiresBrowserCanvas: true,
    warnings,
  };
  const plannedStorage: CropPlannedStorageContract = {
    wouldStoreAsset: false,
    storageSource: "generated",
    imageNameIntent: "",
    outputWidth: 0,
    outputHeight: 0,
    requiresBlob: true,
    wouldReturnAssetId: false,
    wouldReturnStoredAssetMetadata: false,
    warnings,
  };
  const diagnostic: CropExportStorageDiagnostic = {
    commandId: "",
    commandType: "unknown",
    sourceNodeId: "",
    hasSourceImageUrl: false,
    sourceImageUrlKind: "missing",
    sourceImageUrlLength: 0,
    hasSourceImageArtifactId: false,
    outputMimeType: "unknown",
    outputWidth: 0,
    outputHeight: 0,
    warnings,
  };

  return {
    valid: false,
    plannedExport,
    plannedStorage,
    plannedRuntimeDisplay: createRuntimeDisplayPlan(false),
    requirements: createRequirements(),
    diagnostic,
    warnings,
  };
}

export function planCropExportStorageDryRun(
  command: CropImageCanvasCommand | null | undefined,
  resolverResult?: CropSourceImageResolverDryRunResult | null
): CropExportStorageDryRunResult {
  if (!command) return createInvalidResult(["missing-command"]);

  const warnings: string[] = [];
  const commandType = command.type === "crop-image" ? command.type : "unknown";
  const commandId = command.commandId ?? "";
  const sourceNodeId = command.sourceNodeId ?? "";
  const hasSourceImageUrl = Boolean(command.sourceImage?.hasSourceImageUrl ?? resolverResult?.hasSourceImageUrl);
  const sourceImageUrlKind = command.sourceImage?.sourceImageUrlKind ?? resolverResult?.sourceImageUrlKind ?? "missing";
  const sourceImageUrlLength = toPositiveInteger(command.sourceImage?.sourceImageUrlLength ?? resolverResult?.sourceImageUrlLength);
  const hasSourceImageArtifactId = Boolean(command.sourceImage?.sourceImageArtifactId ?? resolverResult?.hasSourceImageArtifactId);
  const outputMimeType = command.output?.mimeType === "image/png" ? command.output.mimeType : "unknown";
  const outputWidth = toPositiveInteger(command.cropPixelRect?.width || resolverResult?.cropWidth);
  const outputHeight = toPositiveInteger(command.cropPixelRect?.height || resolverResult?.cropHeight);
  const imageNameIntent = typeof command.output?.imageName === "string" ? command.output.imageName : "";
  const resolverValid = resolverResult?.valid;

  if (commandType === "unknown") warnings.push("unsupported-command-type");
  if (!commandId) warnings.push("missing-command-id");
  if (!sourceNodeId) warnings.push("missing-source-node-id");
  if (!hasSourceImageUrl && !hasSourceImageArtifactId) warnings.push("missing-source-image-reference");
  if (outputWidth <= 0 || outputHeight <= 0) warnings.push("invalid-output-size");
  if (outputMimeType !== "image/png" || !imageNameIntent) warnings.push("invalid-output-intent");
  if (resolverResult && !resolverResult.valid) warnings.push("resolver-dry-run-invalid");

  const wouldLoadSourceImage = hasSourceImageUrl || hasSourceImageArtifactId;
  const wouldCreateCanvas = wouldLoadSourceImage && outputWidth > 0 && outputHeight > 0;
  const wouldDrawCropRect = wouldCreateCanvas;
  const wouldCreateBlob = wouldDrawCropRect && outputMimeType === "image/png";
  const wouldStoreAsset = wouldCreateBlob && Boolean(imageNameIntent);
  const plannedExport: CropPlannedExportContract = {
    wouldLoadSourceImage,
    wouldCreateCanvas,
    wouldDrawCropRect,
    wouldCreateBlob,
    outputMimeType: "image/png",
    outputWidth,
    outputHeight,
    requiresExecutableImageUrl: true,
    requiresBrowserCanvas: true,
    warnings,
  };
  const plannedStorage: CropPlannedStorageContract = {
    wouldStoreAsset,
    storageSource: "generated",
    imageNameIntent,
    outputWidth,
    outputHeight,
    requiresBlob: true,
    wouldReturnAssetId: wouldStoreAsset,
    wouldReturnStoredAssetMetadata: wouldStoreAsset,
    warnings,
  };
  const diagnostic: CropExportStorageDiagnostic = {
    commandId,
    commandType,
    sourceNodeId,
    hasSourceImageUrl,
    sourceImageUrlKind,
    sourceImageUrlLength,
    hasSourceImageArtifactId,
    outputMimeType,
    outputWidth,
    outputHeight,
    resolverValid,
    warnings,
  };

  return {
    valid: warnings.length === 0,
    plannedExport,
    plannedStorage,
    plannedRuntimeDisplay: createRuntimeDisplayPlan(wouldStoreAsset),
    requirements: createRequirements(),
    diagnostic,
    warnings,
  };
}
