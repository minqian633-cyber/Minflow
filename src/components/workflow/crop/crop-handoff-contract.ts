import type { CropImageCanvasCommand } from "../canvas-command-types";
import type { CropExportStorageDryRunResult } from "./crop-export-storage-contract";
import type { CropSourceImageResolverDryRunResult } from "./crop-source-image-resolver";

export type CropBuilderHandoffContract = {
  wouldBuildResultNode: boolean;
  wouldBuildCropEdge: boolean;
  wouldCreateAfterSnapshot: boolean;
  wouldCreateMediaHistoryPayload: boolean;
  wouldUseCreateImageNodeCallback: boolean;
  wouldUseAddCropEdgeCallback: boolean;
  wouldUseEnsureReferenceForCropEdgeCallback: boolean;
  wouldUseCreateSnapshotCallback: boolean;
  requiresCropAssetId: boolean;
  requiresRuntimeDisplayUrl: boolean;
  requiresImageName: boolean;
  requiresResultNodePosition: boolean;
  requiresSourceMetadataSummary: boolean;
};

export type CropHistoryHandoffContract = {
  wouldApplyCanvasStateChange: boolean;
  wouldCommitCanvasUndoSnapshot: boolean;
  wouldWriteMediaHistoryItem: boolean;
  mediaHistoryFailureShouldDegradeOnly: true;
  undoRedoDependsOnBeforeSnapshot: true;
  undoRedoDependsOnAfterSnapshot: true;
};

export type CropSelectionHandoffContract = {
  wouldSelectResultNode: boolean;
  selectionShouldBeEncodedInAfterSnapshot: true;
  shouldNotMutateSelectionDirectlyInContract: true;
};

export type CropNoticeHandoffContract = {
  successNoticeIntent: "crop-success";
  mediaHistoryFailureNoticeIntent: "crop-media-history-write-failure";
  mainFailureNoticeHandledByCaller: true;
  shouldNotCallShowNoticeInContract: true;
};

export type CropHandoffRequirements = {
  needsBuilderExecutionArtifacts: boolean;
  needsBeforeSnapshot: boolean;
  needsAfterSnapshot: boolean;
  needsCanvasStateCommitLayer: boolean;
  needsHistoryService: boolean;
  needsNoticeLayer: boolean;
  needsOverlaySubmitCompletionLayer: boolean;
  canProceedWithoutSideEffects: false;
};

export type CropHandoffDiagnostic = {
  commandId: string;
  commandType: CropImageCanvasCommand["type"] | "unknown";
  sourceNodeId: string;
  outputWidth: number;
  outputHeight: number;
  resolverValid?: boolean;
  exportStorageContractValid?: boolean;
  hasPlannedBuilderHandoff: boolean;
  hasPlannedHistoryHandoff: boolean;
  hasPlannedSelectionHandoff: boolean;
  hasPlannedNoticeHandoff: boolean;
  warnings: string[];
};

export type CropHandoffDryRunResult = {
  valid: boolean;
  plannedBuilderHandoff: CropBuilderHandoffContract;
  plannedHistoryHandoff: CropHistoryHandoffContract;
  plannedSelectionHandoff: CropSelectionHandoffContract;
  plannedNoticeHandoff: CropNoticeHandoffContract;
  requirements: CropHandoffRequirements;
  diagnostic: CropHandoffDiagnostic;
  warnings: string[];
};

function toFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function toPositiveInteger(value: unknown): number {
  return Math.max(0, Math.round(toFiniteNumber(value)));
}

function createRequirements(): CropHandoffRequirements {
  return {
    needsBuilderExecutionArtifacts: true,
    needsBeforeSnapshot: true,
    needsAfterSnapshot: true,
    needsCanvasStateCommitLayer: true,
    needsHistoryService: true,
    needsNoticeLayer: true,
    needsOverlaySubmitCompletionLayer: true,
    canProceedWithoutSideEffects: false,
  };
}

function createBuilderHandoffPlan(canPlanHandoff: boolean): CropBuilderHandoffContract {
  return {
    wouldBuildResultNode: canPlanHandoff,
    wouldBuildCropEdge: canPlanHandoff,
    wouldCreateAfterSnapshot: canPlanHandoff,
    wouldCreateMediaHistoryPayload: canPlanHandoff,
    wouldUseCreateImageNodeCallback: canPlanHandoff,
    wouldUseAddCropEdgeCallback: canPlanHandoff,
    wouldUseEnsureReferenceForCropEdgeCallback: canPlanHandoff,
    wouldUseCreateSnapshotCallback: canPlanHandoff,
    requiresCropAssetId: true,
    requiresRuntimeDisplayUrl: true,
    requiresImageName: true,
    requiresResultNodePosition: true,
    requiresSourceMetadataSummary: true,
  };
}

