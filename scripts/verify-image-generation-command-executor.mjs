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

const executorSource = read("src/components/workflow/generation/image-generation-command-executor.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunSource = read("src/components/workflow/generation/image-generation-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");

for (const typeName of ["CanvasCommand", "GenerateImageCanvasCommand"]) {
  assertIncludes(commandTypesSource, typeName, `command type dependency ${typeName}`);
  assertIncludes(executorSource, typeName, `executor command dependency ${typeName}`);
}

for (const executorExport of [
  "executeImageGenerationCommandPilot",
  "executeImageGenerationCommand",
  "buildImageGenerationCommandFailureStatePatch",
  "buildImageGenerationCommandRunningStatePatch",
  "buildImageGenerationCommandSuccessOperation",
  "executeImageGenerationCommandDryRunIntegration",
  "ImageGenerationCommandExecutorInput",
  "ImageGenerationCommandExecutorResult",
  "ImageGenerationCommandExecutorDiagnostic",
  "ImageGenerationCommandExecutorPlannedOperation",
  "ImageGenerationCommandPlannedSideEffects",
  "ImageGenerationCommandExecutionInput",
  "ImageGenerationCommandExecutionResult",
  "ImageGenerationCommandExecutionDiagnostic",
  "ImageGenerationCommandFailureStatePatchInput",
  "ImageGenerationCommandFailureStatePatchResult",
  "ImageGenerationCommandFailureStatePatchDiagnostic",
  "ImageGenerationCommandRunningStatePatchInput",
  "ImageGenerationCommandRunningStatePatchResult",
  "ImageGenerationCommandRunningStatePatchDiagnostic",
  "ImageGenerationCommandSuccessOperationInput",
  "ImageGenerationCommandSuccessOperationResult",
  "ImageGenerationCommandSuccessOperationDiagnostic",
]) {
  assertIncludes(executorSource, executorExport, `image generation command executor export ${executorExport}`);
}

for (const adapterType of [
  "ImageGenerationModelImageAdapter",
  "ImageGenerationApiAdapter",
  "ImageGenerationResultAssetAdapter",
  "ImageGenerationSuccessPayloadBuilderAdapter",
  "ImageGenerationRunningStateBuilderAdapter",
  "ImageGenerationFailureStateBuilderAdapter",
  "ImageGenerationSuccessOperationBuilderAdapter",
  "ImageGenerationExecutorClockAdapter",
  "ImageGenerationExecutorIdAdapter",
  "ImageGenerationCommandExecutorAdapters",
  "ImageGenerationExecutorAdapterDiagnostic",
]) {
  assertIncludes(executorSource, adapterType, `image generation executor adapter type ${adapterType}`);
}

for (const plannedField of [
  "wouldPatchRunningState",
  "wouldWriteRunningHistory",
  "wouldResolveModelImages",
  "wouldRequestImageGeneration",
  "wouldPrepareResultAssets",
  "wouldBuildSuccessPayload",
  "wouldBuildSuccessOperation",
  "wouldApplyCanvasStateChange",
  "wouldWriteSuccessHistory",
  "wouldPatchFailureState",
  "wouldSupportCancellation",
]) {
  assertIncludes(executorSource, plannedField, `planned side effect field ${plannedField}`);
}

for (const plannedOperationField of [
  "wouldReturnSuccessOperationForCallerCommit",
  "wouldRequireCallerRunningCanvasPatch",
  "wouldRequireCallerRunningHistoryWrite",
  "wouldRequireCallerSuccessCanvasCommit",
  "wouldRequireCallerSuccessHistoryWrite",
  "wouldRequireCallerFailurePatch",
  "wouldRequireCallerNotice",
  "wouldRequireCallerCancellationGuard",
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
  assertNotIncludes(executorSource, sideEffectNeedle, "image generation command executor caller-boundary purity");
}

for (const realExecutionNeedle of [
  'fetch("/api/ai/image"',
  "resolveModelImageUrl",
  "prepareRemoteImageResultAsset",
  "buildImageGenerationSuccessPayload",
  "buildImageGenerationCommandRunningStatePatch",
  "requireRunningStateBuilderAdapter",
  "buildImageGenerationCommandFailureStatePatch",
  "requireFailureStateBuilderAdapter",
  "buildImageGenerationSuccessOperation",
  "requireSuccessOperationBuilderAdapter",
  "requestImageGenerationWithFetch",
  "normalizeGeneratedImageUrls",
]) {
  assertIncludes(executorSource, realExecutionNeedle, `image generation executor should own real execution detail ${realExecutionNeedle}`);
}

const pilotDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandExecutorDiagnostic",
  "export type ImageGenerationCommandExecutorResult",
  "image generation executor diagnostic type"
);
const executionDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandExecutionDiagnostic",
  "export type ImageGenerationCommandExecutionResult",
  "image generation execution diagnostic type"
);
const runningPatchDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandRunningStatePatchDiagnostic",
  "export type ImageGenerationCommandRunningStatePatchResult",
  "image generation running state patch diagnostic type"
);
const failurePatchDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandFailureStatePatchDiagnostic",
  "export type ImageGenerationCommandFailureStatePatchResult",
  "image generation failure state patch diagnostic type"
);
const successOperationDiagnosticTypeSource = getBetween(
  executorSource,
  "export type ImageGenerationCommandSuccessOperationDiagnostic",
  "export type ImageGenerationCommandSuccessOperationResult",
  "image generation success operation diagnostic type"
);
const diagnosticSafetySource = `${pilotDiagnosticTypeSource}\n${executionDiagnosticTypeSource}\n${runningPatchDiagnosticTypeSource}\n${failurePatchDiagnosticTypeSource}\n${successOperationDiagnosticTypeSource}`;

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
  "promptPreview",
  "fullPrompt",
  "requestPayload",
  "historyPayload",
  "afterSnapshot",
]) {
  assertNotIncludes(diagnosticSafetySource, leakNeedle, "image generation command executor diagnostic safety");
}

