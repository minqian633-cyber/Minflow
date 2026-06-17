import type { CanvasCommandDiagnosticUrlKind, OutpaintImageCanvasCommand } from "../canvas-command-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import {
  prepareRemoteImageResultAsset,
  type PreparedRemoteImageResultAsset,
} from "../image-result-asset";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import { buildImageOutpaintOperation, type ImageOutpaintOperationResult } from "./outpaint-operation";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "./expand-geometry";

type OutpaintCommandSizeSummary = {
  width: number;
  height: number;
};

type OutpaintCommandRectSummary = OutpaintCommandSizeSummary & {
  x: number;
  y: number;
};

type OutpaintCommandMarginsSummary = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type OutpaintApiAdapter = {
  kind: "outpaint-api";
  canRequestOutpaint: boolean;
  requestOutpaint?: (request: OutpaintApiRequestBody) => Promise<OutpaintResponsePayload>;
};

export type OutpaintResultAssetAdapter = {
  kind: "result-asset";
  canPrepareRemoteResultAsset: boolean;
  prepareRemoteResultAsset?: typeof prepareRemoteImageResultAsset;
  readImageDimensions?: (imageUrl: string) => Promise<{ width?: number; height?: number }>;
  trackAssetObjectUrl?: (url: string) => string;
};

