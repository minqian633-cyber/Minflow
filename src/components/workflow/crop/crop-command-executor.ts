import type { CanvasSnapshot } from "../canvas-history";
import type { CropImageCanvasCommand } from "../canvas-command-types";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import {
  createWorkflowAssetObjectUrl,
  storeWorkflowImageBlob,
  type StoredWorkflowAsset,
  type WorkflowAssetDimensions,
  type WorkflowAssetSource,
} from "../workflow-storage";
import { canUseDesktopAssetStorage, storeDesktopAssetMedia } from "../desktop-asset-storage";
import { executeCropCommandDryRun, type CropCommandPlannedSideEffects } from "./crop-command-replay";
import { exportImageCropToBlob } from "./crop-export";
import { planCropExportStorageDryRun, type CropExportStorageDryRunResult } from "./crop-export-storage-contract";
import { planCropHandoffDryRun, type CropHandoffDryRunResult } from "./crop-handoff-contract";
import { buildImageCropOperation, type ImageCropOperationResult } from "./crop-operation";
import { resolveCropSourceImageDryRun, type CropSourceImageResolverDryRunResult } from "./crop-source-image-resolver";
import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "./crop-geometry";

export type CropSourceResolverAdapter = {
  kind: "source-resolver";
  canResolveExecutionSource: boolean;
};

export type CropExportAdapter = {
  kind: "crop-export";
  canExportCrop: boolean;
  exportCrop?: typeof exportImageCropToBlob;
};

export type CropStorageAdapter = {
  kind: "crop-storage";
  canStoreGeneratedImage: boolean;
  storeGeneratedImage?: (
    imageData: Blob,
    fileName: string,
    dimensions?: WorkflowAssetDimensions,
    source?: WorkflowAssetSource
  ) => Promise<StoredWorkflowAsset>;
};

export type CropRuntimeDisplayAdapter = {
  kind: "runtime-display";
  canCreateRuntimeDisplayUrl: boolean;
  canTrackRuntimeDisplayUrl: boolean;
  createRuntimeDisplayUrl?: typeof createWorkflowAssetObjectUrl;
  trackRuntimeDisplayUrl?: (url: string) => string;
};

