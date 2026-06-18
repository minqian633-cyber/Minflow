import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include: ${needle}`);
}

function getBetween(source, startNeedle, endNeedle, label) {
  const start = source.indexOf(startNeedle);
  assert(start >= 0, `${label} start is missing: ${startNeedle}`);
  const end = source.indexOf(endNeedle, start + startNeedle.length);
  assert(end > start, `${label} end is missing: ${endNeedle}`);
  return source.slice(start, end);
}

const executorSource = read("src/components/workflow/redraw/redraw-command-executor.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunSource = read("src/components/workflow/redraw/redraw-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const redrawRunnerSource = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");

for (const typeName of ["CanvasCommand", "RedrawImageCanvasCommand", "CanvasCommandDiagnosticUrlKind"]) {
  assertIncludes(commandTypesSource, typeName, `command type dependency ${typeName}`);
  assertIncludes(executorSource, typeName, `executor command dependency ${typeName}`);
}

for (const executorExport of [
  "executeRedrawCommandPilot",
  "executeRedrawCommand",
  "buildRedrawCommandRunOptions",
  "buildRedrawCommandRequestParams",
  "buildRedrawCommandRunningOperation",
  "buildRedrawCommandFailurePatch",
  "buildRedrawCommandFailureHistoryPatch",
  "buildRedrawCommandSuccessHistoryWriteRequests",
  "executeRedrawCommandDryRunIntegration",
  "RedrawCommandExecutorInput",
  "RedrawCommandExecutorResult",
  "RedrawCommandExecutorDiagnostic",
  "RedrawCommandExecutorPlannedOperation",
  "RedrawCommandPlannedSideEffects",
  "RedrawCommandExecutionInput",
  "RedrawCommandExecutionResult",
  "RedrawCommandExecutionDiagnostic",
  "RedrawCommandImageMultiplier",
  "RedrawCommandRunOptions",
  "RedrawCommandRunOptionsInput",
  "RedrawCommandRunOptionsResult",
  "RedrawCommandRunOptionsDiagnostic",
  "RedrawCommandResultNodePosition",
  "RedrawCommandResultNodePositionInput",
  "RedrawCommandResultNodePositionResult",
  "RedrawCommandResultNodePositionDiagnostic",
  "RedrawCommandRequestParams",
  "RedrawCommandRequestParamsInput",
  "RedrawCommandRequestParamsResult",
  "RedrawCommandRequestParamsDiagnostic",
  "RedrawCommandRunningOperationInput",
  "RedrawCommandRunningOperationResult",
  "RedrawCommandRunningOperationDiagnostic",
  "RedrawCommandFailurePatchInput",
  "RedrawCommandFailurePatchResult",
  "RedrawCommandFailurePatchDiagnostic",
  "RedrawCommandFailureHistoryPatchInput",
  "RedrawCommandFailureHistoryPatchResult",
  "RedrawCommandFailureHistoryPatchDiagnostic",
  "RedrawCommandSuccessHistoryWriteRequestsInput",
  "RedrawCommandSuccessHistoryWriteRequestsResult",
  "RedrawCommandSuccessHistoryWriteRequestsDiagnostic",
]) {
  assertIncludes(executorSource, executorExport, `redraw command executor export ${executorExport}`);
}

for (const adapterType of [
  "RedrawModelImageAdapter",
  "RedrawApiAdapter",
  "RedrawResultAssetAdapter",
  "RedrawRunningOperationBuilderAdapter",
  "RedrawSuccessOperationBuilderAdapter",
  "RedrawFailurePatchBuilderAdapter",
  "RedrawExecutorClockAdapter",
  "RedrawExecutorIdAdapter",
  "RedrawExecutorPositionAdapter",
  "RedrawCommandExecutorAdapters",
  "RedrawExecutorAdapterDiagnostic",
]) {
  assertIncludes(executorSource, adapterType, `redraw executor adapter type ${adapterType}`);
}

for (const plannedField of [
  "wouldResolveSourceImage",
  "wouldBuildRunningOperation",
  "wouldPatchCanvasRunningState",
  "wouldWriteRunningHistory",
  "wouldResolveModelImage",
  "wouldResolvePixelLockSource",
  "wouldRequestRedraw",
  "wouldPrepareResultAssets",
  "wouldBuildSuccessOperation",
  "wouldApplyCanvasStateChange",
  "wouldWriteSuccessHistory",
  "wouldBuildFailurePatch",
  "wouldRestoreOverlayOnFailure",
]) {
  assertIncludes(executorSource, plannedField, `planned side effect field ${plannedField}`);
}

for (const plannedOperationField of [
  "wouldReturnRunningOperationForCallerPatch",
  "wouldReturnSuccessOperationForCallerCommit",
  "wouldRequireCallerRunningCanvasPatch",
  "wouldRequireCallerRunningHistoryWrite",
  "wouldRequireCallerSuccessCanvasCommit",
  "wouldRequireCallerSuccessHistoryWrite",
  "wouldRequireCallerNotice",
  "wouldRequireCallerOverlayCompletion",
]) {
  assertIncludes(executorSource, plannedOperationField, `planned operation field ${plannedOperationField}`);
}

for (const sideEffectNeedle of [
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
  "setState",
  "setNodes",
  "setEdges",
  "document.",
  "window.",
  "localStorage",
  "indexedDB",
  "useWorkflowAgent",
  "workflow-agent",
  "Agent",
  "toolCall",
]) {
  assertNotIncludes(executorSource, sideEffectNeedle, "redraw command executor caller-boundary purity");
}

for (const realExecutionNeedle of [
  'editMode: "inpaint"',
  "resolveModelImageUrl",
  "resolvePixelLockSourceImageUrl",
  "prepareRemoteImageResultAsset",
  "buildImageRedrawRunningOperation",
  "buildImageRedrawSuccessOperation",
  "buildImageRedrawFailurePatch",
  "requireRunningOperationBuilderAdapter",
  "buildRedrawCommandRunOptions",
  "normalizeRedrawCommandProcessMode",
  "normalizeRedrawCommandMultiplier",
  "buildRedrawCommandResultNodePosition",
  "getRedrawCommandClampedResultWidth",
  "buildRedrawCommandRequestParams",
  "getRedrawCommandRatioForRequest",
  "getRedrawCommandCountForRequest",
  "createHistorySuccessWriteRequest",
  "buildRedrawCommandFailureHistoryPatch",
  "buildRedrawCommandSuccessHistoryWriteRequests",
  "requestRedrawWithAiImageBridge",
  "requestAiImageForWorkflow",
  "normalizeGeneratedImages",
  "requireFailurePatchBuilderAdapter",
  "preserveDimensions: true",
  "pixelLockSourceImageUrl",
]) {
  assertIncludes(executorSource, realExecutionNeedle, `redraw executor should own real execution detail ${realExecutionNeedle}`);
}

const diagnosticTypeSource = getBetween(
  executorSource,
  "export type RedrawCommandExecutorDiagnostic",
  "export type RedrawCommandExecutorResult",
  "redraw executor diagnostic type"
);
const executionDiagnosticTypeSource = getBetween(
  executorSource,
  "export type RedrawCommandExecutionDiagnostic",
  "export type RedrawCommandExecutionResult",
  "redraw execution diagnostic type"
);
const runOptionsDiagnosticTypeSource = getBetween(
  executorSource,
  "export type RedrawCommandRunOptionsDiagnostic",
  "export type RedrawCommandRunOptionsResult",
  "redraw run options diagnostic type"
);
const resultNodePositionDiagnosticTypeSource = getBetween(
  executorSource,
  "export type RedrawCommandResultNodePositionDiagnostic",
  "export type RedrawCommandResultNodePositionResult",
  "redraw result node position diagnostic type"
);
const requestParamsDiagnosticTypeSource = getBetween(
  executorSource,
  "export type RedrawCommandRequestParamsDiagnostic",
  "export type RedrawCommandRequestParamsResult",
  "redraw request params diagnostic type"
);
const successHistoryWriteRequestsDiagnosticTypeSource = getBetween(
  executorSource,
  "export type RedrawCommandSuccessHistoryWriteRequestsDiagnostic",
  "export type RedrawCommandSuccessHistoryWriteRequestsResult",
  "redraw success history write requests diagnostic type"
);
const failureHistoryPatchDiagnosticTypeSource = getBetween(
  executorSource,
  "export type RedrawCommandFailureHistoryPatchDiagnostic",
  "export type RedrawCommandFailureHistoryPatchResult",
  "redraw failure history patch diagnostic type"
);
const diagnosticSafetySource = [
  diagnosticTypeSource,
  executionDiagnosticTypeSource,
  runOptionsDiagnosticTypeSource,
  resultNodePositionDiagnosticTypeSource,
  requestParamsDiagnosticTypeSource,
  successHistoryWriteRequestsDiagnosticTypeSource,
  failureHistoryPatchDiagnosticTypeSource,
].join("\n");

for (const leakNeedle of [
  "rawUrl",
  "dataUrl",
  "base64",
  "Blob",
  "fullCommand",
  "fullNodeData",
  "sourceImageUrl:",
  "imageUrl:",
  "displayUrl",
  "objectUrl",
  "sourceUrl",
  "maskDataUrl",
  "historyPayload",
  "historyItemPayload",
  "afterSnapshot",
]) {
  assertNotIncludes(diagnosticSafetySource, leakNeedle, "redraw command executor diagnostic safety");
}

for (const allowedDiagnosticField of [
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageUrl",
  "mask",
  "processMode",
  "lockUnmaskedPixels",
  "requestedCount",
  "outputPlacementIntent",
  "successHistoryLabel",
  "selectionIntent",
]) {
  assertIncludes(executorSource, allowedDiagnosticField, `safe redraw diagnostic field ${allowedDiagnosticField}`);
}

assertIncludes(dryRunSource, "planRedrawCommandDryRun", "Phase 6-1 dry-run should remain in place");
assert(!workflowCanvasSource.includes("executeRedrawCommandPilot"), "WorkflowCanvas must not call redraw executor pilot");
assert(!workflowCanvasSource.includes("executeRedrawCommandDryRunIntegration"), "WorkflowCanvas must not call redraw dry-run integration");
assertIncludes(
  workflowCanvasSource,
  'import { useImageRedrawRunner } from "./canvas-operations/use-image-redraw-runner";',
  "WorkflowCanvas should import redraw runner hook"
);
assertIncludes(redrawRunnerSource, "export type ImageRedrawProcessMode", "redraw runner should own redraw process mode type");
assertIncludes(redrawRunnerSource, 'from "../redraw/redraw-command-executor"', "redraw runner should import real redraw executor");
assertNotIncludes(workflowCanvasSource, "executeRedrawCommand,", "WorkflowCanvas should not import real redraw executor");
assertNotIncludes(workflowCanvasSource, "await executeRedrawCommand({", "WorkflowCanvas should not call redraw executor directly");
assertNotIncludes(
  workflowCanvasSource,
  'from "./redraw/redraw-operation"',
  "WorkflowCanvas should not import redraw operation directly"
);
assertNotIncludes(
  workflowCanvasSource,
  'from "./canvas-history-requests"',
  "WorkflowCanvas should not import canvas history request helpers directly"
);

assertIncludes(
  workflowCanvasSource,
  "const { runImageRedraw } = useImageRedrawRunner({",
  "WorkflowCanvas should wire the redraw runner hook"
);
assertNotIncludes(workflowCanvasSource, "const runImageRedraw = useCallback(", "WorkflowCanvas should not keep local redraw runner");
const redrawStart = redrawRunnerSource.indexOf("const runImageRedraw = useCallback(");
const redrawEnd = redrawRunnerSource.indexOf("return { runImageRedraw };", redrawStart);
assert(redrawStart > 0 && redrawEnd > redrawStart, "redraw runner should have an isolated runImageRedraw implementation");
const runImageRedrawSource = redrawRunnerSource.slice(redrawStart, redrawEnd);

assertIncludes(runImageRedrawSource, "await executeRedrawCommand({", "WorkflowCanvas should delegate redraw success execution");
assertIncludes(runImageRedrawSource, "buildRedrawCommandRunOptions({", "WorkflowCanvas should delegate redraw run options construction");
assertIncludes(runImageRedrawSource, "buildRedrawCommandResultNodePosition({", "WorkflowCanvas should delegate redraw result position construction");
assertIncludes(runImageRedrawSource, "buildRedrawCommandRequestParams({", "WorkflowCanvas should delegate redraw request params construction");
assertIncludes(runImageRedrawSource, "buildRedrawCommandRunningOperation({", "WorkflowCanvas should delegate redraw running operation construction");
assertIncludes(runImageRedrawSource, "buildRedrawCommandFailurePatch({", "WorkflowCanvas should delegate redraw failure patch construction");
assertIncludes(
  runImageRedrawSource,
  "buildRedrawCommandFailureHistoryPatch({",
  "WorkflowCanvas should delegate redraw failure history patch construction"
);
assertIncludes(
  runImageRedrawSource,
  "buildRedrawCommandSuccessHistoryWriteRequests({",
  "WorkflowCanvas should delegate redraw success history request construction"
);
assertIncludes(runImageRedrawSource, "setNodes(runningNodes)", "WorkflowCanvas should keep running canvas patch");
assertIncludes(runImageRedrawSource, "setNodes((current) =>", "WorkflowCanvas should keep failure canvas patch");
assertIncludes(runImageRedrawSource, "historyService.createHistoryItem", "WorkflowCanvas should keep history writes");
assertIncludes(
  runImageRedrawSource,
  ".updateHistoryItem(primaryHistoryId, failureHistoryPatch)",
  "WorkflowCanvas should keep failure history write"
);
assertIncludes(runImageRedrawSource, "applyCanvasStateChange(successOperation.historyLabel", "WorkflowCanvas should keep canvas commit");
assertIncludes(runImageRedrawSource, "showNotice(successOperation.noticeMessage", "WorkflowCanvas should keep success notice");
assertIncludes(runImageRedrawSource, "setActiveRedrawNodeId", "WorkflowCanvas should keep overlay lifecycle");
assertIncludes(
  runImageRedrawSource,
  "model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model)",
  "WorkflowCanvas should keep provider-aware API settings model resolution"
);
assertIncludes(
  runImageRedrawSource,
  "modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model)",
  "WorkflowCanvas should keep provider-aware API settings model config resolution"
);
assertIncludes(runImageRedrawSource, "...requestParams", "WorkflowCanvas should pass executor-built redraw request params");
assertIncludes(runImageRedrawSource, "...runOptions", "WorkflowCanvas should pass executor-built redraw run options");
assertIncludes(runImageRedrawSource, "resultNodePosition,", "WorkflowCanvas should pass executor-built redraw result position");

for (const realExecutionNeedle of [
  'fetch("/api/ai/image"',
  "buildImageRedrawRunningOperation({",
  "buildImageRedrawSuccessOperation({",
  "buildImageRedrawFailurePatch({",
  "createHistorySuccessWriteRequest(",
  "successOperation.historyItemPayloads.map",
  ".updateHistoryItem(primaryHistoryId, {",
  "ratio: getImageRatioForRequest(imageParams)",
  "count: getImageCountForRequest(redrawMultiplier)",
  "input.prompt.trim()",
  "input.processMode === \"manual\"",
  "redrawProcessMode === \"auto\"",
  "redrawPixelLockMetadata",
  "normalizeRedrawImageMultiplier(",
  "resultNodePosition: getRedrawResultNodePosition(generationTargetNode, imageParams)",
  "prepareRemoteImageResultAsset",
  "const payload =",
  "seenGeneratedUrls",
  "RedrawOperationImageInput",
]) {
  assertNotIncludes(runImageRedrawSource, realExecutionNeedle, `WorkflowCanvas should move redraw executor work ${realExecutionNeedle}`);
}

console.log("redraw command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("planned side effects: ok");
console.log("executor owns real redraw execution detail: ok");
console.log("caller-boundary purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas minimal redraw runner integration: ok");
