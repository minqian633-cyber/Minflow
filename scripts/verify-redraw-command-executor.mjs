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

const executorSource = read("src/components/workflow/redraw/redraw-command-executor.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunSource = read("src/components/workflow/redraw/redraw-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");

for (const typeName of ["CanvasCommand", "RedrawImageCanvasCommand", "CanvasCommandDiagnosticUrlKind"]) {
  assertIncludes(commandTypesSource, typeName, `command type dependency ${typeName}`);
  assertIncludes(executorSource, typeName, `executor command dependency ${typeName}`);
}

for (const executorExport of [
  "executeRedrawCommandPilot",
  "executeRedrawCommandDryRunIntegration",
  "RedrawCommandExecutorInput",
  "RedrawCommandExecutorResult",
  "RedrawCommandExecutorDiagnostic",
  "RedrawCommandExecutorPlannedOperation",
  "RedrawCommandPlannedSideEffects",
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
  "fetch(",
  "resolveModelImageUrl",
  "prepareRemoteImageResultAsset",
  "buildImageRedrawRunningOperation",
  "buildImageRedrawSuccessOperation",
  "buildImageRedrawFailurePatch",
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
  "/api/",
]) {
  assertNotIncludes(executorSource, sideEffectNeedle, "redraw command executor pilot purity");
}

for (const leakNeedle of [
  "rawUrl",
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
  assertNotIncludes(executorSource, leakNeedle, "redraw command executor diagnostic safety");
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
assert(!workflowCanvasSource.includes("executeRedrawCommand({"), "WorkflowCanvas must not call real redraw executor in Phase 6-2");

for (const realExecutionNeedle of [
  'fetch("/api/ai/image"',
  "buildImageRedrawRunningOperation({",
  "buildImageRedrawSuccessOperation({",
  "buildImageRedrawFailurePatch({",
  "historyService",
  "applyCanvasStateChange(successOperation.historyLabel",
]) {
  assertIncludes(workflowCanvasSource, realExecutionNeedle, `WorkflowCanvas should still own real redraw execution before Phase 6-3: ${realExecutionNeedle}`);
}

console.log("redraw command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("planned side effects: ok");
console.log("executor pilot purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas production path unchanged: ok");
