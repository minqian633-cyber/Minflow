import type {
  CanvasCommandDiagnosticUrlKind,
  CanvasCommandImageSourceDiagnostic,
  GenerateImageCanvasCommand,
} from "../canvas-command-types";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";

type GenerationContextDiagnosticSummary = {
  directReferenceCount: number;
  referencedTextPromptCount: number;
  referencedImageCount: number;
  finalPromptSectionCount: number;
};

type PlanImageGenerationCommandDryRunInput = {
  activeCanvasId: string;
  targetNode: WorkflowCanvasNode;
  imageParams: WorkflowImageParams;
  prompt: string;
  referenceImageUrls: string[];
  inputArtifactIds: string[];
  contextDiagnostics: GenerationContextDiagnosticSummary;
  referencesResolvedFromOptionsNodes?: boolean;
  generatedAt: number;
};

export type ImageGenerationCommandDryRunDiagnostic = {
  valid: boolean;
  promptPresent: boolean;
  promptLength: number;
  requestedCount: number;
  referenceImageCount: number;
  inputArtifactCount: number;
  historySource: "text_to_image" | "image_to_image";
  outputPlacementIntent: "update-target-node";
  warnings: string[];
  referenceImageUrlKinds: CanvasCommandDiagnosticUrlKind[];
  referenceImageUrlLengths: number[];
};

export type ImageGenerationCommandDryRunResult = {
  command: GenerateImageCanvasCommand;
  diagnostic: ImageGenerationCommandDryRunDiagnostic;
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

function createSafeImageSourceDiagnostic(url: string | null | undefined): CanvasCommandImageSourceDiagnostic {
  const value = typeof url === "string" ? url.trim() : "";
  return {
    hasSourceImageUrl: value.length > 0,
    sourceImageUrlKind: getSafeImageUrlKind(value),
    sourceImageUrlLength: value.length,
  };
}

function getImageGenerationRatio(params: WorkflowImageParams) {
  return params.aspectRatio.includes(":") ? params.aspectRatio : "1:1";
}

export function normalizeImageGenerationCommandCount(multiplier: string | undefined): number {
  const count = Number.parseInt(multiplier ?? "1x", 10);
  if (!Number.isFinite(count)) return 1;

  return Math.min(Math.max(count, 1), 8);
}

function isSupportedQuality(quality: unknown): boolean {
  return quality === "low" || quality === "medium" || quality === "high";
}

function isSupportedResolution(resolution: unknown): boolean {
  return resolution === "1k" || resolution === "2k" || resolution === "4k";
}

export function planImageGenerationCommandDryRun(
  input: PlanImageGenerationCommandDryRunInput
): ImageGenerationCommandDryRunResult {
  const prompt = input.prompt.trim();
  const model = input.imageParams.model.trim();
  const referenceImageSources = input.referenceImageUrls.map(createSafeImageSourceDiagnostic);
  const requestedCount = normalizeImageGenerationCommandCount(input.imageParams.multiplier);
  const historySource = referenceImageSources.length > 0 ? "image_to_image" : "text_to_image";
  const warnings: string[] = [];

  if (input.targetNode.data.kind !== "image") warnings.push("invalid-target-node-kind");
  if (!prompt) warnings.push("missing-prompt");
  if (!model) warnings.push("missing-model");
  if (!isSupportedQuality(input.imageParams.quality)) warnings.push("unsupported-quality");
  if (!isSupportedResolution(input.imageParams.resolution)) warnings.push("unsupported-resolution");
  if (requestedCount !== Number.parseInt(input.imageParams.multiplier || "1x", 10)) warnings.push("normalized-request-count");
  if (referenceImageSources.some((source) => !source.hasSourceImageUrl)) warnings.push("missing-reference-image-url");

  const command: GenerateImageCanvasCommand = {
    type: "generate-image",
    commandId: `generate-image-command-${input.targetNode.id}-${input.generatedAt}`,
    canvasId: input.activeCanvasId,
    targetNodeId: input.targetNode.id,
    targetNodeKind: input.targetNode.data.kind === "image" ? "image" : "other",
    prompt: {
      present: prompt.length > 0,
      length: prompt.length,
      finalPromptSectionCount: Math.max(0, Math.round(input.contextDiagnostics.finalPromptSectionCount)),
    },
    references: {
      directReferenceCount: Math.max(0, Math.round(input.contextDiagnostics.directReferenceCount)),
      referencedTextPromptCount: Math.max(0, Math.round(input.contextDiagnostics.referencedTextPromptCount)),
      referencedImageCount: Math.max(0, Math.round(input.contextDiagnostics.referencedImageCount)),
      inputArtifactCount: input.inputArtifactIds.length,
      imageSources: referenceImageSources,
      resolvedFromOptionsNodes: input.referencesResolvedFromOptionsNodes ?? "unknown",
    },
    generation: {
      model,
      ratio: getImageGenerationRatio(input.imageParams),
      quality: input.imageParams.quality,
      resolution: input.imageParams.resolution,
      multiplier: input.imageParams.multiplier,
      count: requestedCount,
      mode: historySource === "image_to_image" ? "image-to-image" : "text-to-image",
    },
    output: {
      placement: {
        kind: "update-target-node",
      },
      cancellation: {
        canCancel: true,
      },
    },
    history: {
      runningLabel: "图片生成中",
      successLabel: requestedCount > 1 ? "生成多张图片" : "生成图片",
      mediaSource: historySource,
      modelName: model,
    },
    selection: {
      after: "select-target-node",
    },
    diagnosticMetadata: {
      dryRun: true,
      targetNodeKind: input.targetNode.data.kind === "image" ? "image" : "other",
      visualOperation: "image-generation",
    },
  };

  return {
    command,
    diagnostic: {
      valid: warnings.filter((warning) => warning !== "normalized-request-count").length === 0,
      promptPresent: command.prompt.present,
      promptLength: command.prompt.length,
      requestedCount,
      referenceImageCount: referenceImageSources.length,
      inputArtifactCount: input.inputArtifactIds.length,
      historySource,
      outputPlacementIntent: command.output.placement.kind,
      warnings,
      referenceImageUrlKinds: referenceImageSources.map((source) => source.sourceImageUrlKind),
      referenceImageUrlLengths: referenceImageSources.map((source) => source.sourceImageUrlLength),
    },
  };
}
