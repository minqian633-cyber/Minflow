import type { CanvasCommandDiagnosticUrlKind, RedrawImageCanvasCommand } from "../canvas-command-types";
import type { HistoryUpdateInput } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import {
  createHistorySuccessWriteRequest,
  type CanvasHistorySuccessWriteRequest,
} from "../canvas-history-requests";
import {
  prepareRemoteImageResultAsset,
  type PreparedRemoteImageResultAsset,
} from "../image-result-asset";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import {
  buildImageRedrawFailurePatch,
  buildImageRedrawRunningOperation,
  buildImageRedrawSuccessOperation,
  type ImageRedrawFailurePatchResult,
  type ImageRedrawRunningOperationResult,
  type ImageRedrawSuccessOperationResult,
  type RedrawHistoryItemPayload,
  type RedrawHistoryParams,
  type RedrawOperationImageInput,
  type RedrawProcessMode,
  type RedrawSuccessHistoryItemPayloadEntry,
} from "./redraw-operation";

type RedrawCommandMaskSummary = {
  width: number;
  height: number;
  sourceSizeMatch: boolean | "unknown";
};

export type RedrawModelImageAdapter = {
  kind: "model-image";
  canResolveModelImage: boolean;
  canResolvePixelLockSource: boolean;
  resolveModelImageUrl?: (url: string, options?: { preserveDimensions?: boolean }) => Promise<string>;
  resolvePixelLockSourceImageUrl?: (url: string) => Promise<string | undefined>;
};

export type RedrawApiAdapter = {
  kind: "redraw-api";
  canRequestRedraw: boolean;
  requestRedraw?: (request: RedrawApiRequestBody) => Promise<RedrawResponsePayload>;
};

export type RedrawResultAssetAdapter = {
  kind: "result-asset";
  canPrepareRemoteResultAsset: boolean;
  prepareRemoteResultAsset?: typeof prepareRemoteImageResultAsset;
  readImageDimensions?: (imageUrl: string) => Promise<{ width?: number; height?: number }>;
  trackAssetObjectUrl?: (url: string) => string;
};

export type RedrawRunningOperationBuilderAdapter = {
  kind: "running-operation-builder";
  canBuildRunningOperation: boolean;
  buildRunningOperation?: typeof buildImageRedrawRunningOperation;
  addRedrawEdge?: Parameters<typeof buildImageRedrawRunningOperation>[0]["addRedrawEdge"];
  ensureReferenceForRedrawEdge?: Parameters<typeof buildImageRedrawRunningOperation>[0]["ensureReferenceForRedrawEdge"];
  createImageNode?: Parameters<typeof buildImageRedrawRunningOperation>[0]["createImageNode"];
};

