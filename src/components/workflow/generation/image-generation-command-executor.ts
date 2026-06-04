import type { GenerateImageCanvasCommand } from "../canvas-command-types";

export type ImageGenerationModelImageAdapter = {
  kind: "model-image";
  canResolveModelImages: boolean;
};

export type ImageGenerationApiAdapter = {
  kind: "image-generation-api";
  canRequestImageGeneration: boolean;
};

export type ImageGenerationResultAssetAdapter = {
  kind: "result-asset";
  canPrepareRemoteResultAsset: boolean;
};

export type ImageGenerationSuccessPayloadBuilderAdapter = {
  kind: "success-payload-builder";
  canBuildSuccessPayload: boolean;
};

export type ImageGenerationSuccessOperationBuilderAdapter = {
  kind: "success-operation-builder";
  canBuildSuccessOperation: boolean;
};

export type ImageGenerationExecutorClockAdapter = {
  kind: "clock";
  canProvideTimestamp: boolean;
};

export type ImageGenerationExecutorIdAdapter = {
  kind: "id";
  canProvideRunId: boolean;
};

export type ImageGenerationCommandExecutorAdapters = {
  modelImageAdapter?: ImageGenerationModelImageAdapter;
  apiAdapter?: ImageGenerationApiAdapter;
  resultAssetAdapter?: ImageGenerationResultAssetAdapter;
  successPayloadBuilderAdapter?: ImageGenerationSuccessPayloadBuilderAdapter;
  successOperationBuilderAdapter?: ImageGenerationSuccessOperationBuilderAdapter;
  clockAdapter?: ImageGenerationExecutorClockAdapter;
  idAdapter?: ImageGenerationExecutorIdAdapter;
};

export type ImageGenerationCommandExecutorInput = {
  command: GenerateImageCanvasCommand | null | undefined;
  adapters?: ImageGenerationCommandExecutorAdapters;
  executionMode: "dry_run" | "pilot";
};

export type ImageGenerationExecutorAdapterDiagnostic = {
  hasModelImageAdapter: boolean;
  hasApiAdapter: boolean;
  hasResultAssetAdapter: boolean;
  hasSuccessPayloadBuilderAdapter: boolean;
  hasSuccessOperationBuilderAdapter: boolean;
  hasClockAdapter: boolean;
  hasIdAdapter: boolean;
  allAdaptersAvailable: boolean;
  warnings: string[];
};

export type ImageGenerationCommandPlannedSideEffects = {
  wouldPatchRunningState: boolean;
  wouldWriteRunningHistory: boolean;
  wouldResolveModelImages: boolean;
  wouldRequestImageGeneration: boolean;
  wouldPrepareResultAssets: boolean;
  wouldBuildSuccessPayload: boolean;
  wouldBuildSuccessOperation: boolean;
  wouldApplyCanvasStateChange: boolean;
  wouldWriteSuccessHistory: boolean;
  wouldPatchFailureState: boolean;
  wouldSupportCancellation: boolean;
};

export type ImageGenerationCommandExecutorPlannedOperation = {
  wouldResolveModelImages: boolean;
  wouldRequestImageGeneration: boolean;
  wouldPrepareResultAssets: boolean;
  wouldBuildSuccessPayload: boolean;
  wouldBuildSuccessOperation: boolean;
  wouldReturnSuccessOperationForCallerCommit: boolean;
  wouldRequireCallerRunningCanvasPatch: boolean;
  wouldRequireCallerRunningHistoryWrite: boolean;
  wouldRequireCallerSuccessCanvasCommit: boolean;
  wouldRequireCallerSuccessHistoryWrite: boolean;
  wouldRequireCallerFailurePatch: boolean;
  wouldRequireCallerNotice: boolean;
  wouldRequireCallerCancellationGuard: boolean;
};

