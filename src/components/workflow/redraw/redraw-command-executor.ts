import type { CanvasCommandDiagnosticUrlKind, RedrawImageCanvasCommand } from "../canvas-command-types";
import type { RedrawProcessMode } from "./redraw-operation";

type RedrawCommandMaskSummary = {
  width: number;
  height: number;
  sourceSizeMatch: boolean | "unknown";
};

export type RedrawModelImageAdapter = {
  kind: "model-image";
  canResolveModelImage: boolean;
  canResolvePixelLockSource: boolean;
};

export type RedrawApiAdapter = {
  kind: "redraw-api";
  canRequestRedraw: boolean;
};

export type RedrawResultAssetAdapter = {
  kind: "result-asset";
  canPrepareRemoteResultAsset: boolean;
};

export type RedrawRunningOperationBuilderAdapter = {
  kind: "running-operation-builder";
  canBuildRunningOperation: boolean;
};

export type RedrawSuccessOperationBuilderAdapter = {
  kind: "success-operation-builder";
  canBuildSuccessOperation: boolean;
};

export type RedrawFailurePatchBuilderAdapter = {
  kind: "failure-patch-builder";
  canBuildFailurePatch: boolean;
};

export type RedrawExecutorClockAdapter = {
  kind: "clock";
  canProvideTimestamp: boolean;
};

export type RedrawExecutorIdAdapter = {
  kind: "id";
  canProvideRunId: boolean;
};

export type RedrawExecutorPositionAdapter = {
  kind: "position";
  canProvideResultNodePosition: boolean;
};

export type RedrawCommandExecutorAdapters = {
  modelImageAdapter?: RedrawModelImageAdapter;
  apiAdapter?: RedrawApiAdapter;
  resultAssetAdapter?: RedrawResultAssetAdapter;
  runningOperationBuilderAdapter?: RedrawRunningOperationBuilderAdapter;
  successOperationBuilderAdapter?: RedrawSuccessOperationBuilderAdapter;
  failurePatchBuilderAdapter?: RedrawFailurePatchBuilderAdapter;
  clockAdapter?: RedrawExecutorClockAdapter;
  idAdapter?: RedrawExecutorIdAdapter;
  positionAdapter?: RedrawExecutorPositionAdapter;
};

export type RedrawCommandExecutorInput = {
  command: RedrawImageCanvasCommand | null | undefined;
  adapters?: RedrawCommandExecutorAdapters;
  executionMode: "dry_run" | "pilot";
};

export type RedrawExecutorAdapterDiagnostic = {
  hasModelImageAdapter: boolean;
  hasPixelLockSourceAdapter: boolean;
  hasApiAdapter: boolean;
  hasResultAssetAdapter: boolean;
  hasRunningOperationBuilderAdapter: boolean;
  hasSuccessOperationBuilderAdapter: boolean;
  hasFailurePatchBuilderAdapter: boolean;
  hasClockAdapter: boolean;
  hasIdAdapter: boolean;
  hasPositionAdapter: boolean;
  allAdaptersAvailable: boolean;
  warnings: string[];
};

export type RedrawCommandPlannedSideEffects = {
  wouldResolveSourceImage: boolean;
  wouldBuildRunningOperation: boolean;
  wouldPatchCanvasRunningState: boolean;
  wouldWriteRunningHistory: boolean;
  wouldResolveModelImage: boolean;
  wouldResolvePixelLockSource: boolean;
  wouldRequestRedraw: boolean;
  wouldPrepareResultAssets: boolean;
  wouldBuildSuccessOperation: boolean;
  wouldApplyCanvasStateChange: boolean;
  wouldWriteSuccessHistory: boolean;
  wouldBuildFailurePatch: boolean;
  wouldRestoreOverlayOnFailure: boolean;
};

export type RedrawCommandExecutorPlannedOperation = {
  wouldBuildRunningOperation: boolean;
  wouldReturnRunningOperationForCallerPatch: boolean;
  wouldRequestRedraw: boolean;
  wouldPrepareResultAssets: boolean;
  wouldBuildSuccessOperation: boolean;
  wouldReturnSuccessOperationForCallerCommit: boolean;
  wouldBuildFailurePatch: boolean;
  wouldRequireCallerRunningCanvasPatch: boolean;
  wouldRequireCallerRunningHistoryWrite: boolean;
  wouldRequireCallerSuccessCanvasCommit: boolean;
  wouldRequireCallerSuccessHistoryWrite: boolean;
  wouldRequireCallerNotice: boolean;
  wouldRequireCallerOverlayCompletion: boolean;
};

