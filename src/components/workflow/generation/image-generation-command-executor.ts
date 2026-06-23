import { summarizeImageUrl } from "@/lib/image-url-diagnostics";
import type { GenerateImageCanvasCommand } from "../canvas-command-types";
import type { CanvasSnapshot } from "../canvas-history";
import type { HistorySource, HistoryUpdateInput } from "../asset-history-types";
import {
  createHistorySuccessWriteRequest,
  type CanvasHistorySuccessWriteRequest,
} from "../canvas-history-requests";
import {
  prepareRemoteImageResultAsset,
  type PreparedRemoteImageResultAsset,
} from "../image-result-asset";
import { requestAiImageForWorkflow } from "../ai-runtime/ai-image-client";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import {
  buildImageGenerationSuccessOperation,
  buildImageGenerationSuccessPayload,
  type ImageGenerationHistoryItemPayload,
  type ImageGenerationHistoryItemPayloadEntry,
  type ImageGenerationOperationImageInput,
  type ImageGenerationSuccessOperationResult,
  type ImageGenerationSuccessPayload,
} from "./image-generation-operation";

export type ImageGenerationModelImageAdapter = {
  kind: "model-image";
  canResolveModelImages: boolean;
  resolveModelImageUrl?: (url: string) => Promise<string>;
};

export type ImageGenerationApiAdapter = {
  kind: "image-generation-api";
  canRequestImageGeneration: boolean;
  requestImageGeneration?: (
    request: ImageGenerationApiRequestBody,
    options?: { signal?: AbortSignal }
  ) => Promise<ImageGenerationApiResponse>;
};

export type ImageGenerationResultAssetAdapter = {
  kind: "result-asset";
  canPrepareRemoteResultAsset: boolean;
  prepareRemoteResultAsset?: typeof prepareRemoteImageResultAsset;
  readImageDimensions?: (imageUrl: string) => Promise<{ width?: number; height?: number }>;
  trackAssetObjectUrl?: (url: string) => string;
};

export type ImageGenerationSuccessPayloadBuilderAdapter = {
  kind: "success-payload-builder";
  canBuildSuccessPayload: boolean;
  buildSuccessPayload?: typeof buildImageGenerationSuccessPayload;
};

export type ImageGenerationRunningStateBuilderAdapter = {
  kind: "running-state-builder";
  canBuildRunningStatePatch: boolean;
  upsertNodeHistoryEntry?: Parameters<typeof buildImageGenerationSuccessOperation>[0]["upsertNodeHistoryEntry"];
};

export type ImageGenerationFailureStateBuilderAdapter = {
  kind: "failure-state-builder";
  canBuildFailureStatePatch: boolean;
  getRestingStatus?: (node: WorkflowCanvasNode) => WorkflowCanvasNode["data"]["status"];
  upsertNodeHistoryEntry?: Parameters<typeof buildImageGenerationSuccessOperation>[0]["upsertNodeHistoryEntry"];
};

