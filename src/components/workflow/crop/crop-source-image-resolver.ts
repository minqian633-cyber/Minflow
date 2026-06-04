import type { CanvasCommandDiagnosticUrlKind, CropImageCanvasCommand } from "../canvas-command-types";

export type CropSourceImageResolverRequirements = {
  needsExecutableImageUrl: boolean;
  needsNaturalSize: boolean;
  needsStableBrowserReadableSource: boolean;
  canProceedWithCommandSummaryOnly: false;
  reason: string;
  warnings: string[];
};

export type CropSourceImageResolverDiagnostic = {
  sourceNodeId: string;
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
  hasSourceImageArtifactId: boolean;
  sourceWidth: number;
  sourceHeight: number;
  cropWidth: number;
  cropHeight: number;
  wouldNeedStableSource: boolean;
  wouldRequireExecutionUrl: boolean;
  wouldNeedArtifactResolution: boolean;
  wouldNeedBlobUrlResolution: boolean;
  wouldNeedRemoteFetchOrCorsSafeImageLoad: boolean;
  warnings: string[];
};

export type CropSourceImageResolverDryRunResult = {
  valid: boolean;
  sourceNodeId: string;
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
  hasSourceImageArtifactId: boolean;
  sourceWidth: number;
  sourceHeight: number;
  cropWidth: number;
  cropHeight: number;
  wouldNeedStableSource: boolean;
  wouldRequireExecutionUrl: boolean;
  wouldNeedArtifactResolution: boolean;
  wouldNeedBlobUrlResolution: boolean;
  wouldNeedRemoteFetchOrCorsSafeImageLoad: boolean;
  requirements: CropSourceImageResolverRequirements;
  diagnostic: CropSourceImageResolverDiagnostic;
  warnings: string[];
};

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function getSourceDimension(command: CropImageCanvasCommand, key: "width" | "height"): number {
  const sourceImageValue = key === "width" ? command.sourceImage?.width : command.sourceImage?.height;
  const naturalValue = key === "width" ? command.sourceNaturalSize?.width : command.sourceNaturalSize?.height;
  return Math.max(0, Math.round(toFiniteNumber(sourceImageValue || naturalValue)));
}

function getCropDimension(command: CropImageCanvasCommand, key: "width" | "height"): number {
  const value = key === "width" ? command.cropPixelRect?.width : command.cropPixelRect?.height;
  return Math.max(0, Math.round(toFiniteNumber(value)));
}

function createInvalidResolverResult(warnings: string[]): CropSourceImageResolverDryRunResult {
  const requirements: CropSourceImageResolverRequirements = {
    needsExecutableImageUrl: true,
    needsNaturalSize: true,
    needsStableBrowserReadableSource: true,
    canProceedWithCommandSummaryOnly: false,
    reason: warnings[0] ?? "invalid-command",
    warnings,
  };
  const diagnostic: CropSourceImageResolverDiagnostic = {
    sourceNodeId: "",
    hasSourceImageUrl: false,
    sourceImageUrlKind: "missing",
    sourceImageUrlLength: 0,
    hasSourceImageArtifactId: false,
    sourceWidth: 0,
    sourceHeight: 0,
    cropWidth: 0,
    cropHeight: 0,
    wouldNeedStableSource: true,
    wouldRequireExecutionUrl: false,
    wouldNeedArtifactResolution: false,
    wouldNeedBlobUrlResolution: false,
    wouldNeedRemoteFetchOrCorsSafeImageLoad: false,
    warnings,
  };

  return {
    valid: false,
    sourceNodeId: diagnostic.sourceNodeId,
    hasSourceImageUrl: diagnostic.hasSourceImageUrl,
    sourceImageUrlKind: diagnostic.sourceImageUrlKind,
    sourceImageUrlLength: diagnostic.sourceImageUrlLength,
    hasSourceImageArtifactId: diagnostic.hasSourceImageArtifactId,
    sourceWidth: diagnostic.sourceWidth,
    sourceHeight: diagnostic.sourceHeight,
    cropWidth: diagnostic.cropWidth,
    cropHeight: diagnostic.cropHeight,
    wouldNeedStableSource: diagnostic.wouldNeedStableSource,
    wouldRequireExecutionUrl: diagnostic.wouldRequireExecutionUrl,
    wouldNeedArtifactResolution: diagnostic.wouldNeedArtifactResolution,
    wouldNeedBlobUrlResolution: diagnostic.wouldNeedBlobUrlResolution,
    wouldNeedRemoteFetchOrCorsSafeImageLoad: diagnostic.wouldNeedRemoteFetchOrCorsSafeImageLoad,
    requirements,
    diagnostic,
    warnings,
  };
}