for (const allowedDiagnosticField of [
  "promptPresent",
  "promptLength",
  "generationMode",
  "requestedCount",
  "referencedImageCount",
  "inputArtifactCount",
  "outputPlacementIntent",
  "successHistoryLabel",
  "selectionIntent",
]) {
  assertIncludes(executorSource, allowedDiagnosticField, `safe image generation diagnostic field ${allowedDiagnosticField}`);
}

assertIncludes(dryRunSource, "planImageGenerationCommandDryRun", "Phase 7-1 dry-run should remain in place");
assert(!workflowCanvasSource.includes("executeImageGenerationCommandPilot"), "WorkflowCanvas must not call image generation executor pilot");
assert(
  !workflowCanvasSource.includes("executeImageGenerationCommandDryRunIntegration"),
  "WorkflowCanvas must not call image generation dry-run integration"
);
assertIncludes(workflowCanvasSource, "buildImageGenerationCommandSuccessOperation", "WorkflowCanvas should import image generation success operation wrapper");
assertIncludes(workflowCanvasSource, "buildImageGenerationCommandRunningStatePatch", "WorkflowCanvas should import image generation running patch wrapper");
assertIncludes(workflowCanvasSource, "buildImageGenerationCommandFailureStatePatch", "WorkflowCanvas should import image generation failure patch wrapper");
assertIncludes(workflowCanvasSource, "executeImageGenerationCommand", "WorkflowCanvas should import real image generation executor");
assertNotIncludes(
  workflowCanvasSource,
  'from "./generation/image-generation-operation"',
  "WorkflowCanvas should not import image generation operation directly"
);