export type ImageGenerationCommandExecutorDiagnostic = {
  commandId: string;
  commandType: GenerateImageCanvasCommand["type"] | "unknown";
  targetNodeId: string;
  targetNodeKind: GenerateImageCanvasCommand["targetNodeKind"] | "unknown";
  executionMode: ImageGenerationCommandExecutorInput["executionMode"];
  commandValid: boolean;
  promptPresent: boolean;
  promptLength: number;
  generationMode: GenerateImageCanvasCommand["generation"]["mode"] | "unknown";
  requestedCount: number;
  referencedImageCount: number;
  inputArtifactCount: number;
  outputPlacementIntent: GenerateImageCanvasCommand["output"]["placement"]["kind"] | "unknown";
  successHistoryLabel: GenerateImageCanvasCommand["history"]["successLabel"] | "unknown";
  selectionIntent: GenerateImageCanvasCommand["selection"]["after"] | "unknown";
  adapters: ImageGenerationExecutorAdapterDiagnostic;
  warnings: string[];
};

export type ImageGenerationCommandExecutorResult = {
  ok: boolean;
  plannedOperation: ImageGenerationCommandExecutorPlannedOperation;
  diagnostic: ImageGenerationCommandExecutorDiagnostic;
  warnings: string[];
  failureReason?: string;
  plannedSideEffects: ImageGenerationCommandPlannedSideEffects;
};

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function isSupportedGenerationMode(mode: unknown): mode is GenerateImageCanvasCommand["generation"]["mode"] {
  return mode === "text-to-image" || mode === "image-to-image";
}

function isSupportedQuality(quality: unknown): boolean {
  return quality === "low" || quality === "medium" || quality === "high";
}

function isSupportedResolution(resolution: unknown): boolean {
  return resolution === "1k" || resolution === "2k" || resolution === "4k";
}

function createEmptyPlannedSideEffects(): ImageGenerationCommandPlannedSideEffects {
  return {
    wouldPatchRunningState: false,
    wouldWriteRunningHistory: false,
    wouldResolveModelImages: false,
    wouldRequestImageGeneration: false,
    wouldPrepareResultAssets: false,
    wouldBuildSuccessPayload: false,
    wouldBuildSuccessOperation: false,
    wouldApplyCanvasStateChange: false,
    wouldWriteSuccessHistory: false,
    wouldPatchFailureState: false,
    wouldSupportCancellation: false,
  };
}

function createAdapterDiagnostic(
  adapters: ImageGenerationCommandExecutorAdapters | null | undefined
): ImageGenerationExecutorAdapterDiagnostic {
  const warnings: string[] = [];
  const hasModelImageAdapter = Boolean(adapters?.modelImageAdapter?.canResolveModelImages);
  const hasApiAdapter = Boolean(adapters?.apiAdapter?.canRequestImageGeneration);
  const hasResultAssetAdapter = Boolean(adapters?.resultAssetAdapter?.canPrepareRemoteResultAsset);
  const hasSuccessPayloadBuilderAdapter = Boolean(adapters?.successPayloadBuilderAdapter?.canBuildSuccessPayload);
  const hasSuccessOperationBuilderAdapter = Boolean(adapters?.successOperationBuilderAdapter?.canBuildSuccessOperation);
  const hasClockAdapter = Boolean(adapters?.clockAdapter?.canProvideTimestamp);
  const hasIdAdapter = Boolean(adapters?.idAdapter?.canProvideRunId);

  if (!hasModelImageAdapter) warnings.push("missing-model-image-adapter");
  if (!hasApiAdapter) warnings.push("missing-api-adapter");
  if (!hasResultAssetAdapter) warnings.push("missing-result-asset-adapter");
  if (!hasSuccessPayloadBuilderAdapter) warnings.push("missing-success-payload-builder-adapter");
  if (!hasSuccessOperationBuilderAdapter) warnings.push("missing-success-operation-builder-adapter");
  if (!hasClockAdapter) warnings.push("missing-clock-adapter");
  if (!hasIdAdapter) warnings.push("missing-id-adapter");

  return {
    hasModelImageAdapter,
    hasApiAdapter,
    hasResultAssetAdapter,
    hasSuccessPayloadBuilderAdapter,
    hasSuccessOperationBuilderAdapter,
    hasClockAdapter,
    hasIdAdapter,
    allAdaptersAvailable: warnings.length === 0,
    warnings,
  };
}