export type RedrawSuccessOperationBuilderAdapter = {
  kind: "success-operation-builder";
  canBuildSuccessOperation: boolean;
  buildSuccessOperation?: typeof buildImageRedrawSuccessOperation;
  addRedrawEdge?: (redrawEdge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForRedrawEdge?: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
  createSnapshot?: (
    nodes: WorkflowCanvasNode[],
    edges: WorkflowCanvasEdge[],
    selection: CanvasSelectionSnapshot
  ) => CanvasSnapshot;
  upsertNodeArtifact?: Parameters<typeof buildImageRedrawSuccessOperation>[0]["upsertNodeArtifact"];
  upsertNodeHistoryEntry?: Parameters<typeof buildImageRedrawSuccessOperation>[0]["upsertNodeHistoryEntry"];
  updateNodeOutputArtifacts?: Parameters<typeof buildImageRedrawSuccessOperation>[0]["updateNodeOutputArtifacts"];
};

export type RedrawFailurePatchBuilderAdapter = {
  kind: "failure-patch-builder";
  canBuildFailurePatch: boolean;
  buildFailurePatch?: typeof buildImageRedrawFailurePatch;
  upsertNodeHistoryEntry?: Parameters<typeof buildImageRedrawFailurePatch>[0]["upsertNodeHistoryEntry"];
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

export type RedrawGeneratedImageResponse = {
  url?: unknown;
  metadata?: unknown;
};

export type RedrawResponsePayload = {
  images?: RedrawGeneratedImageResponse[];
  error?: unknown;
};

export type RedrawApiRequestBody = {
  editMode: "inpaint";
  prompt: string;
  ratio: string;
  resolution: WorkflowImageParams["resolution"];
  quality: WorkflowImageParams["quality"];
  count: number;
  imageUrls: string[];
  maskDataUrl: string;
  redrawProcessMode: RedrawProcessMode;
  lockUnmaskedPixels: boolean;
  pixelLockSourceImageUrl?: string;
  model: string;
  providerId?: string;
  modelConfigId?: string;
};

export type RedrawCommandImageMultiplier = "1x" | "2x" | "4x" | "8x";

export type RedrawCommandRunOptions = {
  prompt: string;
  redrawProcessMode: RedrawProcessMode;
  lockUnmaskedPixels: boolean;
  redrawMultiplier: RedrawCommandImageMultiplier;
};

export type RedrawCommandRunOptionsInput = {
  prompt: string;
  processMode?: RedrawProcessMode;
  multiplier?: string;
  fallbackMultiplier?: string;
};

export type RedrawCommandRunOptionsDiagnostic = {
  promptPresent: boolean;
  processMode: RedrawProcessMode;
  lockUnmaskedPixels: boolean;
  redrawMultiplier: RedrawCommandImageMultiplier;
};

export type RedrawCommandRunOptionsResult = {
  runOptions: RedrawCommandRunOptions;
  diagnostic: RedrawCommandRunOptionsDiagnostic;
};

export type RedrawCommandResultNodePosition = {
  x: number;
  y: number;
};

export type RedrawCommandResultNodePositionInput = {
  sourceNode: Pick<WorkflowCanvasNode, "id" | "position">;
  sourceImageParams: Pick<WorkflowImageParams, "displayImageWidth">;
};

export type RedrawCommandResultNodePositionDiagnostic = {
  sourceNodeId: string;
  displayWidth: number;
  sourceFrameWidth: number;
  resultWidth: number;
  resultGap: number;
};

export type RedrawCommandResultNodePositionResult = {
  resultNodePosition: RedrawCommandResultNodePosition;
  diagnostic: RedrawCommandResultNodePositionDiagnostic;
};

export type RedrawCommandRequestParams = Pick<
  RedrawApiRequestBody,
  "ratio" | "resolution" | "quality" | "count" | "model" | "providerId" | "modelConfigId"
>;

export type RedrawCommandRequestParamsInput = {
  sourceImageParams: Pick<WorkflowImageParams, "aspectRatio" | "resolution" | "quality">;
  redrawMultiplier: string;
  model: string;
  providerId?: string;
  modelConfigId?: string;
};

export type RedrawCommandRequestParamsDiagnostic = {
  ratio: string;
  count: number;
  modelPresent: boolean;
  hasModelConfigId: boolean;
};

export type RedrawCommandRequestParamsResult = {
  requestParams: RedrawCommandRequestParams;
  diagnostic: RedrawCommandRequestParamsDiagnostic;
};

type NormalizedRedrawGeneratedImage = {
  url: string;
  metadata?: Record<string, unknown>;
};

export type RedrawCommandExecutionInput = {
  activeCanvasId: string;
  getCurrentSnapshot: () => CanvasSnapshot;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  sourceImageUrl: string;
  resultBaseNode: WorkflowCanvasNode;
  edge: WorkflowCanvasEdge;
  historyParams: RedrawHistoryParams;
  inputArtifactIds: string[];
  runId: string;
  historyStartedAt: string;
  prompt: string;
  redrawProcessMode: RedrawProcessMode;
  lockUnmaskedPixels: boolean;
  redrawMultiplier: string;
  maskDataUrl: string;
  ratio: string;
  quality: WorkflowImageParams["quality"];
  resolution: WorkflowImageParams["resolution"];
  count: number;
  model: string;
  providerId?: string;
  modelConfigId?: string;
  adapters: {
    modelImageAdapter: RedrawModelImageAdapter;
    apiAdapter?: RedrawApiAdapter;
    resultAssetAdapter: RedrawResultAssetAdapter;
    successOperationBuilderAdapter: RedrawSuccessOperationBuilderAdapter;
  };
};

export type RedrawCommandExecutionDiagnostic = {
  runId: string;
  sourceNodeId: string;
  resultNodeId: string;
  requestedCount: number;
  actualResultCount: number;
  storageFallbackCount: number;
};

export type RedrawCommandExecutionResult = {
  operation: ImageRedrawSuccessOperationResult;
  diagnostic: RedrawCommandExecutionDiagnostic;
};

export type RedrawCommandRunningOperationInput = Omit<
  Parameters<typeof buildImageRedrawRunningOperation>[0],
  "addRedrawEdge" | "ensureReferenceForRedrawEdge" | "createImageNode"
> & {
  adapters: {
    runningOperationBuilderAdapter: RedrawRunningOperationBuilderAdapter;
  };
};

export type RedrawCommandRunningOperationDiagnostic = {
  runId: string;
  sourceNodeId: string;
  resultNodeId: string;
  inputArtifactCount: number;
};

export type RedrawCommandRunningOperationResult = {
  operation: ImageRedrawRunningOperationResult;
  diagnostic: RedrawCommandRunningOperationDiagnostic;
};

export type RedrawCommandFailurePatchInput = Omit<
  Parameters<typeof buildImageRedrawFailurePatch>[0],
  "upsertNodeHistoryEntry"
> & {
  adapters: {
    failurePatchBuilderAdapter: RedrawFailurePatchBuilderAdapter;
  };
};

export type RedrawCommandFailurePatchDiagnostic = {
  runId: string;
  resultNodeId: string;
  inputArtifactCount: number;
};

export type RedrawCommandFailurePatchResult = {
  patch: ImageRedrawFailurePatchResult;
  diagnostic: RedrawCommandFailurePatchDiagnostic;
};

export type RedrawCommandFailureHistoryPatchInput = {
  sourceNode: WorkflowCanvasNode;
  resultNodeId: string;
  historyParams: RedrawHistoryParams;
};

export type RedrawCommandFailureHistoryPatchDiagnostic = {
  sourceNodeId: string;
  resultNodeId: string;
};

export type RedrawCommandFailureHistoryPatchResult = {
  patch: HistoryUpdateInput;
  diagnostic: RedrawCommandFailureHistoryPatchDiagnostic;
};

export type RedrawCommandSuccessHistoryWriteRequestsInput = {
  historyItemPayloads: RedrawSuccessHistoryItemPayloadEntry[];
  primaryHistoryId: string | null;
};

export type RedrawCommandSuccessHistoryWriteRequestsDiagnostic = {
  requestCount: number;
  updateCount: number;
  createCount: number;
  hasPrimaryHistoryId: boolean;
};

export type RedrawCommandSuccessHistoryWriteRequestsResult = {
  requests: CanvasHistorySuccessWriteRequest<RedrawHistoryItemPayload>[];
  diagnostic: RedrawCommandSuccessHistoryWriteRequestsDiagnostic;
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

function getRedrawCommandRatioForRequest(sourceImageParams: Pick<WorkflowImageParams, "aspectRatio">): string {
  return sourceImageParams.aspectRatio.includes(":") ? sourceImageParams.aspectRatio : "1:1";
}

function getRedrawCommandCountForRequest(redrawMultiplier: string): number {
  const count = Number.parseInt(redrawMultiplier, 10);
  if (!Number.isFinite(count)) return 1;

  return Math.min(Math.max(count, 1), 8);
}

const DEFAULT_REDRAW_COMMAND_PROMPT =
  "\u6839\u636e\u5468\u56f4\u5185\u5bb9\u81ea\u7136\u4fee\u590d/\u8865\u5168\u9009\u4e2d\u533a\u57df";
const REDRAW_COMMAND_RESULT_NODE_GAP = 96;
const REDRAW_COMMAND_RESULT_NODE_FALLBACK_WIDTH = 360;
const REDRAW_COMMAND_RESULT_NODE_MIN_WIDTH = 180;
const REDRAW_COMMAND_RESULT_NODE_MAX_WIDTH = 760;

function normalizeRedrawCommandProcessMode(processMode: RedrawCommandRunOptionsInput["processMode"]): RedrawProcessMode {
  return processMode === "manual" ? "manual" : "auto";
}

function normalizeRedrawCommandMultiplier(multiplier: string | undefined): RedrawCommandImageMultiplier {
  switch (multiplier) {
    case "2x":
    case "4x":
    case "8x":
      return multiplier;
    case "1x":
    default:
      return "1x";
  }
}

function getRedrawCommandClampedResultWidth(width: number): number {
  return Math.min(
    Math.max(Math.round(width), REDRAW_COMMAND_RESULT_NODE_MIN_WIDTH),
    REDRAW_COMMAND_RESULT_NODE_MAX_WIDTH
  );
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

async function requestRedrawWithFetch(request: RedrawApiRequestBody): Promise<RedrawResponsePayload> {
  const response = await fetch("/api/ai/image", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
  });
  const payload = (await response.json()) as RedrawResponsePayload;
  if (!response.ok) {
    throw new Error(typeof payload.error === "string" ? payload.error : "局部重绘失败");
  }

  return payload;
}

function normalizeGeneratedImages(payload: RedrawResponsePayload): NormalizedRedrawGeneratedImage[] {
  const seenGeneratedUrls = new Set<string>();
  return (
    payload.images?.flatMap((image) => {
      const url = typeof image.url === "string" ? image.url.trim() : "";
      if (!url || seenGeneratedUrls.has(url)) return [];
      seenGeneratedUrls.add(url);

      return [
        {
          url,
          metadata:
            image.metadata && typeof image.metadata === "object"
              ? (image.metadata as Record<string, unknown>)
              : undefined,
        },
      ];
    }) ?? []
  );
}

function requireModelImageAdapter(adapter: RedrawModelImageAdapter, lockUnmaskedPixels: boolean) {
  if (!adapter.canResolveModelImage || !adapter.resolveModelImageUrl) {
    throw new Error("局部重绘模型图片解析适配器不可用。");
  }
  if (lockUnmaskedPixels && (!adapter.canResolvePixelLockSource || !adapter.resolvePixelLockSourceImageUrl)) {
    throw new Error("局部重绘像素锁源图解析适配器不可用。");
  }

  return {
    resolveModelImageUrl: adapter.resolveModelImageUrl,
    resolvePixelLockSourceImageUrl: adapter.resolvePixelLockSourceImageUrl,
  };
}

function requireResultAssetAdapter(adapter: RedrawResultAssetAdapter) {
  if (!adapter.canPrepareRemoteResultAsset) throw new Error("局部重绘结果资产适配器不可用。");
  if (!adapter.readImageDimensions) throw new Error("局部重绘结果尺寸读取适配器不可用。");
  if (!adapter.trackAssetObjectUrl) throw new Error("局部重绘运行时图片地址适配器不可用。");

  return {
    prepareRemoteResultAsset: adapter.prepareRemoteResultAsset ?? prepareRemoteImageResultAsset,
    readImageDimensions: adapter.readImageDimensions,
    trackAssetObjectUrl: adapter.trackAssetObjectUrl,
  };
}

function requireRunningOperationBuilderAdapter(adapter: RedrawRunningOperationBuilderAdapter) {
  if (!adapter.canBuildRunningOperation) throw new Error("局部重绘运行态操作构造适配器不可用。");
  if (!adapter.addRedrawEdge) throw new Error("局部重绘运行态连线适配器不可用。");
  if (!adapter.ensureReferenceForRedrawEdge) throw new Error("局部重绘运行态引用同步适配器不可用。");
  if (!adapter.createImageNode) throw new Error("局部重绘运行态节点构造适配器不可用。");

  return {
    buildRunningOperation: adapter.buildRunningOperation ?? buildImageRedrawRunningOperation,
    addRedrawEdge: adapter.addRedrawEdge,
    ensureReferenceForRedrawEdge: adapter.ensureReferenceForRedrawEdge,
    createImageNode: adapter.createImageNode,
  };
}

function requireFailurePatchBuilderAdapter(adapter: RedrawFailurePatchBuilderAdapter) {
  if (!adapter.canBuildFailurePatch) throw new Error("局部重绘失败态补丁构造适配器不可用。");
  if (!adapter.upsertNodeHistoryEntry) throw new Error("局部重绘失败态节点历史适配器不可用。");

  return {
    buildFailurePatch: adapter.buildFailurePatch ?? buildImageRedrawFailurePatch,
    upsertNodeHistoryEntry: adapter.upsertNodeHistoryEntry,
  };
}

function requireSuccessOperationBuilderAdapter(adapter: RedrawSuccessOperationBuilderAdapter) {
  if (!adapter.canBuildSuccessOperation) throw new Error("局部重绘成功操作构造适配器不可用。");
  if (!adapter.addRedrawEdge) throw new Error("局部重绘连线适配器不可用。");
  if (!adapter.ensureReferenceForRedrawEdge) throw new Error("局部重绘引用同步适配器不可用。");
  if (!adapter.createSnapshot) throw new Error("局部重绘快照适配器不可用。");
  if (!adapter.upsertNodeArtifact) throw new Error("局部重绘节点资产适配器不可用。");
  if (!adapter.upsertNodeHistoryEntry) throw new Error("局部重绘节点历史适配器不可用。");
  if (!adapter.updateNodeOutputArtifacts) throw new Error("局部重绘节点输出适配器不可用。");

  return {
    buildSuccessOperation: adapter.buildSuccessOperation ?? buildImageRedrawSuccessOperation,
    addRedrawEdge: adapter.addRedrawEdge,
    ensureReferenceForRedrawEdge: adapter.ensureReferenceForRedrawEdge,
    createSnapshot: adapter.createSnapshot,
    upsertNodeArtifact: adapter.upsertNodeArtifact,
    upsertNodeHistoryEntry: adapter.upsertNodeHistoryEntry,
    updateNodeOutputArtifacts: adapter.updateNodeOutputArtifacts,
  };
}

export function buildRedrawCommandResultNodePosition(
  input: RedrawCommandResultNodePositionInput
): RedrawCommandResultNodePositionResult {
  const displayWidth =
    typeof input.sourceImageParams.displayImageWidth === "number" ? input.sourceImageParams.displayImageWidth : 0;
  const sourceFrameWidth = displayWidth > 0 ? displayWidth : REDRAW_COMMAND_RESULT_NODE_FALLBACK_WIDTH;
  const clampedWidth = getRedrawCommandClampedResultWidth(sourceFrameWidth);
  const resultNodePosition = {
    x: input.sourceNode.position.x + clampedWidth + REDRAW_COMMAND_RESULT_NODE_GAP,
    y: input.sourceNode.position.y,
  };

  return {
    resultNodePosition,
    diagnostic: {
      sourceNodeId: input.sourceNode.id,
      displayWidth,
      sourceFrameWidth,
      resultWidth: clampedWidth,
      resultGap: REDRAW_COMMAND_RESULT_NODE_GAP,
    },
  };
}

export function buildRedrawCommandRunOptions(input: RedrawCommandRunOptionsInput): RedrawCommandRunOptionsResult {
  const prompt = input.prompt.trim() || DEFAULT_REDRAW_COMMAND_PROMPT;
  const redrawProcessMode = normalizeRedrawCommandProcessMode(input.processMode);
  const lockUnmaskedPixels = redrawProcessMode === "auto";
  const redrawMultiplier = normalizeRedrawCommandMultiplier(input.multiplier ?? input.fallbackMultiplier);
  const runOptions: RedrawCommandRunOptions = {
    prompt,
    redrawProcessMode,
    lockUnmaskedPixels,
    redrawMultiplier,
  };

  return {
    runOptions,
    diagnostic: {
      promptPresent: prompt.length > 0,
      processMode: redrawProcessMode,
      lockUnmaskedPixels,
      redrawMultiplier,
    },
  };
}

export function buildRedrawCommandRequestParams(
  input: RedrawCommandRequestParamsInput
): RedrawCommandRequestParamsResult {
  const requestParams: RedrawCommandRequestParams = {
    ratio: getRedrawCommandRatioForRequest(input.sourceImageParams),
    resolution: input.sourceImageParams.resolution,
    quality: input.sourceImageParams.quality,
    count: getRedrawCommandCountForRequest(input.redrawMultiplier),
    model: input.model,
    providerId: input.providerId,
    modelConfigId: input.modelConfigId,
  };

  return {
    requestParams,
    diagnostic: {
      ratio: requestParams.ratio,
      count: requestParams.count,
      modelPresent: Boolean(requestParams.model.trim()),
      hasModelConfigId: Boolean(requestParams.modelConfigId),
    },
  };
}

export function buildRedrawCommandRunningOperation(
  input: RedrawCommandRunningOperationInput
): RedrawCommandRunningOperationResult {
  const runningOperationBuilderAdapter = requireRunningOperationBuilderAdapter(
    input.adapters.runningOperationBuilderAdapter
  );
  const operation = runningOperationBuilderAdapter.buildRunningOperation({
    activeCanvasId: input.activeCanvasId,
    beforeSnapshot: input.beforeSnapshot,
    sourceNode: input.sourceNode,
    sourceImageParams: input.sourceImageParams,
    sourceImageUrl: input.sourceImageUrl,
    maskWidth: input.maskWidth,
    maskHeight: input.maskHeight,
    prompt: input.prompt,
    redrawProcessMode: input.redrawProcessMode,
    lockUnmaskedPixels: input.lockUnmaskedPixels,
    redrawMultiplier: input.redrawMultiplier,
    runId: input.runId,
    startedAt: input.startedAt,
    resultNodePosition: input.resultNodePosition,
    edgeCreatedAt: input.edgeCreatedAt,
    createImageNode: runningOperationBuilderAdapter.createImageNode,
    addRedrawEdge: runningOperationBuilderAdapter.addRedrawEdge,
    ensureReferenceForRedrawEdge: runningOperationBuilderAdapter.ensureReferenceForRedrawEdge,
  });

  return {
    operation,
    diagnostic: {
      runId: input.runId,
      sourceNodeId: input.sourceNode.id,
      resultNodeId: operation.resultNodeId,
      inputArtifactCount: operation.inputArtifactIds.length,
    },
  };
}

export function buildRedrawCommandFailurePatch(
  input: RedrawCommandFailurePatchInput
): RedrawCommandFailurePatchResult {
  const failurePatchBuilderAdapter = requireFailurePatchBuilderAdapter(input.adapters.failurePatchBuilderAdapter);
  const patch = failurePatchBuilderAdapter.buildFailurePatch({
    nodes: input.nodes,
    resultNodeId: input.resultNodeId,
    runId: input.runId,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    inputArtifactIds: input.inputArtifactIds,
    message: input.message,
    upsertNodeHistoryEntry: failurePatchBuilderAdapter.upsertNodeHistoryEntry,
  });

  return {
    patch,
    diagnostic: {
      runId: input.runId,
      resultNodeId: input.resultNodeId,
      inputArtifactCount: input.inputArtifactIds.length,
    },
  };
}

export function buildRedrawCommandFailureHistoryPatch(
  input: RedrawCommandFailureHistoryPatchInput
): RedrawCommandFailureHistoryPatchResult {
  return {
    patch: {
      status: "failed",
      title: `${input.sourceNode.data.title} 局部重绘失败`,
      nodeId: input.resultNodeId,
      params: input.historyParams,
    },
    diagnostic: {
      sourceNodeId: input.sourceNode.id,
      resultNodeId: input.resultNodeId,
    },
  };
}

export function buildRedrawCommandSuccessHistoryWriteRequests(
  input: RedrawCommandSuccessHistoryWriteRequestsInput
): RedrawCommandSuccessHistoryWriteRequestsResult {
  const requests = input.historyItemPayloads.map((entry) =>
    createHistorySuccessWriteRequest(entry, input.primaryHistoryId)
  );
  const updateCount = requests.filter((request) => request.kind === "update").length;

  return {
    requests,
    diagnostic: {
      requestCount: requests.length,
      updateCount,
      createCount: requests.length - updateCount,
      hasPrimaryHistoryId: Boolean(input.primaryHistoryId),
    },
  };
}

export async function executeRedrawCommand(
  input: RedrawCommandExecutionInput
): Promise<RedrawCommandExecutionResult> {
  const requestRedraw = input.adapters.apiAdapter?.requestRedraw ?? requestRedrawWithFetch;
  const modelImageAdapter = requireModelImageAdapter(input.adapters.modelImageAdapter, input.lockUnmaskedPixels);
  const resultAssetAdapter = requireResultAssetAdapter(input.adapters.resultAssetAdapter);
  const successOperationBuilderAdapter = requireSuccessOperationBuilderAdapter(
    input.adapters.successOperationBuilderAdapter
  );

  const [modelImageUrl, pixelLockSourceImageUrl] = await Promise.all([
    modelImageAdapter.resolveModelImageUrl(input.sourceImageUrl, { preserveDimensions: true }),
    input.lockUnmaskedPixels && modelImageAdapter.resolvePixelLockSourceImageUrl
      ? modelImageAdapter.resolvePixelLockSourceImageUrl(input.sourceImageUrl)
      : Promise.resolve(undefined),
  ]);
  const payload = await requestRedraw({
    editMode: "inpaint",
    prompt: input.prompt,
    ratio: input.ratio,
    resolution: input.resolution,
    quality: input.quality,
    count: input.count,
    imageUrls: [modelImageUrl],
    maskDataUrl: input.maskDataUrl,
    redrawProcessMode: input.redrawProcessMode,
    lockUnmaskedPixels: input.lockUnmaskedPixels,
    pixelLockSourceImageUrl,
    model: input.model,
    providerId: input.providerId,
    modelConfigId: input.modelConfigId,
  });
  const generatedImages = normalizeGeneratedImages(payload);
  if (generatedImages.length === 0) {
    throw new Error("图片重绘接口没有返回可用图片。");
  }

  const generatedAt = Date.now();
  const preparedResults = await Promise.all(
    generatedImages.map(async (generatedImage, index): Promise<RedrawOperationImageInput & { fallbackUsed: boolean }> => {
      const imageName =
        generatedImages.length > 1 ? `redraw-${generatedAt}-${index + 1}.png` : `redraw-${generatedAt}.png`;
      const preparedAsset: PreparedRemoteImageResultAsset = await resultAssetAdapter.prepareRemoteResultAsset({
        imageUrl: generatedImage.url,
        imageName,
        readImageDimensions: resultAssetAdapter.readImageDimensions,
        trackAssetObjectUrl: resultAssetAdapter.trackAssetObjectUrl,
      });

      return {
        sourceUrl: generatedImage.url,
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
        dimensions: {
          width: preparedAsset.width,
          height: preparedAsset.height,
        },
        metadata: generatedImage.metadata,
        artifactCreatedAt: new Date().toISOString(),
        fallbackUsed: preparedAsset.fallbackUsed,
      };
    })
  );
  const completedAt = new Date().toISOString();
  const operation = successOperationBuilderAdapter.buildSuccessOperation({
    activeCanvasId: input.activeCanvasId,
    currentSnapshot: input.getCurrentSnapshot(),
    sourceNode: input.sourceNode,
    sourceImageParams: input.sourceImageParams,
    sourceImageUrl: input.sourceImageUrl,
    resultBaseNode: input.resultBaseNode,
    edge: input.edge,
    historyParams: input.historyParams,
    inputArtifactIds: input.inputArtifactIds,
    runId: input.runId,
    historyStartedAt: input.historyStartedAt,
    completedAt,
    generatedAt,
    prompt: input.prompt,
    redrawProcessMode: input.redrawProcessMode,
    lockUnmaskedPixels: input.lockUnmaskedPixels,
    redrawMultiplier: input.redrawMultiplier,
    results: preparedResults,
    addRedrawEdge: successOperationBuilderAdapter.addRedrawEdge,
    ensureReferenceForRedrawEdge: successOperationBuilderAdapter.ensureReferenceForRedrawEdge,
    createSnapshot: successOperationBuilderAdapter.createSnapshot,
    upsertNodeArtifact: successOperationBuilderAdapter.upsertNodeArtifact,
    upsertNodeHistoryEntry: successOperationBuilderAdapter.upsertNodeHistoryEntry,
    updateNodeOutputArtifacts: successOperationBuilderAdapter.updateNodeOutputArtifacts,
  });

  return {
    operation,
    diagnostic: {
      runId: input.runId,
      sourceNodeId: input.sourceNode.id,
      resultNodeId: operation.resultNodeId,
      requestedCount: input.count,
      actualResultCount: operation.actualResultCount,
      storageFallbackCount: preparedResults.filter((result) => result.fallbackUsed).length,
    },
  };
}