export type CropOperationBuilderAdapter = {
  kind: "operation-builder";
  canBuildOperation: boolean;
  buildOperation?: typeof buildImageCropOperation;
  createImageNode: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
  addCropEdge: (cropEdge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForCropEdge: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
  createSnapshot: Parameters<typeof buildImageCropOperation>[0]["createSnapshot"];
};

export type CropExecutorClockAdapter = {
  kind: "clock";
  canProvideTimestamp: boolean;
};

export type CropExecutorIdAdapter = {
  kind: "id";
  canProvideRunId: boolean;
};

export type CropExecutorNameAdapter = {
  kind: "name";
  canProvideImageName: boolean;
};

export type CropExecutorPositionAdapter = {
  kind: "position";
  canProvideResultNodePosition: boolean;
};

export type CropCommandExecutorAdapters = {
  sourceResolver?: CropSourceResolverAdapter;
  exportAdapter?: CropExportAdapter;
  storageAdapter?: CropStorageAdapter;
  runtimeDisplayAdapter?: CropRuntimeDisplayAdapter;
  operationBuilderAdapter?: CropOperationBuilderAdapter;
  clockAdapter?: CropExecutorClockAdapter;
  idAdapter?: CropExecutorIdAdapter;
  nameAdapter?: CropExecutorNameAdapter;
  positionAdapter?: CropExecutorPositionAdapter;
};

export type CropCommandExecutorInput = {
  command: CropImageCanvasCommand | null | undefined;
  beforeSnapshot?: CanvasSnapshot | null;
  resolverResult?: CropSourceImageResolverDryRunResult | null;
  exportStorageResult?: CropExportStorageDryRunResult | null;
  handoffResult?: CropHandoffDryRunResult | null;
  adapters?: CropCommandExecutorAdapters;
  executionMode: "dry_run" | "pilot";
};

export type CropExecutorAdapterDiagnostic = {
  hasSourceResolverAdapter: boolean;
  hasExportAdapter: boolean;
  hasStorageAdapter: boolean;
  hasRuntimeDisplayAdapter: boolean;
  hasOperationBuilderAdapter: boolean;
  hasClockAdapter: boolean;
  hasIdAdapter: boolean;
  hasNameAdapter: boolean;
  hasPositionAdapter: boolean;
  allAdaptersAvailable: boolean;
  warnings: string[];
};

export type CropCommandExecutorPlannedOperation = {
  wouldResolveSource: boolean;
  wouldExportCrop: boolean;
  wouldStoreGeneratedImage: boolean;
  wouldPrepareRuntimeDisplay: boolean;
  wouldBuildOperation: boolean;
  wouldReturnOperationForCallerCommit: boolean;
  wouldRequireCallerCanvasCommit: boolean;
  wouldRequireCallerMediaHistoryWrite: boolean;
  wouldRequireCallerNotice: boolean;
  wouldRequireCallerOverlayCompletion: boolean;
};

export type CropCommandExecutorDiagnostic = {
  commandId: string;
  commandType: CropImageCanvasCommand["type"] | "unknown";
  sourceNodeId: string;
  executionMode: CropCommandExecutorInput["executionMode"];
  beforeSnapshotProvided: boolean;
  replayValid: boolean;
  resolverValid: boolean;
  exportStorageContractValid: boolean;
  handoffContractValid: boolean;
  outputWidth: number;
  outputHeight: number;
  adapters: CropExecutorAdapterDiagnostic;
  warnings: string[];
};

export type CropCommandExecutorResult = {
  ok: boolean;
  plannedOperation: CropCommandExecutorPlannedOperation;
  diagnostic: CropCommandExecutorDiagnostic;
  warnings: string[];
  failureReason?: string;
  plannedSideEffects: CropCommandPlannedSideEffects;
};

export type CropCommandExecutionInput = {
  activeCanvasId: string;
  beforeSnapshot: CanvasSnapshot;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  sourceImageUrl: string;
  safeSourceImageUrl: string | undefined;
  sourceFrameSize: CropSize;
  sourceNaturalSize: CropSize;
  cropFrameRect: CropRect;
  cropPixelRect: CropPixelRect;
  aspectRatioPreset: CropAspectPreset;
  imageName: string;
  generatedAt: number;
  runId: string;
  startedAt: string;
  prompt: string;
  aspectRatio: string;
  displaySize: CropSize;
  resultNodePosition: { x: number; y: number };
  adapters: {
    exportAdapter?: CropExportAdapter;
    storageAdapter?: CropStorageAdapter;
    runtimeDisplayAdapter?: CropRuntimeDisplayAdapter;
    operationBuilderAdapter: CropOperationBuilderAdapter;
  };
};

export type CropCommandExecutionDiagnostic = {
  runId: string;
  sourceNodeId: string;
  outputWidth: number;
  outputHeight: number;
  hasOperation: boolean;
  hasResultNode: boolean;
  hasCropEdge: boolean;
};

export type CropCommandExecutionResult = {
  operation: ImageCropOperationResult;
  diagnostic: CropCommandExecutionDiagnostic;
};

type CropStoredImageResult = {
  assetId: string;
  displayUrl: string;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
  storage: "asset-media" | "indexeddb";
};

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

function createAdapterDiagnostic(adapters: CropCommandExecutorAdapters | null | undefined): CropExecutorAdapterDiagnostic {
  const warnings: string[] = [];
  const hasSourceResolverAdapter = Boolean(adapters?.sourceResolver?.canResolveExecutionSource);
  const hasExportAdapter = Boolean(adapters?.exportAdapter?.canExportCrop);
  const hasStorageAdapter = Boolean(adapters?.storageAdapter?.canStoreGeneratedImage);
  const hasRuntimeDisplayAdapter = Boolean(
    adapters?.runtimeDisplayAdapter?.canCreateRuntimeDisplayUrl &&
      adapters.runtimeDisplayAdapter.canTrackRuntimeDisplayUrl
  );
  const hasOperationBuilderAdapter = Boolean(adapters?.operationBuilderAdapter?.canBuildOperation);
  const hasClockAdapter = Boolean(adapters?.clockAdapter?.canProvideTimestamp);
  const hasIdAdapter = Boolean(adapters?.idAdapter?.canProvideRunId);
  const hasNameAdapter = Boolean(adapters?.nameAdapter?.canProvideImageName);
  const hasPositionAdapter = Boolean(adapters?.positionAdapter?.canProvideResultNodePosition);

  if (!hasSourceResolverAdapter) warnings.push("missing-source-resolver-adapter");
  if (!hasExportAdapter) warnings.push("missing-export-adapter");
  if (!hasStorageAdapter) warnings.push("missing-storage-adapter");
  if (!hasRuntimeDisplayAdapter) warnings.push("missing-runtime-display-adapter");
  if (!hasOperationBuilderAdapter) warnings.push("missing-operation-builder-adapter");
  if (!hasClockAdapter) warnings.push("missing-clock-adapter");
  if (!hasIdAdapter) warnings.push("missing-id-adapter");
  if (!hasNameAdapter) warnings.push("missing-name-adapter");
  if (!hasPositionAdapter) warnings.push("missing-position-adapter");

  return {
    hasSourceResolverAdapter,
    hasExportAdapter,
    hasStorageAdapter,
    hasRuntimeDisplayAdapter,
    hasOperationBuilderAdapter,
    hasClockAdapter,
    hasIdAdapter,
    hasNameAdapter,
    hasPositionAdapter,
    allAdaptersAvailable: warnings.length === 0,
    warnings,
  };
}

function createPlannedOperation(
  plannedSideEffects: CropCommandPlannedSideEffects,
  adapterDiagnostic: CropExecutorAdapterDiagnostic
): CropCommandExecutorPlannedOperation {
  const canUseAdapters = adapterDiagnostic.allAdaptersAvailable;
  return {
    wouldResolveSource: canUseAdapters && plannedSideEffects.wouldResolveSourceImage,
    wouldExportCrop: canUseAdapters && plannedSideEffects.wouldExportCrop,
    wouldStoreGeneratedImage: canUseAdapters && plannedSideEffects.wouldStoreAsset,
    wouldPrepareRuntimeDisplay: canUseAdapters && plannedSideEffects.wouldStoreAsset,
    wouldBuildOperation: canUseAdapters && plannedSideEffects.wouldBuildOperation,
    wouldReturnOperationForCallerCommit: canUseAdapters && plannedSideEffects.wouldBuildOperation,
    wouldRequireCallerCanvasCommit: plannedSideEffects.wouldApplyCanvasStateChange,
    wouldRequireCallerMediaHistoryWrite: plannedSideEffects.wouldWriteMediaHistory,
    wouldRequireCallerNotice: plannedSideEffects.wouldBuildOperation,
    wouldRequireCallerOverlayCompletion: plannedSideEffects.wouldBuildOperation,
  };
}

function createInvalidResult(
  input: CropCommandExecutorInput,
  warnings: string[],
  adapterDiagnostic: CropExecutorAdapterDiagnostic
): CropCommandExecutorResult {
  const plannedSideEffects = createEmptyPlannedSideEffects();
  return {
    ok: false,
    plannedOperation: createPlannedOperation(plannedSideEffects, adapterDiagnostic),
    diagnostic: {
      commandId: "",
      commandType: "unknown",
      sourceNodeId: "",
      executionMode: input.executionMode,
      beforeSnapshotProvided: Boolean(input.beforeSnapshot),
      replayValid: false,
      resolverValid: false,
      exportStorageContractValid: false,
      handoffContractValid: false,
      outputWidth: 0,
      outputHeight: 0,
      adapters: adapterDiagnostic,
      warnings,
    },
    warnings,
    failureReason: warnings[0],
    plannedSideEffects,
  };
}

export function executeCropCommandPilot(input: CropCommandExecutorInput): CropCommandExecutorResult {
  const adapterDiagnostic = createAdapterDiagnostic(input.adapters);
  if (!input.command) return createInvalidResult(input, ["missing-command", ...adapterDiagnostic.warnings], adapterDiagnostic);

  const warnings: string[] = [];
  const replayResult = executeCropCommandDryRun(input.command);
  const resolverResult = input.resolverResult ?? resolveCropSourceImageDryRun(input.command);
  const exportStorageResult = input.exportStorageResult ?? planCropExportStorageDryRun(input.command, resolverResult);
  const handoffResult = input.handoffResult ?? planCropHandoffDryRun(input.command, resolverResult, exportStorageResult);

  if (input.executionMode !== "dry_run" && input.executionMode !== "pilot") warnings.push("unsupported-execution-mode");
  if (!input.beforeSnapshot) warnings.push("missing-before-snapshot");
  if (!replayResult.valid) warnings.push("crop-command-replay-invalid");
  if (!resolverResult.valid) warnings.push("source-resolver-contract-invalid");
  if (!exportStorageResult.valid) warnings.push("export-storage-contract-invalid");
  if (!handoffResult.valid) warnings.push("handoff-contract-invalid");
  warnings.push(...adapterDiagnostic.warnings);

  const plannedOperation = createPlannedOperation(replayResult.plannedSideEffects, adapterDiagnostic);
  const diagnostic: CropCommandExecutorDiagnostic = {
    commandId: input.command.commandId,
    commandType: input.command.type === "crop-image" ? input.command.type : "unknown",
    sourceNodeId: input.command.sourceNodeId,
    executionMode: input.executionMode,
    beforeSnapshotProvided: Boolean(input.beforeSnapshot),
    replayValid: replayResult.valid,
    resolverValid: resolverResult.valid,
    exportStorageContractValid: exportStorageResult.valid,
    handoffContractValid: handoffResult.valid,
    outputWidth: exportStorageResult.diagnostic.outputWidth,
    outputHeight: exportStorageResult.diagnostic.outputHeight,
    adapters: adapterDiagnostic,
    warnings,
  };

  return {
    ok: warnings.length === 0,
    plannedOperation,
    diagnostic,
    warnings,
    failureReason: warnings[0],
    plannedSideEffects: replayResult.plannedSideEffects,
  };
}

export const executeCropCommandDryRunIntegration = executeCropCommandPilot;

function normalizeCropMimeType(blob: Blob) {
  return blob.type || "image/png";
}

async function storeCropImageResult(input: {
  blob: Blob;
  fileName: string;
  dimensions: WorkflowAssetDimensions;
  sourceNodeId: string;
  generatedAt: number;
  storeGeneratedImage: CropStorageAdapter["storeGeneratedImage"];
  createRuntimeDisplayUrl: typeof createWorkflowAssetObjectUrl;
  trackRuntimeDisplayUrl?: (url: string) => string;
}): Promise<CropStoredImageResult> {
  if (canUseDesktopAssetStorage()) {
    try {
      const mimeType = normalizeCropMimeType(input.blob);
      const storedMedia = await storeDesktopAssetMedia(
        input.blob.type ? input.blob : input.blob.slice(0, input.blob.size, mimeType),
        input.fileName,
        mimeType,
        { trackObjectUrl: input.trackRuntimeDisplayUrl, preferBlobUrl: true }
      );

      return {
        assetId: `artifact-${input.sourceNodeId}-crop-${input.generatedAt}`,
        displayUrl: storedMedia.imageUrl,
        mediaRef: storedMedia.mediaRef,
        thumbnailUrl: storedMedia.thumbnailUrl,
        thumbnailRef: storedMedia.mediaRef,
        previewUrl: storedMedia.previewUrl,
        previewRef: storedMedia.mediaRef,
        mimeType: storedMedia.mimeType,
        sizeBytes: storedMedia.sizeBytes,
        storage: "asset-media",
      };
    } catch {
      // Fall through to the existing IndexedDB path so local crop still succeeds.
    }
  }

  const storeGeneratedImage = input.storeGeneratedImage ?? storeWorkflowImageBlob;
  const cropAsset = await storeGeneratedImage(input.blob, input.fileName, input.dimensions, "generated");
  const runtimeDisplayUrl = input.createRuntimeDisplayUrl(cropAsset);
  const displayUrl = input.trackRuntimeDisplayUrl ? input.trackRuntimeDisplayUrl(runtimeDisplayUrl) : runtimeDisplayUrl;

  return {
    assetId: cropAsset.id,
    displayUrl,
    mimeType: cropAsset.mimeType,
    sizeBytes: cropAsset.blob.size,
    storage: "indexeddb",
  };
}

export async function executeCropCommand(input: CropCommandExecutionInput): Promise<CropCommandExecutionResult> {
  const exportCrop = input.adapters.exportAdapter?.exportCrop ?? exportImageCropToBlob;
  const createRuntimeDisplayUrl = input.adapters.runtimeDisplayAdapter?.createRuntimeDisplayUrl ?? createWorkflowAssetObjectUrl;
  const trackRuntimeDisplayUrl = input.adapters.runtimeDisplayAdapter?.trackRuntimeDisplayUrl;
  const buildOperation = input.adapters.operationBuilderAdapter?.buildOperation ?? buildImageCropOperation;

  const cropBlob = await exportCrop({
    imageUrl: input.sourceImageUrl,
    cropPixelRect: input.cropPixelRect,
    outputMimeType: "image/png",
  });
  const storedCrop = await storeCropImageResult({
    blob: cropBlob,
    fileName: input.imageName,
    dimensions: { width: input.cropPixelRect.width, height: input.cropPixelRect.height },
    sourceNodeId: input.sourceNode.id,
    generatedAt: input.generatedAt,
    storeGeneratedImage: input.adapters.storageAdapter?.storeGeneratedImage,
    createRuntimeDisplayUrl,
    trackRuntimeDisplayUrl,
  });
  const completedAt = new Date().toISOString();
  const operation = buildOperation({
    activeCanvasId: input.activeCanvasId,
    beforeSnapshot: input.beforeSnapshot,
    sourceNode: input.sourceNode,
    sourceImageParams: input.sourceImageParams,
    safeSourceImageUrl: input.safeSourceImageUrl,
    sourceFrameSize: input.sourceFrameSize,
    sourceNaturalSize: input.sourceNaturalSize,
    cropFrameRect: input.cropFrameRect,
    cropPixelRect: input.cropPixelRect,
    aspectRatioPreset: input.aspectRatioPreset,
    cropAssetId: storedCrop.assetId,
    displayUrl: storedCrop.displayUrl,
    mediaRef: storedCrop.mediaRef,
    thumbnailUrl: storedCrop.thumbnailUrl,
    thumbnailRef: storedCrop.thumbnailRef,
    previewUrl: storedCrop.previewUrl,
    previewRef: storedCrop.previewRef,
    mimeType: storedCrop.mimeType,
    sizeBytes: storedCrop.sizeBytes,
    storage: storedCrop.storage,
    imageName: input.imageName,
    generatedAt: input.generatedAt,
    runId: input.runId,
    startedAt: input.startedAt,
    completedAt,
    prompt: input.prompt,
    aspectRatio: input.aspectRatio,
    displaySize: input.displaySize,
    resultNodePosition: input.resultNodePosition,
    visualOperation: "crop",
    createImageNode: input.adapters.operationBuilderAdapter.createImageNode,
    addCropEdge: input.adapters.operationBuilderAdapter.addCropEdge,
    ensureReferenceForCropEdge: input.adapters.operationBuilderAdapter.ensureReferenceForCropEdge,
    createSnapshot: input.adapters.operationBuilderAdapter.createSnapshot,
  });

  return {
    operation,
    diagnostic: {
      runId: input.runId,
      sourceNodeId: input.sourceNode.id,
      outputWidth: input.cropPixelRect.width,
      outputHeight: input.cropPixelRect.height,
      hasOperation: true,
      hasResultNode: Boolean(operation.cropNodeId),
      hasCropEdge: Boolean(operation.edge),
    },
  };
}
