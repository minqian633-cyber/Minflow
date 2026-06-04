import type {
  CanvasCommandDiagnosticUrlKind,
  CanvasCommandImageSourceDiagnostic,
  RedrawImageCanvasCommand,
} from "../canvas-command-types";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import type { RedrawProcessMode } from "./redraw-operation";

export type RedrawCommandMultiplier = "1x" | "2x" | "4x" | "8x";

type PlanRedrawCommandDryRunInput = {
  activeCanvasId: string;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  maskPayload: string;
  maskWidth: number;
  maskHeight: number;
  prompt: string;
  processMode?: RedrawProcessMode;
  multiplier?: string;
  generatedAt: number;
};

export type RedrawCommandDryRunDiagnostic = {
  valid: boolean;
  processMode: RedrawProcessMode;
  lockUnmaskedPixels: boolean;
  normalizedMultiplier: RedrawCommandMultiplier;
  requestedCount: number;
  maskWidth: number;
  maskHeight: number;
  sourceSizeMatch: boolean | "unknown";
  outputPlacementIntent: "right-of-source";
  warnings: string[];
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
};

export type RedrawCommandDryRunResult = {
  command: RedrawImageCanvasCommand;
  diagnostic: RedrawCommandDryRunDiagnostic;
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

function createSafeRedrawImageUrlDiagnostic(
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

function normalizeProcessMode(processMode: RedrawProcessMode | undefined): RedrawProcessMode {
  return processMode === "manual" ? "manual" : "auto";
}

export function normalizeRedrawCommandMultiplier(multiplier: string | undefined): RedrawCommandMultiplier {
  return multiplier === "2x" || multiplier === "4x" || multiplier === "8x" ? multiplier : "1x";
}

function getRedrawCommandCount(multiplier: RedrawCommandMultiplier): number {
  const count = Number.parseInt(multiplier, 10);
  return Number.isFinite(count) ? Math.min(Math.max(count, 1), 8) : 1;
}

function normalizePositiveInteger(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function getSourceSizeMatch(
  imageParams: Pick<WorkflowImageParams, "sourceImageWidth" | "sourceImageHeight">,
  maskWidth: number,
  maskHeight: number
): boolean | "unknown" {
  if (!imageParams.sourceImageWidth || !imageParams.sourceImageHeight) return "unknown";
  return imageParams.sourceImageWidth === maskWidth && imageParams.sourceImageHeight === maskHeight;
}

export function planRedrawCommandDryRun(input: PlanRedrawCommandDryRunInput): RedrawCommandDryRunResult {
  const sourceImage = createSafeRedrawImageUrlDiagnostic(input.sourceImageParams.sourceImageUrl, input.sourceImageParams);
  const maskWidth = normalizePositiveInteger(input.maskWidth);
  const maskHeight = normalizePositiveInteger(input.maskHeight);
  const prompt = input.prompt.trim();
  const processMode = normalizeProcessMode(input.processMode);
  const lockUnmaskedPixels = processMode === "auto";
  const normalizedMultiplier = normalizeRedrawCommandMultiplier(input.multiplier ?? input.sourceImageParams.multiplier);
  const requestedCount = getRedrawCommandCount(normalizedMultiplier);
  const sourceSizeMatch = getSourceSizeMatch(input.sourceImageParams, maskWidth, maskHeight);
  const maskPayload = typeof input.maskPayload === "string" ? input.maskPayload.trim() : "";
  const model = input.sourceImageParams.model.trim();
  const warnings: string[] = [];

  if (!sourceImage.hasSourceImageUrl) warnings.push("missing-source-image-url");
  if (maskWidth <= 0 || maskHeight <= 0) warnings.push("invalid-mask-size");
  if (!maskPayload) warnings.push("missing-mask-payload");
  if (sourceSizeMatch === false) warnings.push("mask-size-mismatch");
  if (normalizedMultiplier !== (input.multiplier ?? input.sourceImageParams.multiplier)) warnings.push("normalized-redraw-multiplier");
  if (!model) warnings.push("missing-model");

  const command: RedrawImageCanvasCommand = {
    type: "redraw-image",
    commandId: `redraw-command-${input.sourceNode.id}-${input.generatedAt}`,
    canvasId: input.activeCanvasId,
    sourceNodeId: input.sourceNode.id,
    sourceImage,
    mask: {
      hasMaskPayload: maskPayload.length > 0,
      maskPayloadLength: maskPayload.length,
      width: maskWidth,
      height: maskHeight,
      sourceSizeMatch,
    },
    generation: {
      model,
      ratio: input.sourceImageParams.aspectRatio.includes(":") ? input.sourceImageParams.aspectRatio : "1:1",
      quality: input.sourceImageParams.quality,
      resolution: input.sourceImageParams.resolution,
      multiplier: normalizedMultiplier,
      count: requestedCount,
      promptPresent: prompt.length > 0,
      promptLength: prompt.length,
      processMode,
      lockUnmaskedPixels,
    },
    output: {
      placement: {
        kind: "right-of-source",
      },
      runningResultNode: true,
    },
    history: {
      runningLabel: "局部重绘中",
      successLabel: requestedCount > 1 ? "局部重绘接出多张图片" : "局部重绘接出图片",
      mediaSource: "image_to_image",
      modelName: model,
    },
    selection: {
      after: "select-result-node",
    },
    diagnosticMetadata: {
      dryRun: true,
      sourceNodeKind: input.sourceNode.data.kind === "image" ? "image" : "other",
      visualOperation: "redraw",
    },
  };

  return {
    command,
    diagnostic: {
      valid: warnings.filter((warning) => warning !== "normalized-redraw-multiplier").length === 0,
      processMode,
      lockUnmaskedPixels,
      normalizedMultiplier,
      requestedCount,
      maskWidth,
      maskHeight,
      sourceSizeMatch,
      outputPlacementIntent: command.output.placement.kind,
      warnings,
      hasSourceImageUrl: sourceImage.hasSourceImageUrl,
      sourceImageUrlKind: sourceImage.sourceImageUrlKind,
      sourceImageUrlLength: sourceImage.sourceImageUrlLength,
    },
  };
}
