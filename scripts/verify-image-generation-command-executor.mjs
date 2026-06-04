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
  "executeImageGenerationCommandDryRunIntegration",
  "ImageGenerationCommandExecutorInput",
  "ImageGenerationCommandExecutorResult",
  "ImageGenerationCommandExecutorDiagnostic",
  "ImageGenerationCommandExecutorPlannedOperation",
  "ImageGenerationCommandPlannedSideEffects",
]) {
  assertIncludes(executorSource, executorExport, `image generation command executor export ${executorExport}`);
}

for (const adapterType of [
  "ImageGenerationModelImageAdapter",
  "ImageGenerationApiAdapter",
  "ImageGenerationResultAssetAdapter",
  "ImageGenerationSuccessPayloadBuilderAdapter",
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
  "fetch(",
  "resolveModelImageUrl",
  "prepareRemoteImageResultAsset",
  "buildImageGenerationSuccessPayload",
  "buildImageGenerationSuccessOperation",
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
  assertNotIncludes(executorSource, sideEffectNeedle, "image generation command executor pilot purity");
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
  "promptPreview",
  "fullPrompt",
  "requestPayload",
  "historyPayload",
  "afterSnapshot",
]) {
  assertNotIncludes(executorSource, leakNeedle, "image generation command executor diagnostic safety");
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
assert(!workflowCanvasSource.includes("executeImageGenerationCommand({"), "WorkflowCanvas must not call real image generation executor in Phase 7-2");

const generationStart = workflowCanvasSource.indexOf("const runImageGeneration = useCallback(");
const generationEnd = workflowCanvasSource.indexOf("const handleNodeImageRedrawExit = (event: Event) => {", generationStart);
assert(generationStart > 0 && generationEnd > generationStart, "workflow canvas should have an isolated runImageGeneration implementation");
const runImageGenerationSource = workflowCanvasSource.slice(generationStart, generationEnd);

for (const realExecutionNeedle of [
  'fetch("/api/ai/image"',
  "prepareRemoteImageResultAsset",
  "buildImageGenerationSuccessPayload({",
  "buildImageGenerationSuccessOperation({",
  "historyService",
  "applyCanvasStateChange(operation.historyLabel",
]) {
  assertIncludes(
    runImageGenerationSource,
    realExecutionNeedle,
    `WorkflowCanvas should still own real image generation execution before Phase 7-3: ${realExecutionNeedle}`
  );
}

console.log("image generation command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("planned side effects: ok");
console.log("executor pilot purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas production path unchanged: ok");
