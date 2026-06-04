import type { CanvasCommandDiagnosticUrlKind, OutpaintImageCanvasCommand } from "../canvas-command-types";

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
};

export type OutpaintResultAssetAdapter = {
  kind: "result-asset";
  canPrepareRemoteResultAsset: boolean;
};

export type OutpaintOperationBuilderAdapter = {
  kind: "operation-builder";
  canBuildOperation: boolean;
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