function getResolverReason(warnings: string[]): string {
  if (warnings.includes("missing-source-image-reference")) return "missing-source-image-reference";
  if (warnings.includes("invalid-source-size")) return "invalid-source-size";
  if (warnings.includes("invalid-crop-size")) return "invalid-crop-size";
  return "command-summary-requires-executable-source";
}

export function resolveCropSourceImageDryRun(
  command: CropImageCanvasCommand | null | undefined
): CropSourceImageResolverDryRunResult {
  if (!command) return createInvalidResolverResult(["missing-command"]);

  const warnings: string[] = [];
  const sourceNodeId = command.sourceNodeId ?? "";
  const hasSourceImageUrl = Boolean(command.sourceImage?.hasSourceImageUrl);
  const sourceImageUrlKind = command.sourceImage?.sourceImageUrlKind ?? "missing";
  const sourceImageUrlLength = Math.max(0, Math.round(toFiniteNumber(command.sourceImage?.sourceImageUrlLength)));
  const hasSourceImageArtifactId = Boolean(command.sourceImage?.sourceImageArtifactId);
  const sourceWidth = getSourceDimension(command, "width");
  const sourceHeight = getSourceDimension(command, "height");
  const cropWidth = getCropDimension(command, "width");
  const cropHeight = getCropDimension(command, "height");

  if (!sourceNodeId) warnings.push("missing-source-node-id");
  if (!hasSourceImageUrl && !hasSourceImageArtifactId) warnings.push("missing-source-image-reference");
  if (sourceWidth <= 0 || sourceHeight <= 0) warnings.push("invalid-source-size");
  if (cropWidth <= 0 || cropHeight <= 0) warnings.push("invalid-crop-size");

  const wouldNeedArtifactResolution = !hasSourceImageUrl && hasSourceImageArtifactId;
  const wouldNeedBlobUrlResolution = sourceImageUrlKind === "blob";
  const wouldNeedRemoteFetchOrCorsSafeImageLoad = sourceImageUrlKind === "remote";
  const wouldNeedStableSource =
    sourceImageUrlKind === "blob" ||
    sourceImageUrlKind === "data" ||
    sourceImageUrlKind === "unknown" ||
    sourceImageUrlKind === "missing" ||
    wouldNeedArtifactResolution;
  const wouldRequireExecutionUrl = hasSourceImageUrl || hasSourceImageArtifactId;

  if (wouldNeedArtifactResolution) warnings.push("artifact-resolution-required");
  if (wouldNeedStableSource) warnings.push("stable-browser-readable-source-required");
  if (wouldNeedRemoteFetchOrCorsSafeImageLoad) warnings.push("remote-cors-safe-image-load-required");
  if (wouldRequireExecutionUrl) warnings.push("execution-url-required");

  const valid =
    Boolean(sourceNodeId) &&
    (hasSourceImageUrl || hasSourceImageArtifactId) &&
    sourceWidth > 0 &&
    sourceHeight > 0 &&
    cropWidth > 0 &&
    cropHeight > 0;
  const requirements: CropSourceImageResolverRequirements = {
    needsExecutableImageUrl: true,
    needsNaturalSize: sourceWidth <= 0 || sourceHeight <= 0,
    needsStableBrowserReadableSource: wouldNeedStableSource,
    canProceedWithCommandSummaryOnly: false,
    reason: getResolverReason(warnings),
    warnings,
  };
  const diagnostic: CropSourceImageResolverDiagnostic = {
    sourceNodeId,
    hasSourceImageUrl,
    sourceImageUrlKind,
    sourceImageUrlLength,
    hasSourceImageArtifactId,
    sourceWidth,
    sourceHeight,
    cropWidth,
    cropHeight,
    wouldNeedStableSource,
    wouldRequireExecutionUrl,
    wouldNeedArtifactResolution,
    wouldNeedBlobUrlResolution,
    wouldNeedRemoteFetchOrCorsSafeImageLoad,
    warnings,
  };

  return {
    valid,
    sourceNodeId,
    hasSourceImageUrl,
    sourceImageUrlKind,
    sourceImageUrlLength,
    hasSourceImageArtifactId,
    sourceWidth,
    sourceHeight,
    cropWidth,
    cropHeight,
    wouldNeedStableSource,
    wouldRequireExecutionUrl,
    wouldNeedArtifactResolution,
    wouldNeedBlobUrlResolution,
    wouldNeedRemoteFetchOrCorsSafeImageLoad,
    requirements,
    diagnostic,
    warnings,
  };
}
