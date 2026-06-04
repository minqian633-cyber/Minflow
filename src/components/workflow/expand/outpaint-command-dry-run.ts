import type {
  CanvasCommandDiagnosticUrlKind,
  CanvasCommandImageSourceDiagnostic,
  OutpaintImageCanvasCommand,
} from "../canvas-command-types";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "./expand-geometry";

type PlanOutpaintCommandDryRunInput = {
  activeCanvasId: string;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  sourceFrameSize: ExpandSize;
  sourceNaturalSize: ExpandSize;
  targetFrameRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  aspectRatioPreset: ExpandAspectPreset;
  model: string;
  resolution: WorkflowImageParams["resolution"];
  count: number;
  prompt: string;
  generatedAt: number;
};

export type OutpaintCommandDryRunDiagnostic = {
  valid: boolean;
  normalizedCount: number;
  sourceFrameSize: ExpandSize;
  sourceNaturalSize: ExpandSize;
  targetFrameRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  outputPlacementIntent: "target-frame";
  warnings: string[];
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
};

export type OutpaintCommandDryRunResult = {
  command: OutpaintImageCanvasCommand;
  diagnostic: OutpaintCommandDryRunDiagnostic;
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

function createSafeOutpaintImageUrlDiagnostic(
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

function toFiniteNumber(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function normalizeExpandSize(size: ExpandSize): ExpandSize {
  return {
    width: Math.max(0, Math.round(toFiniteNumber(size.width))),
    height: Math.max(0, Math.round(toFiniteNumber(size.height))),
  };
}

function normalizeExpandRect(rect: ExpandRect): ExpandRect {
  return {
    x: Math.round(toFiniteNumber(rect.x)),
    y: Math.round(toFiniteNumber(rect.y)),
    width: Math.max(0, Math.round(toFiniteNumber(rect.width))),
    height: Math.max(0, Math.round(toFiniteNumber(rect.height))),
  };
}

function normalizeExpandMargins(margins: ExpandMargins): ExpandMargins {
  return {
    left: Math.max(0, Math.round(toFiniteNumber(margins.left))),
    top: Math.max(0, Math.round(toFiniteNumber(margins.top))),
    right: Math.max(0, Math.round(toFiniteNumber(margins.right))),
    bottom: Math.max(0, Math.round(toFiniteNumber(margins.bottom))),
  };
}

export function normalizeOutpaintCommandCount(count: number): number {
  return Math.min(Math.max(Math.floor(Number.isFinite(count) ? count : 1), 1), 4);
}

function rectContainsSourceFrame(targetFrameRect: ExpandRect, sourceFrameSize: ExpandSize): boolean {
  return (
    targetFrameRect.x <= 0 &&
    targetFrameRect.y <= 0 &&
    targetFrameRect.x + targetFrameRect.width >= sourceFrameSize.width &&
    targetFrameRect.y + targetFrameRect.height >= sourceFrameSize.height
  );
}

function hasPositiveSize(size: ExpandSize): boolean {
  return size.width > 0 && size.height > 0;
}

function hasPositiveRect(rect: ExpandRect): boolean {
  return rect.width > 0 && rect.height > 0;
}

function hasExpandMargins(margins: ExpandMargins): boolean {
  return margins.left > 0 || margins.top > 0 || margins.right > 0 || margins.bottom > 0;
}

export function planOutpaintCommandDryRun(input: PlanOutpaintCommandDryRunInput): OutpaintCommandDryRunResult {
  const sourceImage = createSafeOutpaintImageUrlDiagnostic(input.sourceImageParams.sourceImageUrl, input.sourceImageParams);
  const sourceFrameSize = normalizeExpandSize(input.sourceFrameSize);
  const sourceNaturalSize = normalizeExpandSize(input.sourceNaturalSize);
  const targetFrameRect = normalizeExpandRect(input.targetFrameRect);
  const marginsCanvas = normalizeExpandMargins(input.marginsCanvas);
  const normalizedCount = normalizeOutpaintCommandCount(input.count);
  const prompt = input.prompt.trim();
  const model = input.model.trim();
  const warnings: string[] = [];

  if (!sourceImage.hasSourceImageUrl) warnings.push("missing-source-image-url");
  if (!hasPositiveSize(sourceFrameSize)) warnings.push("invalid-source-frame-size");
  if (!hasPositiveSize(sourceNaturalSize)) warnings.push("invalid-source-natural-size");
  if (!hasPositiveRect(targetFrameRect)) warnings.push("invalid-target-frame-rect");
  if (hasPositiveRect(targetFrameRect) && hasPositiveSize(sourceFrameSize) && !rectContainsSourceFrame(targetFrameRect, sourceFrameSize)) {
    warnings.push("target-frame-does-not-contain-source");
  }
  if (!hasExpandMargins(marginsCanvas)) warnings.push("missing-expand-margins");
  if (normalizedCount !== input.count) warnings.push("normalized-request-count");
  if (!model) warnings.push("missing-model");

  const command: OutpaintImageCanvasCommand = {
    type: "outpaint-image",
    commandId: `outpaint-command-${input.sourceNode.id}-${input.generatedAt}`,
    canvasId: input.activeCanvasId,
    sourceNodeId: input.sourceNode.id,
    sourceImage,
    sourceFrameSize,
    sourceNaturalSize,
    targetFrameRect,
    marginsCanvas,
    aspectRatioPreset: input.aspectRatioPreset,
    generation: {
      model,
      resolution: input.resolution,
      count: normalizedCount,
      promptPresent: prompt.length > 0,
      promptLength: prompt.length,
    },
    output: {
      placement: {
        kind: "target-frame",
      },
      resultNodeGap: "default",
    },
    history: {
      label: normalizedCount > 1 ? "扩图接出多张图片" : "扩图接出图片",
      mediaSource: "image_to_image",
      modelName: model,
    },
    selection: {
      after: "select-first-result-node",
    },
    diagnosticMetadata: {
      dryRun: true,
      sourceNodeKind: input.sourceNode.data.kind === "image" ? "image" : "other",
      visualOperation: "outpaint",
    },
  };

  return {
    command,
    diagnostic: {
      valid: warnings.filter((warning) => warning !== "normalized-request-count").length === 0,
      normalizedCount,
      sourceFrameSize,
      sourceNaturalSize,
      targetFrameRect,
      marginsCanvas,
      outputPlacementIntent: command.output.placement.kind,
      warnings,
      hasSourceImageUrl: sourceImage.hasSourceImageUrl,
      sourceImageUrlKind: sourceImage.sourceImageUrlKind,
      sourceImageUrlLength: sourceImage.sourceImageUrlLength,
    },
  };
}