function createHistoryHandoffPlan(canPlanHandoff: boolean): CropHistoryHandoffContract {
  return {
    wouldApplyCanvasStateChange: canPlanHandoff,
    wouldCommitCanvasUndoSnapshot: canPlanHandoff,
    wouldWriteMediaHistoryItem: canPlanHandoff,
    mediaHistoryFailureShouldDegradeOnly: true,
    undoRedoDependsOnBeforeSnapshot: true,
    undoRedoDependsOnAfterSnapshot: true,
  };
}

function createSelectionHandoffPlan(canPlanHandoff: boolean, selectionIntent: unknown): CropSelectionHandoffContract {
  return {
    wouldSelectResultNode: canPlanHandoff && selectionIntent === "select-result-node",
    selectionShouldBeEncodedInAfterSnapshot: true,
    shouldNotMutateSelectionDirectlyInContract: true,
  };
}

function createNoticeHandoffPlan(): CropNoticeHandoffContract {
  return {
    successNoticeIntent: "crop-success",
    mediaHistoryFailureNoticeIntent: "crop-media-history-write-failure",
    mainFailureNoticeHandledByCaller: true,
    shouldNotCallShowNoticeInContract: true,
  };
}

function createInvalidResult(warnings: string[]): CropHandoffDryRunResult {
  const plannedBuilderHandoff = createBuilderHandoffPlan(false);
  const plannedHistoryHandoff = createHistoryHandoffPlan(false);
  const plannedSelectionHandoff = createSelectionHandoffPlan(false, null);
  const plannedNoticeHandoff = createNoticeHandoffPlan();
  const diagnostic: CropHandoffDiagnostic = {
    commandId: "",
    commandType: "unknown",
    sourceNodeId: "",
    outputWidth: 0,
    outputHeight: 0,
    hasPlannedBuilderHandoff: false,
    hasPlannedHistoryHandoff: false,
    hasPlannedSelectionHandoff: false,
    hasPlannedNoticeHandoff: true,
    warnings,
  };

  return {
    valid: false,
    plannedBuilderHandoff,
    plannedHistoryHandoff,
    plannedSelectionHandoff,
    plannedNoticeHandoff,
    requirements: createRequirements(),
    diagnostic,
    warnings,
  };
}

export function planCropHandoffDryRun(
  command: CropImageCanvasCommand | null | undefined,
  resolverResult?: CropSourceImageResolverDryRunResult | null,
  exportStorageResult?: CropExportStorageDryRunResult | null
): CropHandoffDryRunResult {
  if (!command) return createInvalidResult(["missing-command"]);

  const warnings: string[] = [];
  const commandType = command.type === "crop-image" ? command.type : "unknown";
  const commandId = command.commandId ?? "";
  const sourceNodeId = command.sourceNodeId ?? "";
  const outputWidth = toPositiveInteger(exportStorageResult?.diagnostic.outputWidth || command.cropPixelRect?.width);
  const outputHeight = toPositiveInteger(exportStorageResult?.diagnostic.outputHeight || command.cropPixelRect?.height);
  const resolverValid = resolverResult?.valid;
  const exportStorageContractValid = exportStorageResult?.valid;
  const hasImageNameIntent = typeof command.output?.imageName === "string" && command.output.imageName.length > 0;
  const selectionIntent = command.selection?.after;

  if (commandType === "unknown") warnings.push("unsupported-command-type");
  if (!commandId) warnings.push("missing-command-id");
  if (!sourceNodeId) warnings.push("missing-source-node-id");
  if (outputWidth <= 0 || outputHeight <= 0) warnings.push("invalid-output-size");
  if (!hasImageNameIntent) warnings.push("missing-image-name-intent");
  if (selectionIntent !== "select-result-node") warnings.push("unsupported-selection-intent");
  if (resolverResult && !resolverResult.valid) warnings.push("resolver-dry-run-invalid");
  if (exportStorageResult && !exportStorageResult.valid) warnings.push("export-storage-dry-run-invalid");

  const canPlanHandoff = warnings.length === 0;
  const plannedBuilderHandoff = createBuilderHandoffPlan(canPlanHandoff);
  const plannedHistoryHandoff = createHistoryHandoffPlan(canPlanHandoff);
  const plannedSelectionHandoff = createSelectionHandoffPlan(canPlanHandoff, selectionIntent);
  const plannedNoticeHandoff = createNoticeHandoffPlan();
  const diagnostic: CropHandoffDiagnostic = {
    commandId,
    commandType,
    sourceNodeId,
    outputWidth,
    outputHeight,
    resolverValid,
    exportStorageContractValid,
    hasPlannedBuilderHandoff: plannedBuilderHandoff.wouldBuildResultNode,
    hasPlannedHistoryHandoff: plannedHistoryHandoff.wouldApplyCanvasStateChange,
    hasPlannedSelectionHandoff: plannedSelectionHandoff.wouldSelectResultNode,
    hasPlannedNoticeHandoff: true,
    warnings,
  };

  return {
    valid: canPlanHandoff,
    plannedBuilderHandoff,
    plannedHistoryHandoff,
    plannedSelectionHandoff,
    plannedNoticeHandoff,
    requirements: createRequirements(),
    diagnostic,
    warnings,
  };
}