export type RedrawCommandExecutorDiagnostic = {
  commandId: string;
  commandType: RedrawImageCanvasCommand["type"] | "unknown";
  sourceNodeId: string;
  executionMode: RedrawCommandExecutorInput["executionMode"];
  commandValid: boolean;
  hasSourceImageUrl: boolean;
  sourceImageUrlKind: CanvasCommandDiagnosticUrlKind;
  sourceImageUrlLength: number;
  mask: RedrawCommandMaskSummary;
  processMode: RedrawProcessMode | "unknown";
  lockUnmaskedPixels: boolean;
  requestedCount: number;
  outputPlacementIntent: RedrawImageCanvasCommand["output"]["placement"]["kind"] | "unknown";
  runningResultNode: boolean;
  successHistoryLabel: RedrawImageCanvasCommand["history"]["successLabel"] | "unknown";
  selectionIntent: RedrawImageCanvasCommand["selection"]["after"] | "unknown";
  adapters: RedrawExecutorAdapterDiagnostic;
  warnings: string[];
};

export type RedrawCommandExecutorResult = {
  ok: boolean;
  plannedOperation: RedrawCommandExecutorPlannedOperation;
  diagnostic: RedrawCommandExecutorDiagnostic;
  warnings: string[];
  failureReason?: string;
  plannedSideEffects: RedrawCommandPlannedSideEffects;
};

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function createMaskSummary(mask: RedrawImageCanvasCommand["mask"] | null | undefined): RedrawCommandMaskSummary {
  return {
    width: toFiniteNumber(mask?.width),
    height: toFiniteNumber(mask?.height),
    sourceSizeMatch: mask?.sourceSizeMatch ?? "unknown",
  };
}

function hasPositiveMask(mask: RedrawCommandMaskSummary): boolean {
  return mask.width > 0 && mask.height > 0;
}

function isSupportedProcessMode(processMode: unknown): processMode is RedrawProcessMode {
  return processMode === "auto" || processMode === "manual";
}

function isSupportedQuality(quality: unknown): boolean {
  return quality === "low" || quality === "medium" || quality === "high";
}

function isSupportedResolution(resolution: unknown): boolean {
  return resolution === "1k" || resolution === "2k" || resolution === "4k";
}

function createEmptyPlannedSideEffects(): RedrawCommandPlannedSideEffects {
  return {
    wouldResolveSourceImage: false,
    wouldBuildRunningOperation: false,
    wouldPatchCanvasRunningState: false,
    wouldWriteRunningHistory: false,
    wouldResolveModelImage: false,
    wouldResolvePixelLockSource: false,
    wouldRequestRedraw: false,
    wouldPrepareResultAssets: false,
    wouldBuildSuccessOperation: false,
    wouldApplyCanvasStateChange: false,
    wouldWriteSuccessHistory: false,
    wouldBuildFailurePatch: false,
    wouldRestoreOverlayOnFailure: false,
  };
}

function createAdapterDiagnostic(
  adapters: RedrawCommandExecutorAdapters | null | undefined
): RedrawExecutorAdapterDiagnostic {
  const warnings: string[] = [];
  const hasModelImageAdapter = Boolean(adapters?.modelImageAdapter?.canResolveModelImage);
  const hasPixelLockSourceAdapter = Boolean(adapters?.modelImageAdapter?.canResolvePixelLockSource);
  const hasApiAdapter = Boolean(adapters?.apiAdapter?.canRequestRedraw);
  const hasResultAssetAdapter = Boolean(adapters?.resultAssetAdapter?.canPrepareRemoteResultAsset);
  const hasRunningOperationBuilderAdapter = Boolean(adapters?.runningOperationBuilderAdapter?.canBuildRunningOperation);
  const hasSuccessOperationBuilderAdapter = Boolean(adapters?.successOperationBuilderAdapter?.canBuildSuccessOperation);
  const hasFailurePatchBuilderAdapter = Boolean(adapters?.failurePatchBuilderAdapter?.canBuildFailurePatch);
  const hasClockAdapter = Boolean(adapters?.clockAdapter?.canProvideTimestamp);
  const hasIdAdapter = Boolean(adapters?.idAdapter?.canProvideRunId);
  const hasPositionAdapter = Boolean(adapters?.positionAdapter?.canProvideResultNodePosition);

  if (!hasModelImageAdapter) warnings.push("missing-model-image-adapter");
  if (!hasPixelLockSourceAdapter) warnings.push("missing-pixel-lock-source-adapter");
  if (!hasApiAdapter) warnings.push("missing-api-adapter");
  if (!hasResultAssetAdapter) warnings.push("missing-result-asset-adapter");
  if (!hasRunningOperationBuilderAdapter) warnings.push("missing-running-operation-builder-adapter");
  if (!hasSuccessOperationBuilderAdapter) warnings.push("missing-success-operation-builder-adapter");
  if (!hasFailurePatchBuilderAdapter) warnings.push("missing-failure-patch-builder-adapter");
  if (!hasClockAdapter) warnings.push("missing-clock-adapter");
  if (!hasIdAdapter) warnings.push("missing-id-adapter");
  if (!hasPositionAdapter) warnings.push("missing-position-adapter");

  return {
    hasModelImageAdapter,
    hasPixelLockSourceAdapter,
    hasApiAdapter,
    hasResultAssetAdapter,
    hasRunningOperationBuilderAdapter,
    hasSuccessOperationBuilderAdapter,
    hasFailurePatchBuilderAdapter,
    hasClockAdapter,
    hasIdAdapter,
    hasPositionAdapter,
    allAdaptersAvailable: warnings.length === 0,
    warnings,
  };
}