function createPlannedOperation(
  plannedSideEffects: ImageGenerationCommandPlannedSideEffects,
  adapterDiagnostic: ImageGenerationExecutorAdapterDiagnostic
): ImageGenerationCommandExecutorPlannedOperation {
  const canUseAdapters = adapterDiagnostic.allAdaptersAvailable;
  return {
    wouldResolveModelImages: canUseAdapters && plannedSideEffects.wouldResolveModelImages,
    wouldRequestImageGeneration: canUseAdapters && plannedSideEffects.wouldRequestImageGeneration,
    wouldPrepareResultAssets: canUseAdapters && plannedSideEffects.wouldPrepareResultAssets,
    wouldBuildSuccessPayload: canUseAdapters && plannedSideEffects.wouldBuildSuccessPayload,
    wouldBuildSuccessOperation: canUseAdapters && plannedSideEffects.wouldBuildSuccessOperation,
    wouldReturnSuccessOperationForCallerCommit: canUseAdapters && plannedSideEffects.wouldBuildSuccessOperation,
    wouldRequireCallerRunningCanvasPatch: plannedSideEffects.wouldPatchRunningState,
    wouldRequireCallerRunningHistoryWrite: plannedSideEffects.wouldWriteRunningHistory,
    wouldRequireCallerSuccessCanvasCommit: plannedSideEffects.wouldApplyCanvasStateChange,
    wouldRequireCallerSuccessHistoryWrite: plannedSideEffects.wouldWriteSuccessHistory,
    wouldRequireCallerFailurePatch: plannedSideEffects.wouldPatchFailureState,
    wouldRequireCallerNotice: plannedSideEffects.wouldPatchRunningState || plannedSideEffects.wouldBuildSuccessOperation,
    wouldRequireCallerCancellationGuard: plannedSideEffects.wouldSupportCancellation,
  };
}

function createInvalidDiagnostic(
  input: ImageGenerationCommandExecutorInput,
  warnings: string[],
  adapterDiagnostic: ImageGenerationExecutorAdapterDiagnostic
): ImageGenerationCommandExecutorDiagnostic {
  return {
    commandId: "",
    commandType: "unknown",
    targetNodeId: "",
    targetNodeKind: "unknown",
    executionMode: input.executionMode,
    commandValid: false,
    promptPresent: false,
    promptLength: 0,
    generationMode: "unknown",
    requestedCount: 0,
    referencedImageCount: 0,
    inputArtifactCount: 0,
    outputPlacementIntent: "unknown",
    successHistoryLabel: "unknown",
    selectionIntent: "unknown",
    adapters: adapterDiagnostic,
    warnings,
  };
}