const generationStart = workflowCanvasSource.indexOf("const runImageGeneration = useCallback(");
const generationEnd = workflowCanvasSource.indexOf("const handleNodeImageRedrawExit = (event: Event) => {", generationStart);
assert(generationStart > 0 && generationEnd > generationStart, "workflow canvas should have an isolated runImageGeneration implementation");
const runImageGenerationSource = workflowCanvasSource.slice(generationStart, generationEnd);
const runningPatchStart = runImageGenerationSource.indexOf("imageGenerationControllersRef.current.set");
const runningPatchEnd = runImageGenerationSource.indexOf("const historySource = resolvedImageUrls.length", runningPatchStart);
assert(runningPatchStart > 0 && runningPatchEnd > runningPatchStart, "runImageGeneration should have an isolated running patch section");
const runningPatchSource = runImageGenerationSource.slice(runningPatchStart, runningPatchEnd);
const failurePatchStart = runImageGenerationSource.indexOf("const { patchNodes: patchFailureNodes }");
const failurePatchEnd = runImageGenerationSource.indexOf("showNotice(finalMessageSafe)", failurePatchStart);
assert(failurePatchStart > 0 && failurePatchEnd > failurePatchStart, "runImageGeneration should have an isolated failure patch section");
const failurePatchSource = runImageGenerationSource.slice(failurePatchStart, failurePatchEnd);

assertIncludes(runImageGenerationSource, "await executeImageGenerationCommand({", "WorkflowCanvas should delegate image generation payload execution");
assertIncludes(runImageGenerationSource, "historyService.createHistoryItem", "WorkflowCanvas should keep history writes");
assertIncludes(
  runningPatchSource,
  "buildImageGenerationCommandRunningStatePatch({",
  "WorkflowCanvas should delegate running patch construction"
);
assertIncludes(runningPatchSource, "setNodes(patchRunningNodes)", "WorkflowCanvas should still apply running patch");
assertNotIncludes(runningPatchSource, "current.map((currentNode)", "WorkflowCanvas should not build running patch inline");
assertNotIncludes(runningPatchSource, 'status: "running"', "WorkflowCanvas should not own running node status patch");
assertIncludes(
  failurePatchSource,
  "buildImageGenerationCommandFailureStatePatch({",
  "WorkflowCanvas should delegate failure patch construction"
);
assertIncludes(failurePatchSource, "setNodes(patchFailureNodes)", "WorkflowCanvas should still apply failure patch");
assertNotIncludes(failurePatchSource, "current.map((currentNode)", "WorkflowCanvas should not build failure patch inline");
assertNotIncludes(failurePatchSource, 'status: cancelled ?', "WorkflowCanvas should not own failure node status patch");
assertNotIncludes(failurePatchSource, "error: cancelled", "WorkflowCanvas should not own failure node error patch");
assertIncludes(
  runImageGenerationSource,
  "buildImageGenerationCommandSuccessOperation({",
  "WorkflowCanvas should delegate success operation construction"
);
assertNotIncludes(
  runImageGenerationSource,
  "buildImageGenerationSuccessOperation({",
  "WorkflowCanvas should not build image generation success operation directly"
);
assertIncludes(runImageGenerationSource, "applyCanvasStateChange(operation.historyLabel", "WorkflowCanvas should keep canvas commit");
assertIncludes(runImageGenerationSource, "showNotice(operation.noticeMessage)", "WorkflowCanvas should keep success notice");
assertIncludes(runImageGenerationSource, "throwIfGenerationCancelled", "WorkflowCanvas should keep cancellation guard wiring");

for (const movedNeedle of [
  'fetch("/api/ai/image"',
  "prepareRemoteImageResultAsset",
  "buildImageGenerationSuccessPayload({",
  "const payload =",
  "generatedImageUrls",
  "ImageGenerationOperationImageInput",
]) {
  assertNotIncludes(runImageGenerationSource, movedNeedle, `WorkflowCanvas should move image generation executor work ${movedNeedle}`);
}

for (const callerOwnedNeedle of [
  "setNodes(patchRunningNodes)",
  "setNodes(patchFailureNodes)",
  "buildImageGenerationCommandSuccessOperation({",
  "historyService",
  "applyCanvasStateChange(operation.historyLabel",
]) {
  assertIncludes(
    runImageGenerationSource,
    callerOwnedNeedle,
    `WorkflowCanvas should still own image generation caller boundary ${callerOwnedNeedle}`
  );
}

console.log("image generation command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("planned side effects: ok");
console.log("executor owns image generation payload execution detail: ok");
console.log("caller-boundary purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas minimal image generation integration: ok");