function createPlannedOperation(
  plannedSideEffects: RedrawCommandPlannedSideEffects,
  adapterDiagnostic: RedrawExecutorAdapterDiagnostic
): RedrawCommandExecutorPlannedOperation {
  const canUseAdapters = adapterDiagnostic.allAdaptersAvailable;
  return {
    wouldBuildRunningOperation: canUseAdapters && plannedSideEffects.wouldBuildRunningOperation,
    wouldReturnRunningOperationForCallerPatch: canUseAdapters && plannedSideEffects.wouldBuildRunningOperation,
    wouldRequestRedraw: canUseAdapters && plannedSideEffects.wouldRequestRedraw,
    wouldPrepareResultAssets: canUseAdapters && plannedSideEffects.wouldPrepareResultAssets,
    wouldBuildSuccessOperation: canUseAdapters && plannedSideEffects.wouldBuildSuccessOperation,
    wouldReturnSuccessOperationForCallerCommit: canUseAdapters && plannedSideEffects.wouldBuildSuccessOperation,
    wouldBuildFailurePatch: canUseAdapters && plannedSideEffects.wouldBuildFailurePatch,
    wouldRequireCallerRunningCanvasPatch: plannedSideEffects.wouldPatchCanvasRunningState,
    wouldRequireCallerRunningHistoryWrite: plannedSideEffects.wouldWriteRunningHistory,
    wouldRequireCallerSuccessCanvasCommit: plannedSideEffects.wouldApplyCanvasStateChange,
    wouldRequireCallerSuccessHistoryWrite: plannedSideEffects.wouldWriteSuccessHistory,
    wouldRequireCallerNotice: plannedSideEffects.wouldBuildRunningOperation || plannedSideEffects.wouldBuildSuccessOperation,
    wouldRequireCallerOverlayCompletion: plannedSideEffects.wouldBuildSuccessOperation,
  };
}

function createInvalidDiagnostic(
  input: RedrawCommandExecutorInput,
  warnings: string[],
  adapterDiagnostic: RedrawExecutorAdapterDiagnostic
): RedrawCommandExecutorDiagnostic {
  return {
    commandId: "",
    commandType: "unknown",
    sourceNodeId: "",
    executionMode: input.executionMode,
    commandValid: false,
    hasSourceImageUrl: false,
    sourceImageUrlKind: "missing",
    sourceImageUrlLength: 0,
    mask: { width: 0, height: 0, sourceSizeMatch: "unknown" },
    processMode: "unknown",
    lockUnmaskedPixels: false,
    requestedCount: 0,
    outputPlacementIntent: "unknown",
    runningResultNode: false,
    successHistoryLabel: "unknown",
    selectionIntent: "unknown",
    adapters: adapterDiagnostic,
    warnings,
  };
}