export type ImageGenerationSuccessOperationBuilderAdapter = {
  kind: "success-operation-builder";
  canBuildSuccessOperation: boolean;
  buildSuccessOperation?: typeof buildImageGenerationSuccessOperation;
  createSnapshot?: Parameters<typeof buildImageGenerationSuccessOperation>[0]["createSnapshot"];
  upsertNodeArtifact?: Parameters<typeof buildImageGenerationSuccessOperation>[0]["upsertNodeArtifact"];
  upsertNodeHistoryEntry?: Parameters<typeof buildImageGenerationSuccessOperation>[0]["upsertNodeHistoryEntry"];
  updateNodeOutputArtifacts?: Parameters<typeof buildImageGenerationSuccessOperation>[0]["updateNodeOutputArtifacts"];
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
  runningStateBuilderAdapter?: ImageGenerationRunningStateBuilderAdapter;
  failureStateBuilderAdapter?: ImageGenerationFailureStateBuilderAdapter;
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
  hasRunningStateBuilderAdapter: boolean;
  hasFailureStateBuilderAdapter: boolean;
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

export type ImageGenerationGeneratedImageResponse = {
  url?: unknown;
  metadata?: unknown;
};

export type ImageGenerationResponsePayload = {
  images?: ImageGenerationGeneratedImageResponse[];
  error?: unknown;
};

export type ImageGenerationApiResponse = {
  ok: boolean;
  payload: ImageGenerationResponsePayload;
};

export type ImageGenerationApiRequestBody = {
  editMode?: "inpaint";
  prompt: string;
  ratio: string;
  resolution: WorkflowImageParams["resolution"];
  quality: WorkflowImageParams["quality"];
  count: number;
  imageUrls: string[];
  maskDataUrl?: string;
  redrawProcessMode?: "auto" | "manual";
  lockUnmaskedPixels?: boolean;
  pixelLockSourceImageUrl?: string;
  editSize?: string;
  model: string;
  providerId?: string;
  modelConfigId?: string;
};

export type ImageGenerationCommandRequestParams = Pick<
  ImageGenerationApiRequestBody,
  "ratio" | "resolution" | "quality" | "count" | "model" | "providerId" | "modelConfigId"
>;

export type ImageGenerationReferenceImageSize = {
  width?: number;
  height?: number;
};

export type ImageGenerationCommandRequestParamsInput = {
  imageParams: Pick<WorkflowImageParams, "aspectRatio" | "resolution" | "quality" | "multiplier">;
  referenceImageSize?: ImageGenerationReferenceImageSize;
  model: string;
  providerId?: string;
  modelConfigId?: string;
};

export type ImageGenerationCommandRequestParamsDiagnostic = {
  ratio: string;
  count: number;
  modelPresent: boolean;
  hasModelConfigId: boolean;
};

export type ImageGenerationCommandRequestParamsResult = {
  requestParams: ImageGenerationCommandRequestParams;
  diagnostic: ImageGenerationCommandRequestParamsDiagnostic;
};

export type ImageGenerationApiResponseDiagnostic = {
  ok: boolean;
  imagesCount: number;
  hasFirstImage: boolean;
  error?: unknown;
};

export type ImageGenerationCommandExecutionInput = {
  activeCanvasId: string;
  targetNode: WorkflowCanvasNode;
  imageParams: WorkflowImageParams;
  prompt: string;
  referenceImageUrls: string[];
  inputArtifactIds: string[];
  runId: string;
  historySource: HistorySource;
  historyParams: Record<string, unknown>;
  ratio: string;
  resolution: WorkflowImageParams["resolution"];
  quality: WorkflowImageParams["quality"];
  count: number;
  model: string;
  providerId?: string;
  modelConfigId?: string;
  abortSignal?: AbortSignal;
  throwIfCancelled?: () => void;
  onModelImagesResolved?: (modelImageUrls: string[]) => void;
  onApiResponse?: (diagnostic: ImageGenerationApiResponseDiagnostic) => void;
  adapters: {
    modelImageAdapter: ImageGenerationModelImageAdapter;
    apiAdapter?: ImageGenerationApiAdapter;
    resultAssetAdapter: ImageGenerationResultAssetAdapter;
    successPayloadBuilderAdapter: ImageGenerationSuccessPayloadBuilderAdapter;
  };
};

export type ImageGenerationCommandExecutionDiagnostic = {
  runId: string;
  targetNodeId: string;
  modelImageCount: number;
  requestedCount: number;
  generatedImageCount: number;
  storageFallbackCount: number;
};

export type ImageGenerationCommandExecutionResult = {
  successPayload: ImageGenerationSuccessPayload;
  diagnostic: ImageGenerationCommandExecutionDiagnostic;
};

export type ImageGenerationCommandReferenceDiagnostics = {
  directReferenceCount: number;
  referencedImageCount: number;
  warnings: string[];
};

export type ImageGenerationCommandResolvedModelImagesDiagnosticsInput<
  GenerationDiagnostics extends ImageGenerationCommandReferenceDiagnostics,
> = {
  targetNodeId: string;
  requestTargetNodeId: string;
  prompt: string;
  diagnostics: GenerationDiagnostics;
  referenceImageUrls: string[];
  modelImageUrls: string[];
  usedOptionsNodes: boolean;
  optionsNodesCount: number;
  stateNodesCount: number;
  targetNodeExistsInOptionsNodes: boolean;
  targetNodeExistsInStateNodes: boolean;
  optionsTargetReferenceSourceNodeIds: string[];
  stateTargetReferenceSourceNodeIds: string[];
  model: string;
  ratio: string;
  resolution: WorkflowImageParams["resolution"];
  quality: WorkflowImageParams["quality"];
  count: number;
};

export type ImageGenerationCommandWorkflowDiagnosticsInput<
  GenerationDiagnostics extends ImageGenerationCommandReferenceDiagnostics,
> = {
  nodeId: string;
  requestTargetNodeId: string;
  promptLength: number;
  diagnostics: GenerationDiagnostics;
  imageUrls: string[];
  finalImageUrls: string[];
  usedOptionsNodes: boolean;
  optionsNodesCount: number;
  stateNodesCount: number;
  targetNodeExistsInOptionsNodes: boolean;
  targetNodeExistsInStateNodes: boolean;
  referencesResolvedFromOptionsNodes: boolean;
};

export type ImageGenerationCommandDebugRequestDiagnostic = {
  targetNodeId: string;
  model: string;
  ratio: string;
  resolution: WorkflowImageParams["resolution"];
  quality: WorkflowImageParams["quality"];
  count: number;
  promptLength: number;
  promptPreview: string;
  imageUrlsLength: number;
  imageUrlsSummary: ReturnType<typeof summarizeImageUrl>[];
};

export type ImageGenerationCommandGeneratingDiagnostic = {
  model: string;
  ratio: string;
  resolution: WorkflowImageParams["resolution"];
  quality: WorkflowImageParams["quality"];
  count: number;
  promptLength: number;
  imageUrlsCount: number;
  imageUrlTypes: Array<"data_url" | "blob_url" | "http_url">;
  diagnosticRefCount: number;
  diagnosticImageCount: number;
  diagnosticWarnings: string[];
};

export type ImageGenerationCommandResolvedModelImagesDiagnostic = {
  targetNodeId: string;
  referenceImageCount: number;
  modelImageCount: number;
  referencesResolvedFromOptionsNodes: boolean;
};

export type ImageGenerationCommandResolvedModelImagesDiagnosticsResult<
  GenerationDiagnostics extends ImageGenerationCommandReferenceDiagnostics,
> = {
  workflowDiagnosticInput: ImageGenerationCommandWorkflowDiagnosticsInput<GenerationDiagnostics>;
  debugRequestDiagnostic: ImageGenerationCommandDebugRequestDiagnostic;
  generatingDiagnostic: ImageGenerationCommandGeneratingDiagnostic;
  diagnostic: ImageGenerationCommandResolvedModelImagesDiagnostic;
};

export type ImageGenerationCommandEmptyPromptWarningStatePatchInput = {
  targetNodeId: string;
};

export type ImageGenerationCommandEmptyPromptWarningStatePatchDiagnostic = {
  targetNodeId: string;
};

export type ImageGenerationCommandEmptyPromptWarningStatePatchResult = {
  patchNodes: (nodes: WorkflowCanvasNode[]) => WorkflowCanvasNode[];
  diagnostic: ImageGenerationCommandEmptyPromptWarningStatePatchDiagnostic;
};

export type ImageGenerationCommandHistoryParams = Record<string, unknown> & {
  aspectRatio: WorkflowImageParams["aspectRatio"];
  quality: WorkflowImageParams["quality"];
  resolution: WorkflowImageParams["resolution"];
  multiplier: WorkflowImageParams["multiplier"];
  referenceCount: number;
};

export type ImageGenerationCommandHistoryParamsInput = {
  imageParams: WorkflowImageParams;
  referenceImageCount: number;
};

export type ImageGenerationCommandHistoryParamsDiagnostic = {
  referenceImageCount: number;
};

export type ImageGenerationCommandHistoryParamsResult = {
  historyParams: ImageGenerationCommandHistoryParams;
  diagnostic: ImageGenerationCommandHistoryParamsDiagnostic;
};

export type ImageGenerationCommandRunningHistoryItemInput = {
  activeCanvasId: string;
  targetNode: WorkflowCanvasNode;
  imageParams: WorkflowImageParams;
  prompt: string;
  runId: string;
  historySource: HistorySource;
  historyParams: ImageGenerationCommandHistoryParams;
};

export type ImageGenerationCommandRunningHistoryItemDiagnostic = {
  runId: string;
  targetNodeId: string;
  source: HistorySource;
};

export type ImageGenerationCommandRunningHistoryItemResult = {
  payload: ImageGenerationHistoryItemPayload;
  diagnostic: ImageGenerationCommandRunningHistoryItemDiagnostic;
};

export type ImageGenerationCommandSuccessHistoryWriteRequestsInput = {
  historyItemPayloads: ImageGenerationHistoryItemPayloadEntry[];
  primaryHistoryId: string | null;
};

export type ImageGenerationCommandSuccessHistoryWriteRequestsDiagnostic = {
  requestCount: number;
  updateCount: number;
  createCount: number;
  hasPrimaryHistoryId: boolean;
};

export type ImageGenerationCommandSuccessHistoryWriteRequestsResult = {
  requests: CanvasHistorySuccessWriteRequest<ImageGenerationHistoryItemPayload>[];
  diagnostic: ImageGenerationCommandSuccessHistoryWriteRequestsDiagnostic;
};

export type ImageGenerationCommandFailureHistoryPatchInput = {
  targetNode: WorkflowCanvasNode;
  cancelled: boolean;
  finalMessage: string;
};

export type ImageGenerationCommandFailureHistoryPatchDiagnostic = {
  targetNodeId: string;
  cancelled: boolean;
};

export type ImageGenerationCommandFailureHistoryPatchResult = {
  patch: HistoryUpdateInput;
  diagnostic: ImageGenerationCommandFailureHistoryPatchDiagnostic;
};

export type ImageGenerationCommandRunningStatePatchInput = {
  targetNodeId: string;
  runId: string;
  startedAt: string;
  inputArtifactIds: string[];
  runningHistoryMessage: string;
  adapters: {
    runningStateBuilderAdapter: ImageGenerationRunningStateBuilderAdapter;
  };
};

export type ImageGenerationCommandRunningStatePatchDiagnostic = {
  runId: string;
  targetNodeId: string;
  inputArtifactCount: number;
};

export type ImageGenerationCommandRunningStatePatchResult = {
  patchNodes: (nodes: WorkflowCanvasNode[]) => WorkflowCanvasNode[];
  diagnostic: ImageGenerationCommandRunningStatePatchDiagnostic;
};

export type ImageGenerationCommandFailureStatePatchInput = {
  targetNodeId: string;
  runId: string;
  historyStartedAt: string;
  completedAt: string;
  inputArtifactIds: string[];
  finalMessage: string;
  cancelled: boolean;
  adapters: {
    failureStateBuilderAdapter: ImageGenerationFailureStateBuilderAdapter;
  };
};

export type ImageGenerationCommandFailureStatePatchDiagnostic = {
  runId: string;
  targetNodeId: string;
  inputArtifactCount: number;
  cancelled: boolean;
};

export type ImageGenerationCommandFailureStatePatchResult = {
  patchNodes: (nodes: WorkflowCanvasNode[]) => WorkflowCanvasNode[];
  diagnostic: ImageGenerationCommandFailureStatePatchDiagnostic;
};

export type ImageGenerationCommandSuccessOperationInput = {
  beforeSnapshot: CanvasSnapshot;
  currentSnapshot: CanvasSnapshot;
  targetNode: WorkflowCanvasNode;
  imageParams: WorkflowImageParams;
  prompt: string;
  runId: string;
  historyStartedAt: string;
  completedAt: string;
  inputArtifactIds: string[];
  successPayload: ImageGenerationSuccessPayload;
  adapters: {
    successOperationBuilderAdapter: ImageGenerationSuccessOperationBuilderAdapter;
  };
};

export type ImageGenerationCommandSuccessOperationDiagnostic = {
  runId: string;
  targetNodeId: string;
  artifactCount: number;
  generatedImageCount: number;
  targetAvailable: boolean;
};

export type ImageGenerationCommandSuccessOperationResult = {
  operation: ImageGenerationSuccessOperationResult;
  diagnostic: ImageGenerationCommandSuccessOperationDiagnostic;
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
  const hasRunningStateBuilderAdapter = Boolean(adapters?.runningStateBuilderAdapter?.canBuildRunningStatePatch);
  const hasFailureStateBuilderAdapter = Boolean(adapters?.failureStateBuilderAdapter?.canBuildFailureStatePatch);
  const hasSuccessOperationBuilderAdapter = Boolean(adapters?.successOperationBuilderAdapter?.canBuildSuccessOperation);
  const hasClockAdapter = Boolean(adapters?.clockAdapter?.canProvideTimestamp);
  const hasIdAdapter = Boolean(adapters?.idAdapter?.canProvideRunId);

  if (!hasModelImageAdapter) warnings.push("missing-model-image-adapter");
  if (!hasApiAdapter) warnings.push("missing-api-adapter");
  if (!hasResultAssetAdapter) warnings.push("missing-result-asset-adapter");
  if (!hasSuccessPayloadBuilderAdapter) warnings.push("missing-success-payload-builder-adapter");
  if (!hasRunningStateBuilderAdapter) warnings.push("missing-running-state-builder-adapter");
  if (!hasFailureStateBuilderAdapter) warnings.push("missing-failure-state-builder-adapter");
  if (!hasSuccessOperationBuilderAdapter) warnings.push("missing-success-operation-builder-adapter");
  if (!hasClockAdapter) warnings.push("missing-clock-adapter");
  if (!hasIdAdapter) warnings.push("missing-id-adapter");

  return {
    hasModelImageAdapter,
    hasApiAdapter,
    hasResultAssetAdapter,
    hasSuccessPayloadBuilderAdapter,
    hasRunningStateBuilderAdapter,
    hasFailureStateBuilderAdapter,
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

async function requestImageGenerationWithFetch(
  request: ImageGenerationApiRequestBody,
  options?: { signal?: AbortSignal }
): Promise<ImageGenerationApiResponse> {
  return requestAiImageForWorkflow(request, options);
}

function normalizeGeneratedImageUrls(payload: ImageGenerationResponsePayload): string[] {
  return Array.from(
    new Set(
      payload.images
        ?.map((image) => image.url)
        .filter((url): url is string => typeof url === "string" && url.trim().length > 0)
        .map((url) => url.trim()) ?? []
    )
  );
}

function requireModelImageAdapter(adapter: ImageGenerationModelImageAdapter) {
  if (!adapter.canResolveModelImages || !adapter.resolveModelImageUrl) {
    throw new Error("图片生成参考图解析适配器不可用。");
  }

  return {
    resolveModelImageUrl: adapter.resolveModelImageUrl,
  };
}

function requireResultAssetAdapter(adapter: ImageGenerationResultAssetAdapter) {
  if (!adapter.canPrepareRemoteResultAsset) throw new Error("图片生成结果资产适配器不可用。");
  if (!adapter.readImageDimensions) throw new Error("图片生成结果尺寸读取适配器不可用。");
  if (!adapter.trackAssetObjectUrl) throw new Error("图片生成运行时图片地址适配器不可用。");

  return {
    prepareRemoteResultAsset: adapter.prepareRemoteResultAsset ?? prepareRemoteImageResultAsset,
    readImageDimensions: adapter.readImageDimensions,
    trackAssetObjectUrl: adapter.trackAssetObjectUrl,
  };
}

function requireSuccessPayloadBuilderAdapter(adapter: ImageGenerationSuccessPayloadBuilderAdapter) {
  if (!adapter.canBuildSuccessPayload) throw new Error("图片生成成功载荷构造适配器不可用。");

  return {
    buildSuccessPayload: adapter.buildSuccessPayload ?? buildImageGenerationSuccessPayload,
  };
}

function requireRunningStateBuilderAdapter(adapter: ImageGenerationRunningStateBuilderAdapter) {
  if (!adapter.canBuildRunningStatePatch) throw new Error("图片生成运行态构造适配器不可用。");
  if (!adapter.upsertNodeHistoryEntry) throw new Error("图片生成运行态节点历史适配器不可用。");

  return {
    upsertNodeHistoryEntry: adapter.upsertNodeHistoryEntry,
  };
}

function requireFailureStateBuilderAdapter(adapter: ImageGenerationFailureStateBuilderAdapter) {
  if (!adapter.canBuildFailureStatePatch) throw new Error("图片生成失败态构造适配器不可用。");
  if (!adapter.getRestingStatus) throw new Error("图片生成失败态静止状态适配器不可用。");
  if (!adapter.upsertNodeHistoryEntry) throw new Error("图片生成失败态节点历史适配器不可用。");

  return {
    getRestingStatus: adapter.getRestingStatus,
    upsertNodeHistoryEntry: adapter.upsertNodeHistoryEntry,
  };
}

function requireSuccessOperationBuilderAdapter(adapter: ImageGenerationSuccessOperationBuilderAdapter) {
  if (!adapter.canBuildSuccessOperation) throw new Error("图片生成成功操作构造适配器不可用。");
  if (!adapter.createSnapshot) throw new Error("图片生成快照适配器不可用。");
  if (!adapter.upsertNodeArtifact) throw new Error("图片生成节点资产适配器不可用。");
  if (!adapter.upsertNodeHistoryEntry) throw new Error("图片生成节点历史适配器不可用。");
  if (!adapter.updateNodeOutputArtifacts) throw new Error("图片生成节点输出适配器不可用。");

  return {
    buildSuccessOperation: adapter.buildSuccessOperation ?? buildImageGenerationSuccessOperation,
    createSnapshot: adapter.createSnapshot,
    upsertNodeArtifact: adapter.upsertNodeArtifact,
    upsertNodeHistoryEntry: adapter.upsertNodeHistoryEntry,
    updateNodeOutputArtifacts: adapter.updateNodeOutputArtifacts,
  };
}

function getImageGenerationCommandDiagnosticUrlType(url: string): "data_url" | "blob_url" | "http_url" {
  if (url.startsWith("data:")) return "data_url";
  if (url.startsWith("blob:")) return "blob_url";
  return "http_url";
}

const imageGenerationRequestRatioCandidates = [
  ["1:1", 1],
  ["3:4", 3 / 4],
  ["4:3", 4 / 3],
  ["2:3", 2 / 3],
  ["3:2", 3 / 2],
  ["4:5", 4 / 5],
  ["5:4", 5 / 4],
  ["16:9", 16 / 9],
  ["9:16", 9 / 16],
  ["21:9", 21 / 9],
  ["9:21", 9 / 21],
] as const;

function readPositiveFiniteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function resolveImageGenerationRatioFromReferenceSize(size: ImageGenerationReferenceImageSize | undefined) {
  const width = readPositiveFiniteNumber(size?.width);
  const height = readPositiveFiniteNumber(size?.height);
  if (!width || !height) return undefined;

  const referenceRatio = width / height;
  return imageGenerationRequestRatioCandidates.reduce((best, candidate) => {
    const [, candidateRatio] = candidate;
    const score = Math.abs(Math.log(referenceRatio / candidateRatio));
    return score < best.score ? { ratio: candidate[0], score } : best;
  }, { ratio: "1:1", score: Number.POSITIVE_INFINITY }).ratio;
}

function getImageGenerationCommandRatioForRequest(
  imageParams: Pick<WorkflowImageParams, "aspectRatio">,
  referenceImageSize?: ImageGenerationReferenceImageSize
): string {
  return imageParams.aspectRatio.includes(":")
    ? imageParams.aspectRatio
    : resolveImageGenerationRatioFromReferenceSize(referenceImageSize) ?? "1:1";
}

function getImageGenerationCommandCountForRequest(multiplier: WorkflowImageParams["multiplier"]): number {
  const count = Number.parseInt(multiplier, 10);
  if (!Number.isFinite(count)) return 1;

  return Math.min(Math.max(count, 1), 8);
}

export function buildImageGenerationCommandRequestParams(
  input: ImageGenerationCommandRequestParamsInput
): ImageGenerationCommandRequestParamsResult {
  const requestParams: ImageGenerationCommandRequestParams = {
    ratio: getImageGenerationCommandRatioForRequest(input.imageParams, input.referenceImageSize),
    resolution: input.imageParams.resolution,
    quality: input.imageParams.quality,
    count: getImageGenerationCommandCountForRequest(input.imageParams.multiplier),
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

export function buildImageGenerationCommandResolvedModelImagesDiagnostics<
  GenerationDiagnostics extends ImageGenerationCommandReferenceDiagnostics,
>(
  input: ImageGenerationCommandResolvedModelImagesDiagnosticsInput<GenerationDiagnostics>
): ImageGenerationCommandResolvedModelImagesDiagnosticsResult<GenerationDiagnostics> {
  const stateReferenceSourceIds = new Set(input.stateTargetReferenceSourceNodeIds);
  const referencesResolvedFromOptionsNodes =
    input.usedOptionsNodes &&
    input.targetNodeExistsInOptionsNodes &&
    (!input.targetNodeExistsInStateNodes ||
      input.optionsTargetReferenceSourceNodeIds.length !== stateReferenceSourceIds.size ||
      input.optionsTargetReferenceSourceNodeIds.some((referenceNodeId) => !stateReferenceSourceIds.has(referenceNodeId)));

  return {
    workflowDiagnosticInput: {
      nodeId: input.targetNodeId,
      requestTargetNodeId: input.requestTargetNodeId,
      promptLength: input.prompt.length,
      diagnostics: input.diagnostics,
      imageUrls: input.referenceImageUrls,
      finalImageUrls: input.modelImageUrls,
      usedOptionsNodes: input.usedOptionsNodes,
      optionsNodesCount: input.optionsNodesCount,
      stateNodesCount: input.stateNodesCount,
      targetNodeExistsInOptionsNodes: input.targetNodeExistsInOptionsNodes,
      targetNodeExistsInStateNodes: input.targetNodeExistsInStateNodes,
      referencesResolvedFromOptionsNodes,
    },
    debugRequestDiagnostic: {
      targetNodeId: input.targetNodeId,
      model: input.model,
      ratio: input.ratio,
      resolution: input.resolution,
      quality: input.quality,
      count: input.count,
      promptLength: input.prompt.length,
      promptPreview: input.prompt.slice(0, 300),
      imageUrlsLength: input.modelImageUrls.length,
      imageUrlsSummary: input.modelImageUrls.map(summarizeImageUrl),
    },
    generatingDiagnostic: {
      model: input.model,
      ratio: input.ratio,
      resolution: input.resolution,
      quality: input.quality,
      count: input.count,
      promptLength: input.prompt.length,
      imageUrlsCount: input.modelImageUrls.length,
      imageUrlTypes: input.modelImageUrls.map(getImageGenerationCommandDiagnosticUrlType),
      diagnosticRefCount: input.diagnostics.directReferenceCount,
      diagnosticImageCount: input.diagnostics.referencedImageCount,
      diagnosticWarnings: input.diagnostics.warnings,
    },
    diagnostic: {
      targetNodeId: input.targetNodeId,
      referenceImageCount: input.referenceImageUrls.length,
      modelImageCount: input.modelImageUrls.length,
      referencesResolvedFromOptionsNodes,
    },
  };
}

export function buildImageGenerationCommandEmptyPromptWarningStatePatch(
  input: ImageGenerationCommandEmptyPromptWarningStatePatchInput
): ImageGenerationCommandEmptyPromptWarningStatePatchResult {
  return {
    patchNodes: (nodes) =>
      nodes.map((currentNode) =>
        currentNode.id === input.targetNodeId
          ? {
              ...currentNode,
              data: {
                ...currentNode.data,
                status: "warning",
              },
            }
          : currentNode
      ),
    diagnostic: {
      targetNodeId: input.targetNodeId,
    },
  };
}

export function buildImageGenerationCommandHistoryParams(
  input: ImageGenerationCommandHistoryParamsInput
): ImageGenerationCommandHistoryParamsResult {
  return {
    historyParams: {
      aspectRatio: input.imageParams.aspectRatio,
      quality: input.imageParams.quality,
      resolution: input.imageParams.resolution,
      multiplier: input.imageParams.multiplier,
      referenceCount: input.referenceImageCount,
    },
    diagnostic: {
      referenceImageCount: input.referenceImageCount,
    },
  };
}

export function buildImageGenerationCommandRunningHistoryItem(
  input: ImageGenerationCommandRunningHistoryItemInput
): ImageGenerationCommandRunningHistoryItemResult {
  return {
    payload: {
      canvasId: input.activeCanvasId,
      mediaType: "image",
      status: "running",
      source: input.historySource,
      title: `${input.targetNode.data.title} 生成中`,
      nodeId: input.targetNode.id,
      runId: input.runId,
      prompt: input.prompt,
      modelName: input.imageParams.model,
      params: input.historyParams,
    },
    diagnostic: {
      runId: input.runId,
      targetNodeId: input.targetNode.id,
      source: input.historySource,
    },
  };
}

export function buildImageGenerationCommandSuccessHistoryWriteRequests(
  input: ImageGenerationCommandSuccessHistoryWriteRequestsInput
): ImageGenerationCommandSuccessHistoryWriteRequestsResult {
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

export function buildImageGenerationCommandFailureHistoryPatch(
  input: ImageGenerationCommandFailureHistoryPatchInput
): ImageGenerationCommandFailureHistoryPatchResult {
  return {
    patch: {
      status: input.cancelled ? "cancelled" : "failed",
      title: `${input.targetNode.data.title} 生成失败`,
      errorCode: input.cancelled ? "image_generation_cancelled" : "image_generation_failed",
      errorMessage: input.finalMessage,
    },
    diagnostic: {
      targetNodeId: input.targetNode.id,
      cancelled: input.cancelled,
    },
  };
}

export function buildImageGenerationCommandFailureStatePatch(
  input: ImageGenerationCommandFailureStatePatchInput
): ImageGenerationCommandFailureStatePatchResult {
  const failureStateBuilderAdapter = requireFailureStateBuilderAdapter(input.adapters.failureStateBuilderAdapter);

  return {
    patchNodes: (nodes) =>
      nodes.map((currentNode) =>
        currentNode.id === input.targetNodeId && currentNode.data.kind === "image"
          ? {
              ...currentNode,
              data: {
                ...currentNode.data,
                status: input.cancelled ? failureStateBuilderAdapter.getRestingStatus(currentNode) : "error",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                history: failureStateBuilderAdapter.upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                  id: input.runId,
                  status: input.cancelled ? "cancelled" : "error",
                  startedAt: input.historyStartedAt,
                  completedAt: input.completedAt,
                  inputArtifactIds: input.inputArtifactIds,
                  outputArtifactIds: [],
                  message: input.finalMessage,
                }),
                error: input.cancelled
                  ? undefined
                  : {
                      message: input.finalMessage,
                      code: "image_generation_failed",
                      at: input.completedAt,
                    },
              },
            }
          : currentNode
      ),
    diagnostic: {
      runId: input.runId,
      targetNodeId: input.targetNodeId,
      inputArtifactCount: input.inputArtifactIds.length,
      cancelled: input.cancelled,
    },
  };
}

export function buildImageGenerationCommandRunningStatePatch(
  input: ImageGenerationCommandRunningStatePatchInput
): ImageGenerationCommandRunningStatePatchResult {
  const runningStateBuilderAdapter = requireRunningStateBuilderAdapter(input.adapters.runningStateBuilderAdapter);

  return {
    patchNodes: (nodes) =>
      nodes.map((currentNode) =>
        currentNode.id === input.targetNodeId && currentNode.data.kind === "image"
          ? {
              ...currentNode,
              data: {
                ...currentNode.data,
                status: "running",
                runningStartedAt: input.startedAt,
                canCancelGeneration: true,
                history: runningStateBuilderAdapter.upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                  id: input.runId,
                  status: "running",
                  startedAt: input.startedAt,
                  inputArtifactIds: input.inputArtifactIds,
                  outputArtifactIds: [],
                  message: input.runningHistoryMessage,
                }),
                error: undefined,
              },
            }
          : currentNode
      ),
    diagnostic: {
      runId: input.runId,
      targetNodeId: input.targetNodeId,
      inputArtifactCount: input.inputArtifactIds.length,
    },
  };
}

export function buildImageGenerationCommandSuccessOperation(
  input: ImageGenerationCommandSuccessOperationInput
): ImageGenerationCommandSuccessOperationResult {
  const successOperationBuilderAdapter = requireSuccessOperationBuilderAdapter(
    input.adapters.successOperationBuilderAdapter
  );
  const operation = successOperationBuilderAdapter.buildSuccessOperation({
    beforeSnapshot: input.beforeSnapshot,
    currentSnapshot: input.currentSnapshot,
    targetNode: input.targetNode,
    imageParams: input.imageParams,
    prompt: input.prompt,
    runId: input.runId,
    historyStartedAt: input.historyStartedAt,
    completedAt: input.completedAt,
    inputArtifactIds: input.inputArtifactIds,
    successPayload: input.successPayload,
    createSnapshot: successOperationBuilderAdapter.createSnapshot,
    upsertNodeArtifact: successOperationBuilderAdapter.upsertNodeArtifact,
    upsertNodeHistoryEntry: successOperationBuilderAdapter.upsertNodeHistoryEntry,
    updateNodeOutputArtifacts: successOperationBuilderAdapter.updateNodeOutputArtifacts,
  });

  return {
    operation,
    diagnostic: {
      runId: input.runId,
      targetNodeId: input.targetNode.id,
      artifactCount: operation.artifactIds.length,
      generatedImageCount: operation.generatedImageCount,
      targetAvailable: operation.targetAvailable,
    },
  };
}

export async function executeImageGenerationCommand(
  input: ImageGenerationCommandExecutionInput
): Promise<ImageGenerationCommandExecutionResult> {
  const modelImageAdapter = requireModelImageAdapter(input.adapters.modelImageAdapter);
  const requestImageGeneration = input.adapters.apiAdapter?.requestImageGeneration ?? requestImageGenerationWithFetch;
  const resultAssetAdapter = requireResultAssetAdapter(input.adapters.resultAssetAdapter);
  const successPayloadBuilderAdapter = requireSuccessPayloadBuilderAdapter(input.adapters.successPayloadBuilderAdapter);

  const modelImageUrls = await Promise.all(input.referenceImageUrls.map((url) => modelImageAdapter.resolveModelImageUrl(url)));
  input.onModelImagesResolved?.(modelImageUrls);

  const response = await requestImageGeneration(
    {
      prompt: input.prompt,
      ratio: input.ratio,
      resolution: input.resolution,
      quality: input.quality,
      count: input.count,
      imageUrls: modelImageUrls,
      model: input.model,
      providerId: input.providerId,
      modelConfigId: input.modelConfigId,
    },
    { signal: input.abortSignal }
  );
  input.throwIfCancelled?.();
  input.onApiResponse?.({
    ok: response.ok,
    imagesCount: response.payload.images?.length ?? 0,
    hasFirstImage: Boolean(response.payload.images?.[0]?.url),
    error: response.payload.error,
  });

  if (!response.ok) {
    throw new Error(typeof response.payload.error === "string" ? response.payload.error : "图片生成失败");
  }

  const generatedImageUrls = normalizeGeneratedImageUrls(response.payload);
  const generatedImageUrl = generatedImageUrls[0];
  if (!generatedImageUrl) {
    throw new Error("图片生成接口没有返回可用图片。");
  }

  const generatedAt = Date.now();
  const preparedResults = await Promise.all(
    generatedImageUrls.map(async (url, index): Promise<ImageGenerationOperationImageInput & { fallbackUsed: boolean }> => {
      const imageName =
        generatedImageUrls.length > 1 ? `generated-${generatedAt}-${index + 1}.png` : `generated-${generatedAt}.png`;
      const preparedAsset: PreparedRemoteImageResultAsset = await resultAssetAdapter.prepareRemoteResultAsset({
        imageUrl: url,
        imageName,
        readImageDimensions: resultAssetAdapter.readImageDimensions,
        trackAssetObjectUrl: resultAssetAdapter.trackAssetObjectUrl,
      });

      return {
        sourceUrl: url,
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
        artifactCreatedAt: new Date().toISOString(),
        fallbackUsed: preparedAsset.fallbackUsed,
      };
    })
  );
  input.throwIfCancelled?.();

  const successPayload = successPayloadBuilderAdapter.buildSuccessPayload({
    activeCanvasId: input.activeCanvasId,
    targetNode: input.targetNode,
    imageParams: input.imageParams,
    prompt: input.prompt,
    runId: input.runId,
    generatedAt,
    historySource: input.historySource,
    historyParams: input.historyParams,
    results: preparedResults,
  });

  return {
    successPayload,
    diagnostic: {
      runId: input.runId,
      targetNodeId: input.targetNode.id,
      modelImageCount: modelImageUrls.length,
      requestedCount: input.count,
      generatedImageCount: successPayload.generatedImageCount,
      storageFallbackCount: preparedResults.filter((result) => result.fallbackUsed).length,
    },
  };
}