export type OutpaintOperationBuilderAdapter = {
  kind: "operation-builder";
  canBuildOperation: boolean;
  buildOperation?: typeof buildImageOutpaintOperation;
  createImageNode?: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
  addOutpaintEdge?: (outpaintEdge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForOutpaintEdge?: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
  createSnapshot?: (
    nodes: WorkflowCanvasNode[],
    edges: WorkflowCanvasEdge[],
    selection: CanvasSelectionSnapshot
  ) => CanvasSnapshot;
};

export type OutpaintExecutorClockAdapter = {
  kind: "clock";
  canProvideTimestamp: boolean;
};

export type OutpaintExecutorIdAdapter = {
  kind: "id";
  canProvideRunId: boolean;
};

export type OutpaintCommandExecutorAdapters = {
  apiAdapter?: OutpaintApiAdapter;
  resultAssetAdapter?: OutpaintResultAssetAdapter;
  operationBuilderAdapter?: OutpaintOperationBuilderAdapter;
  clockAdapter?: OutpaintExecutorClockAdapter;
  idAdapter?: OutpaintExecutorIdAdapter;
};

export type OutpaintCommandExecutorInput = {
  command: OutpaintImageCanvasCommand | null | undefined;
  adapters?: OutpaintCommandExecutorAdapters;
  executionMode: "dry_run" | "pilot";
};

export type OutpaintExecutorAdapterDiagnostic = {
  hasApiAdapter: boolean;
  hasResultAssetAdapter: boolean;
  hasOperationBuilderAdapter: boolean;
  hasClockAdapter: boolean;
  hasIdAdapter: boolean;
  allAdaptersAvailable: boolean;
  warnings: string[];
};

export type OutpaintCommandPlannedSideEffects = {
  wouldResolveSourceImage: boolean;
  wouldRequestOutpaint: boolean;
  wouldPrepareResultAssets: boolean;
  wouldBuildOperation: boolean;
  wouldApplyCanvasStateChange: boolean;
  wouldWriteMediaHistory: boolean;
  wouldSelectFirstResultNode: boolean;
};

export type OutpaintCommandExecutorPlannedOperation = {
  wouldRequestOutpaint: boolean;
  wouldPrepareResultAssets: boolean;
  wouldBuildOperation: boolean;
  wouldReturnOperationForCallerCommit: boolean;
  wouldRequireCallerCanvasCommit: boolean;
  wouldRequireCallerMediaHistoryWrite: boolean;
  wouldRequireCallerNotice: boolean;
  wouldRequireCallerOverlayCompletion: boolean;
};

export type OutpaintCommandExecutorDiagnostic = {
  commandId: string;
  commandType: OutpaintImageCanvasCommand["type"] | "unknown";
  sourceNodeId: string;
  executionMode: OutpaintCommandExecutorInput["executionMode"];
  commandValid: boolean;
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
  sourceFrameSize: OutpaintCommandSizeSummary;
  sourceNaturalSize: OutpaintCommandSizeSummary;
  targetFrameRect: OutpaintCommandRectSummary;
  marginsCanvas: OutpaintCommandMarginsSummary;
  requestedCount: number;
  outputPlacementIntent: OutpaintImageCanvasCommand["output"]["placement"]["kind"] | "unknown";
  historyLabel: OutpaintImageCanvasCommand["history"]["label"] | "unknown";
  selectionIntent: OutpaintImageCanvasCommand["selection"]["after"] | "unknown";
  adapters: OutpaintExecutorAdapterDiagnostic;
  warnings: string[];
};

export type OutpaintCommandExecutorResult = {
  ok: boolean;
  plannedOperation: OutpaintCommandExecutorPlannedOperation;
  diagnostic: OutpaintCommandExecutorDiagnostic;
  warnings: string[];
  failureReason?: string;
  plannedSideEffects: OutpaintCommandPlannedSideEffects;
};

export type OutpaintGeneratedImageResponse = {
  imageUrl?: unknown;
  width?: unknown;
  height?: unknown;
  sourceRectInOutput?: unknown;
  metadata?: unknown;
};

export type OutpaintResponsePayload = {
  ok?: unknown;
  dryRun?: unknown;
  images?: OutpaintGeneratedImageResponse[];
  metadata?: unknown;
  error?: unknown;
};

export type OutpaintApiRequestBody = {
  sourceNodeId: string;
  sourceImageUrl: string;
  sourceNaturalWidth: number;
  sourceNaturalHeight: number;
  sourceCanvasRect: ExpandRect;
  targetCanvasRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  aspectRatioPreset: ExpandAspectPreset;
  prompt: string;
  model: string;
  resolution: WorkflowImageParams["resolution"];
  count: number;
  dryRun: false;
};

type NormalizedOutpaintGeneratedImage = {
  imageUrl: string;
  width?: number;
  height?: number;
  sourceRectInOutput?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};

export type OutpaintCommandExecutionInput = {
  activeCanvasId: string;
  beforeSnapshot: CanvasSnapshot;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  sourceImageUrl: string;
  safeSourceImageUrl: string | undefined;
  sourceFrameSize: ExpandSize;
  sourceNaturalSize: ExpandSize;
  targetFrameRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  aspectRatioPreset: ExpandAspectPreset;
  model: string;
  resolution: WorkflowImageParams["resolution"];
  count: number;
  prompt: string;
  displayPrompt: string;
  aspectRatio: string;
  runId: string;
  startedAt: string;
  resultNodeGap: number;
  adapters: {
    apiAdapter?: OutpaintApiAdapter;
    resultAssetAdapter: OutpaintResultAssetAdapter;
    operationBuilderAdapter: OutpaintOperationBuilderAdapter;
  };
};

export type OutpaintCommandExecutionDiagnostic = {
  runId: string;
  sourceNodeId: string;
  requestedCount: number;
  actualResultCount: number;
  createdNodeIds: string[];
  storageFallbackCount: number;
};

export type OutpaintCommandExecutionResult = {
  operation: ImageOutpaintOperationResult;
  diagnostic: OutpaintCommandExecutionDiagnostic;
};

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function createSizeSummary(size: { width?: number; height?: number } | null | undefined): OutpaintCommandSizeSummary {
  return {
    width: toFiniteNumber(size?.width),
    height: toFiniteNumber(size?.height),
  };
}

function createRectSummary(
  rect: { x?: number; y?: number; width?: number; height?: number } | null | undefined
): OutpaintCommandRectSummary {
  return {
    x: toFiniteNumber(rect?.x),
    y: toFiniteNumber(rect?.y),
    width: toFiniteNumber(rect?.width),
    height: toFiniteNumber(rect?.height),
  };
}

function createMarginsSummary(
  margins: { left?: number; top?: number; right?: number; bottom?: number } | null | undefined
): OutpaintCommandMarginsSummary {
  return {
    left: toFiniteNumber(margins?.left),
    top: toFiniteNumber(margins?.top),
    right: toFiniteNumber(margins?.right),
    bottom: toFiniteNumber(margins?.bottom),
  };
}

function hasPositiveSize(size: OutpaintCommandSizeSummary): boolean {
  return size.width > 0 && size.height > 0;
}

function hasPositiveRect(rect: OutpaintCommandRectSummary): boolean {
  return rect.width > 0 && rect.height > 0;
}

function hasExpandMargins(margins: OutpaintCommandMarginsSummary): boolean {
  return margins.left > 0 || margins.top > 0 || margins.right > 0 || margins.bottom > 0;
}

function targetFrameContainsSourceFrame(
  targetFrameRect: OutpaintCommandRectSummary,
  sourceFrameSize: OutpaintCommandSizeSummary
): boolean {
  return (
    targetFrameRect.x <= 0 &&
    targetFrameRect.y <= 0 &&
    targetFrameRect.x + targetFrameRect.width >= sourceFrameSize.width &&
    targetFrameRect.y + targetFrameRect.height >= sourceFrameSize.height
  );
}

function isSupportedResolution(resolution: unknown): boolean {
  return resolution === "1k" || resolution === "2k" || resolution === "4k";
}

function createEmptyPlannedSideEffects(): OutpaintCommandPlannedSideEffects {
  return {
    wouldResolveSourceImage: false,
    wouldRequestOutpaint: false,
    wouldPrepareResultAssets: false,
    wouldBuildOperation: false,
    wouldApplyCanvasStateChange: false,
    wouldWriteMediaHistory: false,
    wouldSelectFirstResultNode: false,
  };
}

function createAdapterDiagnostic(
  adapters: OutpaintCommandExecutorAdapters | null | undefined
): OutpaintExecutorAdapterDiagnostic {
  const warnings: string[] = [];
  const hasApiAdapter = Boolean(adapters?.apiAdapter?.canRequestOutpaint);
  const hasResultAssetAdapter = Boolean(adapters?.resultAssetAdapter?.canPrepareRemoteResultAsset);
  const hasOperationBuilderAdapter = Boolean(adapters?.operationBuilderAdapter?.canBuildOperation);
  const hasClockAdapter = Boolean(adapters?.clockAdapter?.canProvideTimestamp);
  const hasIdAdapter = Boolean(adapters?.idAdapter?.canProvideRunId);

  if (!hasApiAdapter) warnings.push("missing-api-adapter");
  if (!hasResultAssetAdapter) warnings.push("missing-result-asset-adapter");
  if (!hasOperationBuilderAdapter) warnings.push("missing-operation-builder-adapter");
  if (!hasClockAdapter) warnings.push("missing-clock-adapter");
  if (!hasIdAdapter) warnings.push("missing-id-adapter");

  return {
    hasApiAdapter,
    hasResultAssetAdapter,
    hasOperationBuilderAdapter,
    hasClockAdapter,
    hasIdAdapter,
    allAdaptersAvailable: warnings.length === 0,
    warnings,
  };
}

function createPlannedOperation(
  plannedSideEffects: OutpaintCommandPlannedSideEffects,
  adapterDiagnostic: OutpaintExecutorAdapterDiagnostic
): OutpaintCommandExecutorPlannedOperation {
  const canUseAdapters = adapterDiagnostic.allAdaptersAvailable;
  return {
    wouldRequestOutpaint: canUseAdapters && plannedSideEffects.wouldRequestOutpaint,
    wouldPrepareResultAssets: canUseAdapters && plannedSideEffects.wouldPrepareResultAssets,
    wouldBuildOperation: canUseAdapters && plannedSideEffects.wouldBuildOperation,
    wouldReturnOperationForCallerCommit: canUseAdapters && plannedSideEffects.wouldBuildOperation,
    wouldRequireCallerCanvasCommit: plannedSideEffects.wouldApplyCanvasStateChange,
    wouldRequireCallerMediaHistoryWrite: plannedSideEffects.wouldWriteMediaHistory,
    wouldRequireCallerNotice: plannedSideEffects.wouldBuildOperation,
    wouldRequireCallerOverlayCompletion: plannedSideEffects.wouldBuildOperation,
  };
}

function createInvalidDiagnostic(
  input: OutpaintCommandExecutorInput,
  warnings: string[],
  adapterDiagnostic: OutpaintExecutorAdapterDiagnostic
): OutpaintCommandExecutorDiagnostic {
  return {
    commandId: "",
    commandType: "unknown",
    sourceNodeId: "",
    executionMode: input.executionMode,
    commandValid: false,
    hasSourceImageUrl: false,
    sourceImageUrlKind: "missing",
    sourceImageUrlLength: 0,
    sourceFrameSize: { width: 0, height: 0 },
    sourceNaturalSize: { width: 0, height: 0 },
    targetFrameRect: { x: 0, y: 0, width: 0, height: 0 },
    marginsCanvas: { left: 0, top: 0, right: 0, bottom: 0 },
    requestedCount: 0,
    outputPlacementIntent: "unknown",
    historyLabel: "unknown",
    selectionIntent: "unknown",
    adapters: adapterDiagnostic,
    warnings,
  };
}

function createInvalidResult(
  input: OutpaintCommandExecutorInput,
  warnings: string[],
  adapterDiagnostic: OutpaintExecutorAdapterDiagnostic
): OutpaintCommandExecutorResult {
  const plannedSideEffects = createEmptyPlannedSideEffects();
  return {
    ok: false,
    plannedOperation: createPlannedOperation(plannedSideEffects, adapterDiagnostic),
    diagnostic: createInvalidDiagnostic(input, warnings, adapterDiagnostic),
    warnings,
    failureReason: warnings[0],
    plannedSideEffects,
  };
}

export function executeOutpaintCommandPilot(input: OutpaintCommandExecutorInput): OutpaintCommandExecutorResult {
  const adapterDiagnostic = createAdapterDiagnostic(input.adapters);
  if (!input.command) return createInvalidResult(input, ["missing-command", ...adapterDiagnostic.warnings], adapterDiagnostic);

  const command = input.command;
  const warnings: string[] = [];
  const commandType = command.type === "outpaint-image" ? command.type : "unknown";
  const sourceFrameSize = createSizeSummary(command.sourceFrameSize);
  const sourceNaturalSize = createSizeSummary(command.sourceNaturalSize);
  const targetFrameRect = createRectSummary(command.targetFrameRect);
  const marginsCanvas = createMarginsSummary(command.marginsCanvas);
  const hasSourceImageUrl = Boolean(command.sourceImage?.hasSourceImageUrl);
  const sourceImageUrlKind = command.sourceImage?.sourceImageUrlKind ?? "missing";
  const sourceImageUrlLength = Math.max(0, Math.round(toFiniteNumber(command.sourceImage?.sourceImageUrlLength)));
  const sourceImageArtifactId = command.sourceImage?.sourceImageArtifactId;
  const requestedCount = Math.max(0, Math.round(toFiniteNumber(command.generation?.count)));
  const outputPlacementIntent = command.output?.placement?.kind ?? "unknown";
  const historyLabel = command.history?.label ?? "unknown";
  const selectionIntent = command.selection?.after ?? "unknown";

  if (input.executionMode !== "dry_run" && input.executionMode !== "pilot") warnings.push("unsupported-execution-mode");
  if (commandType === "unknown") warnings.push("unsupported-command-type");
  if (!command.commandId) warnings.push("missing-command-id");
  if (!command.sourceNodeId) warnings.push("missing-source-node-id");
  if (!hasSourceImageUrl && !sourceImageArtifactId) warnings.push("missing-source-image-reference");
  if (!hasPositiveSize(sourceFrameSize)) warnings.push("invalid-source-frame-size");
  if (!hasPositiveSize(sourceNaturalSize)) warnings.push("invalid-source-natural-size");
  if (!hasPositiveRect(targetFrameRect)) warnings.push("invalid-target-frame-rect");
  if (hasPositiveRect(targetFrameRect) && hasPositiveSize(sourceFrameSize) && !targetFrameContainsSourceFrame(targetFrameRect, sourceFrameSize)) {
    warnings.push("target-frame-does-not-contain-source");
  }
  if (!hasExpandMargins(marginsCanvas)) warnings.push("missing-expand-margins");
  if (requestedCount < 1 || requestedCount > 4) warnings.push("invalid-request-count");
  if (!command.generation?.model) warnings.push("missing-model");
  if (!isSupportedResolution(command.generation?.resolution)) warnings.push("unsupported-resolution");
  if (outputPlacementIntent !== "target-frame") warnings.push("unsupported-output-placement");
  if (
    command.history?.mediaSource !== "image_to_image" ||
    (historyLabel !== "扩图接出图片" && historyLabel !== "扩图接出多张图片")
  ) {
    warnings.push("invalid-history-intent");
  }
  if (selectionIntent !== "select-first-result-node") warnings.push("invalid-selection-intent");
  if (command.diagnosticMetadata?.visualOperation !== "outpaint") warnings.push("invalid-visual-operation");
  warnings.push(...adapterDiagnostic.warnings);

  const commandWarnings = warnings.filter((warning) => !adapterDiagnostic.warnings.includes(warning));
  const commandValid = commandWarnings.length === 0;
  const wouldResolveSourceImage = hasSourceImageUrl || Boolean(sourceImageArtifactId);
  const wouldRequestOutpaint =
    commandValid &&
    wouldResolveSourceImage &&
    hasPositiveSize(sourceFrameSize) &&
    hasPositiveSize(sourceNaturalSize) &&
    hasPositiveRect(targetFrameRect) &&
    targetFrameContainsSourceFrame(targetFrameRect, sourceFrameSize) &&
    hasExpandMargins(marginsCanvas);
  const wouldPrepareResultAssets = wouldRequestOutpaint;
  const wouldBuildOperation = wouldPrepareResultAssets && outputPlacementIntent === "target-frame";

  const plannedSideEffects: OutpaintCommandPlannedSideEffects = {
    wouldResolveSourceImage,
    wouldRequestOutpaint,
    wouldPrepareResultAssets,
    wouldBuildOperation,
    wouldApplyCanvasStateChange: wouldBuildOperation,
    wouldWriteMediaHistory: wouldBuildOperation,
    wouldSelectFirstResultNode: selectionIntent === "select-first-result-node",
  };

  const diagnostic: OutpaintCommandExecutorDiagnostic = {
    commandId: command.commandId,
    commandType,
    sourceNodeId: command.sourceNodeId,
    executionMode: input.executionMode,
    commandValid,
    hasSourceImageUrl,
    sourceImageUrlKind,
    sourceImageUrlLength,
    sourceFrameSize,
    sourceNaturalSize,
    targetFrameRect,
    marginsCanvas,
    requestedCount,
    outputPlacementIntent,
    historyLabel,
    selectionIntent,
    adapters: adapterDiagnostic,
    warnings,
  };

  return {
    ok: warnings.length === 0,
    plannedOperation: createPlannedOperation(plannedSideEffects, adapterDiagnostic),
    diagnostic,
    warnings,
    failureReason: warnings[0],
    plannedSideEffects,
  };
}

export const executeOutpaintCommandDryRunIntegration = executeOutpaintCommandPilot;

async function requestOutpaintWithFetch(request: OutpaintApiRequestBody): Promise<OutpaintResponsePayload> {
  const response = await fetch("/api/ai/outpaint", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  const payload = (await response.json()) as OutpaintResponsePayload;
  if (!response.ok) {
    throw new Error(typeof payload.error === "string" ? payload.error : "扩图生成失败，请稍后重试。");
  }

  return payload;
}

function normalizeGeneratedImages(payload: OutpaintResponsePayload): NormalizedOutpaintGeneratedImage[] {
  return (
    payload.images?.flatMap((image) => {
      const imageUrl = typeof image.imageUrl === "string" ? image.imageUrl.trim() : "";
      if (!imageUrl) return [];

      return [
        {
          imageUrl,
          width: typeof image.width === "number" ? image.width : undefined,
          height: typeof image.height === "number" ? image.height : undefined,
          sourceRectInOutput:
            image.sourceRectInOutput && typeof image.sourceRectInOutput === "object"
              ? (image.sourceRectInOutput as Record<string, unknown>)
              : undefined,
          metadata:
            image.metadata && typeof image.metadata === "object"
              ? (image.metadata as Record<string, unknown>)
              : undefined,
        },
      ];
    }) ?? []
  );
}

function requireResultAssetAdapter(adapter: OutpaintResultAssetAdapter) {
  if (!adapter.canPrepareRemoteResultAsset) throw new Error("扩图结果资产适配器不可用。");
  if (!adapter.readImageDimensions) throw new Error("扩图结果尺寸读取适配器不可用。");
  if (!adapter.trackAssetObjectUrl) throw new Error("扩图运行时图片地址适配器不可用。");

  return {
    prepareRemoteResultAsset: adapter.prepareRemoteResultAsset ?? prepareRemoteImageResultAsset,
    readImageDimensions: adapter.readImageDimensions,
    trackAssetObjectUrl: adapter.trackAssetObjectUrl,
  };
}

function requireOperationBuilderAdapter(adapter: OutpaintOperationBuilderAdapter) {
  if (!adapter.canBuildOperation) throw new Error("扩图结果构造适配器不可用。");
  if (!adapter.createImageNode) throw new Error("扩图节点创建适配器不可用。");
  if (!adapter.addOutpaintEdge) throw new Error("扩图连线适配器不可用。");
  if (!adapter.ensureReferenceForOutpaintEdge) throw new Error("扩图引用同步适配器不可用。");
  if (!adapter.createSnapshot) throw new Error("扩图快照适配器不可用。");

  return {
    buildOperation: adapter.buildOperation ?? buildImageOutpaintOperation,
    createImageNode: adapter.createImageNode,
    addOutpaintEdge: adapter.addOutpaintEdge,
    ensureReferenceForOutpaintEdge: adapter.ensureReferenceForOutpaintEdge,
    createSnapshot: adapter.createSnapshot,
  };
}

export async function executeOutpaintCommand(
  input: OutpaintCommandExecutionInput
): Promise<OutpaintCommandExecutionResult> {
  const requestOutpaint = input.adapters.apiAdapter?.requestOutpaint ?? requestOutpaintWithFetch;
  const resultAssetAdapter = requireResultAssetAdapter(input.adapters.resultAssetAdapter);
  const operationBuilderAdapter = requireOperationBuilderAdapter(input.adapters.operationBuilderAdapter);

  const payload = await requestOutpaint({
    sourceNodeId: input.sourceNode.id,
    sourceImageUrl: input.sourceImageUrl,
    sourceNaturalWidth: Math.round(input.sourceNaturalSize.width || 0),
    sourceNaturalHeight: Math.round(input.sourceNaturalSize.height || 0),
    sourceCanvasRect: { x: 0, y: 0, width: input.sourceFrameSize.width, height: input.sourceFrameSize.height },
    targetCanvasRect: input.targetFrameRect,
    marginsCanvas: input.marginsCanvas,
    aspectRatioPreset: input.aspectRatioPreset,
    prompt: input.prompt,
    model: input.model,
    resolution: input.resolution,
    count: input.count,
    dryRun: false,
  });
  const generatedImages = normalizeGeneratedImages(payload);
  if (generatedImages.length === 0) {
    throw new Error("扩图接口没有返回可用图片。");
  }

  const generatedAt = Date.now();
  const preparedResults = await Promise.all(
    generatedImages.map(async (generatedImage, index) => {
      const imageName =
        generatedImages.length > 1 ? `outpaint-${generatedAt}-${index + 1}.png` : `outpaint-${generatedAt}.png`;
      const preparedAsset: PreparedRemoteImageResultAsset = await resultAssetAdapter.prepareRemoteResultAsset({
        imageUrl: generatedImage.imageUrl,
        imageName,
        initialDimensions: {
          width: generatedImage.width,
          height: generatedImage.height,
        },
        readImageDimensions: resultAssetAdapter.readImageDimensions,
        trackAssetObjectUrl: resultAssetAdapter.trackAssetObjectUrl,
      });

      return {
        imageUrl: generatedImage.imageUrl,
        displayUrl: preparedAsset.displayUrl,
        imageName,
        imageArtifactId: preparedAsset.assetId,
        mediaRef: preparedAsset.mediaRef,
        thumbnailUrl: preparedAsset.thumbnailUrl,
        thumbnailRef: preparedAsset.thumbnailRef,
        previewUrl: preparedAsset.previewUrl,
        previewRef: preparedAsset.previewRef,
        mimeType: preparedAsset.mimeType,
        sizeBytes: preparedAsset.sizeBytes,
        storage: preparedAsset.storage,
        width: preparedAsset.width,
        height: preparedAsset.height,
        sourceRectInOutput: generatedImage.sourceRectInOutput,
        metadata: generatedImage.metadata,
        completedAt: new Date().toISOString(),
        fallbackUsed: preparedAsset.fallbackUsed,
      };
    })
  );
  const operation = operationBuilderAdapter.buildOperation({
    activeCanvasId: input.activeCanvasId,
    beforeSnapshot: input.beforeSnapshot,
    sourceNode: input.sourceNode,
    sourceImageParams: input.sourceImageParams,
    safeSourceImageUrl: input.safeSourceImageUrl,
    sourceFrameSize: input.sourceFrameSize,
    targetFrameRect: input.targetFrameRect,
    marginsCanvas: input.marginsCanvas,
    aspectRatioPreset: input.aspectRatioPreset,
    model: input.model,
    resolution: input.resolution,
    requestedCount: input.count,
    displayPrompt: input.displayPrompt,
    aspectRatio: input.aspectRatio,
    generatedAt,
    runId: input.runId,
    startedAt: input.startedAt,
    resultNodeGap: input.resultNodeGap,
    visualOperation: "outpaint",
    results: preparedResults.map((result) => ({
      imageUrl: result.imageUrl,
      displayUrl: result.displayUrl,
      imageName: result.imageName,
      imageArtifactId: result.imageArtifactId,
      mediaRef: result.mediaRef,
      thumbnailUrl: result.thumbnailUrl,
      thumbnailRef: result.thumbnailRef,
      previewUrl: result.previewUrl,
      previewRef: result.previewRef,
      mimeType: result.mimeType,
      sizeBytes: result.sizeBytes,
      storage: result.storage,
      width: result.width,
      height: result.height,
      sourceRectInOutput: result.sourceRectInOutput,
      metadata: result.metadata,
      completedAt: result.completedAt,
    })),
    createImageNode: operationBuilderAdapter.createImageNode,
    addOutpaintEdge: operationBuilderAdapter.addOutpaintEdge,
    ensureReferenceForOutpaintEdge: operationBuilderAdapter.ensureReferenceForOutpaintEdge,
    createSnapshot: operationBuilderAdapter.createSnapshot,
  });

  return {
    operation,
    diagnostic: {
      runId: input.runId,
      sourceNodeId: input.sourceNode.id,
      requestedCount: input.count,
      actualResultCount: operation.actualResultCount,
      createdNodeIds: operation.createdNodeIds,
      storageFallbackCount: preparedResults.filter((result) => result.fallbackUsed).length,
    },
  };
}