function createInvalidResult(
  input: RedrawCommandExecutorInput,
  warnings: string[],
  adapterDiagnostic: RedrawExecutorAdapterDiagnostic
): RedrawCommandExecutorResult {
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

export function executeRedrawCommandPilot(input: RedrawCommandExecutorInput): RedrawCommandExecutorResult {
  const adapterDiagnostic = createAdapterDiagnostic(input.adapters);
  if (!input.command) return createInvalidResult(input, ["missing-command", ...adapterDiagnostic.warnings], adapterDiagnostic);

  const command = input.command;
  const warnings: string[] = [];
  const commandType = command.type === "redraw-image" ? command.type : "unknown";
  const hasSourceImageUrl = Boolean(command.sourceImage?.hasSourceImageUrl);
  const sourceImageUrlKind = command.sourceImage?.sourceImageUrlKind ?? "missing";
  const sourceImageUrlLength = Math.max(0, Math.round(toFiniteNumber(command.sourceImage?.sourceImageUrlLength)));
  const sourceImageArtifactId = command.sourceImage?.sourceImageArtifactId;
  const mask = createMaskSummary(command.mask);
  const processMode = isSupportedProcessMode(command.generation?.processMode) ? command.generation.processMode : "unknown";
  const requestedCount = Math.max(0, Math.round(toFiniteNumber(command.generation?.count)));
  const outputPlacementIntent = command.output?.placement?.kind ?? "unknown";
  const successHistoryLabel = command.history?.successLabel ?? "unknown";
  const selectionIntent = command.selection?.after ?? "unknown";

  if (input.executionMode !== "dry_run" && input.executionMode !== "pilot") warnings.push("unsupported-execution-mode");
  if (commandType === "unknown") warnings.push("unsupported-command-type");
  if (!command.commandId) warnings.push("missing-command-id");
  if (!command.sourceNodeId) warnings.push("missing-source-node-id");
  if (!hasSourceImageUrl && !sourceImageArtifactId) warnings.push("missing-source-image-reference");
  if (!command.mask?.hasMaskPayload) warnings.push("missing-mask-payload");
  if (!hasPositiveMask(mask)) warnings.push("invalid-mask-size");
  if (mask.sourceSizeMatch === false) warnings.push("mask-size-mismatch");
  if (!command.generation?.model) warnings.push("missing-model");
  if (processMode === "unknown") warnings.push("unsupported-process-mode");
  if (processMode === "auto" && !command.generation?.lockUnmaskedPixels) warnings.push("invalid-pixel-lock-intent");
  if (!isSupportedQuality(command.generation?.quality)) warnings.push("unsupported-quality");
  if (!isSupportedResolution(command.generation?.resolution)) warnings.push("unsupported-resolution");
  if (requestedCount < 1 || requestedCount > 8) warnings.push("invalid-request-count");
  if (outputPlacementIntent !== "right-of-source") warnings.push("unsupported-output-placement");
  if (!command.output?.runningResultNode) warnings.push("missing-running-result-node-intent");
  if (
    command.history?.mediaSource !== "image_to_image" ||
    command.history?.runningLabel !== "局部重绘中" ||
    (successHistoryLabel !== "局部重绘接出图片" && successHistoryLabel !== "局部重绘接出多张图片")
  ) {
    warnings.push("invalid-history-intent");
  }
  if (selectionIntent !== "select-result-node") warnings.push("invalid-selection-intent");
  if (command.diagnosticMetadata?.visualOperation !== "redraw") warnings.push("invalid-visual-operation");
  warnings.push(...adapterDiagnostic.warnings);

  const commandWarnings = warnings.filter((warning) => !adapterDiagnostic.warnings.includes(warning));
  const commandValid = commandWarnings.length === 0;
  const wouldResolveSourceImage = hasSourceImageUrl || Boolean(sourceImageArtifactId);
  const wouldBuildRunningOperation = commandValid && wouldResolveSourceImage && hasPositiveMask(mask);
  const wouldRequestRedraw = wouldBuildRunningOperation && requestedCount >= 1 && requestedCount <= 8;
  const wouldPrepareResultAssets = wouldRequestRedraw;
  const wouldBuildSuccessOperation = wouldPrepareResultAssets;

  const plannedSideEffects: RedrawCommandPlannedSideEffects = {
    wouldResolveSourceImage,
    wouldBuildRunningOperation,
    wouldPatchCanvasRunningState: wouldBuildRunningOperation,
    wouldWriteRunningHistory: wouldBuildRunningOperation,
    wouldResolveModelImage: wouldRequestRedraw,
    wouldResolvePixelLockSource: wouldRequestRedraw && command.generation?.lockUnmaskedPixels === true,
    wouldRequestRedraw,
    wouldPrepareResultAssets,
    wouldBuildSuccessOperation,
    wouldApplyCanvasStateChange: wouldBuildSuccessOperation,
    wouldWriteSuccessHistory: wouldBuildSuccessOperation,
    wouldBuildFailurePatch: wouldBuildRunningOperation,
    wouldRestoreOverlayOnFailure: wouldBuildRunningOperation,
  };

  const diagnostic: RedrawCommandExecutorDiagnostic = {
    commandId: command.commandId,
    commandType,
    sourceNodeId: command.sourceNodeId,
    executionMode: input.executionMode,
    commandValid,
    hasSourceImageUrl,
    sourceImageUrlKind,
    sourceImageUrlLength,
    mask,
    processMode,
    lockUnmaskedPixels: command.generation?.lockUnmaskedPixels === true,
    requestedCount,
    outputPlacementIntent,
    runningResultNode: command.output?.runningResultNode === true,
    successHistoryLabel,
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

export const executeRedrawCommandDryRunIntegration = executeRedrawCommandPilot;