function createInvalidResult(
  input: ImageGenerationCommandExecutorInput,
  warnings: string[],
  adapterDiagnostic: ImageGenerationExecutorAdapterDiagnostic
): ImageGenerationCommandExecutorResult {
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

export function executeImageGenerationCommandPilot(
  input: ImageGenerationCommandExecutorInput
): ImageGenerationCommandExecutorResult {
  const adapterDiagnostic = createAdapterDiagnostic(input.adapters);
  if (!input.command) return createInvalidResult(input, ["missing-command", ...adapterDiagnostic.warnings], adapterDiagnostic);

  const command = input.command;
  const warnings: string[] = [];
  const commandType = command.type === "generate-image" ? command.type : "unknown";
  const promptPresent = command.prompt?.present === true;
  const promptLength = Math.max(0, Math.round(toFiniteNumber(command.prompt?.length)));
  const generationMode = isSupportedGenerationMode(command.generation?.mode) ? command.generation.mode : "unknown";
  const requestedCount = Math.max(0, Math.round(toFiniteNumber(command.generation?.count)));
  const referencedImageCount = Math.max(0, Math.round(toFiniteNumber(command.references?.referencedImageCount)));
  const imageSourceCount = command.references?.imageSources?.length ?? 0;
  const inputArtifactCount = Math.max(0, Math.round(toFiniteNumber(command.references?.inputArtifactCount)));
  const outputPlacementIntent = command.output?.placement?.kind ?? "unknown";
  const successHistoryLabel = command.history?.successLabel ?? "unknown";
  const selectionIntent = command.selection?.after ?? "unknown";

  if (input.executionMode !== "dry_run" && input.executionMode !== "pilot") warnings.push("unsupported-execution-mode");
  if (commandType === "unknown") warnings.push("unsupported-command-type");
  if (!command.commandId) warnings.push("missing-command-id");
  if (!command.targetNodeId) warnings.push("missing-target-node-id");
  if (command.targetNodeKind !== "image") warnings.push("invalid-target-node-kind");
  if (!promptPresent || promptLength <= 0) warnings.push("missing-prompt");
  if (!command.generation?.model) warnings.push("missing-model");
  if (generationMode === "unknown") warnings.push("unsupported-generation-mode");
  if (generationMode === "image-to-image" && imageSourceCount <= 0) warnings.push("missing-reference-image-source");
  if (referencedImageCount !== imageSourceCount) warnings.push("reference-image-count-mismatch");
  if (!isSupportedQuality(command.generation?.quality)) warnings.push("unsupported-quality");
  if (!isSupportedResolution(command.generation?.resolution)) warnings.push("unsupported-resolution");
  if (requestedCount < 1 || requestedCount > 8) warnings.push("invalid-request-count");
  if (outputPlacementIntent !== "update-target-node") warnings.push("unsupported-output-placement");
  if (!command.output?.cancellation?.canCancel) warnings.push("missing-cancellation-intent");
  if (
    (command.history?.mediaSource !== "text_to_image" && command.history?.mediaSource !== "image_to_image") ||
    command.history?.runningLabel !== "图片生成中" ||
    (successHistoryLabel !== "生成图片" && successHistoryLabel !== "生成多张图片")
  ) {
    warnings.push("invalid-history-intent");
  }
  if (selectionIntent !== "select-target-node") warnings.push("invalid-selection-intent");
  if (command.diagnosticMetadata?.visualOperation !== "image-generation") warnings.push("invalid-visual-operation");
  warnings.push(...adapterDiagnostic.warnings);

  const commandWarnings = warnings.filter((warning) => !adapterDiagnostic.warnings.includes(warning));
  const commandValid = commandWarnings.length === 0;
  const wouldPatchRunningState = commandValid;
  const wouldResolveModelImages = commandValid && imageSourceCount > 0;
  const wouldRequestImageGeneration = commandValid;
  const wouldPrepareResultAssets = wouldRequestImageGeneration;
  const wouldBuildSuccessPayload = wouldPrepareResultAssets;
  const wouldBuildSuccessOperation = wouldBuildSuccessPayload;

  const plannedSideEffects: ImageGenerationCommandPlannedSideEffects = {
    wouldPatchRunningState,
    wouldWriteRunningHistory: wouldPatchRunningState,
    wouldResolveModelImages,
    wouldRequestImageGeneration,
    wouldPrepareResultAssets,
    wouldBuildSuccessPayload,
    wouldBuildSuccessOperation,
    wouldApplyCanvasStateChange: wouldBuildSuccessOperation,
    wouldWriteSuccessHistory: wouldBuildSuccessOperation,
    wouldPatchFailureState: wouldPatchRunningState,
    wouldSupportCancellation: command.output?.cancellation?.canCancel === true,
  };

  const diagnostic: ImageGenerationCommandExecutorDiagnostic = {
    commandId: command.commandId,
    commandType,
    targetNodeId: command.targetNodeId,
    targetNodeKind: command.targetNodeKind,
    executionMode: input.executionMode,
    commandValid,
    promptPresent,
    promptLength,
    generationMode,
    requestedCount,
    referencedImageCount,
    inputArtifactCount,
    outputPlacementIntent,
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

export const executeImageGenerationCommandDryRunIntegration = executeImageGenerationCommandPilot;
