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

const executorSource = read("src/components/workflow/crop/crop-command-executor.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const cropRunnerSource = read("src/components/workflow/canvas-operations/use-image-crop-runner.ts");
const commandDryRunSource = read("src/components/workflow/crop/crop-command-dry-run.ts");
const replaySource = read("src/components/workflow/crop/crop-command-replay.ts");
const resolverSource = read("src/components/workflow/crop/crop-source-image-resolver.ts");
const exportStorageSource = read("src/components/workflow/crop/crop-export-storage-contract.ts");
const handoffSource = read("src/components/workflow/crop/crop-handoff-contract.ts");

for (const helperName of [
  "executeCropCommandDryRun",
  "resolveCropSourceImageDryRun",
  "planCropExportStorageDryRun",
  "planCropHandoffDryRun",
]) {
  assertIncludes(
    `${executorSource}\n${commandDryRunSource}\n${replaySource}\n${resolverSource}\n${exportStorageSource}\n${handoffSource}`,
    helperName,
    `executor helper dependency ${helperName}`
  );
  assertIncludes(executorSource, helperName, `executor should compose ${helperName}`);
}

for (const executorExport of [
  "executeCropCommand",
  "executeCropCommandPilot",
  "executeCropCommandDryRunIntegration",
  "CropCommandExecutorInput",
  "CropCommandExecutorResult",
  "CropCommandExecutorPlannedOperation",
  "CropCommandExecutorDiagnostic",
  "CropExecutorAdapterDiagnostic",
  "CropCommandExecutionInput",
  "CropCommandExecutionResult",
]) {
  assertIncludes(executorSource, executorExport, `crop command executor export ${executorExport}`);
}

for (const adapterType of [
  "CropSourceResolverAdapter",
  "CropExportAdapter",
  "CropStorageAdapter",
  "CropRuntimeDisplayAdapter",
  "CropOperationBuilderAdapter",
  "CropExecutorClockAdapter",
  "CropExecutorIdAdapter",
  "CropExecutorNameAdapter",
  "CropExecutorPositionAdapter",
]) {
  assertIncludes(executorSource, adapterType, `executor adapter type ${adapterType}`);
}

for (const plannedOperationField of [
  "wouldResolveSource",
  "wouldExportCrop",
  "wouldStoreGeneratedImage",
  "wouldPrepareRuntimeDisplay",
  "wouldBuildOperation",
  "wouldReturnOperationForCallerCommit",
  "wouldRequireCallerCanvasCommit",
  "wouldRequireCallerMediaHistoryWrite",
  "wouldRequireCallerNotice",
  "wouldRequireCallerOverlayCompletion",
]) {
  assertIncludes(executorSource, plannedOperationField, `planned operation field ${plannedOperationField}`);
}

for (const adapterDiagnosticField of [
  "hasSourceResolverAdapter",
  "hasExportAdapter",
  "hasStorageAdapter",
  "hasRuntimeDisplayAdapter",
  "hasOperationBuilderAdapter",
  "hasClockAdapter",
  "hasIdAdapter",
  "hasNameAdapter",
  "hasPositionAdapter",
  "allAdaptersAvailable",
]) {
  assertIncludes(executorSource, adapterDiagnosticField, `adapter diagnostic field ${adapterDiagnosticField}`);
}

assertIncludes(
  workflowCanvasSource,
  "import { useImageCropRunner } from \"./canvas-operations/use-image-crop-runner\";",
  "WorkflowCanvas crop runner hook import"
);
assertIncludes(workflowCanvasSource, "const { runImageCrop } = useImageCropRunner({", "WorkflowCanvas crop runner hook wiring");
assertNotIncludes(workflowCanvasSource, "executeCropCommand", "WorkflowCanvas must not directly call crop executor");
assertIncludes(cropRunnerSource, "import { executeCropCommand } from \"../crop/crop-command-executor\";", "crop runner minimal executor import");
assertIncludes(cropRunnerSource, "await executeCropCommand({", "crop runner minimal executor call");
assertNotIncludes(workflowCanvasSource, "executeCropCommandPilot", "WorkflowCanvas must not call executor pilot");
assertNotIncludes(workflowCanvasSource, "executeCropCommandDryRunIntegration", "WorkflowCanvas must not call executor integration");
assertNotIncludes(cropRunnerSource, "executeCropCommandPilot", "crop runner must not call executor pilot");
assertNotIncludes(cropRunnerSource, "executeCropCommandDryRunIntegration", "crop runner must not call executor integration");

let puritySource = executorSource;
for (const allowedField of [
  "wouldRequireCallerCanvasCommit",
  "wouldRequireCallerNotice",
  "CropRuntimeDisplayAdapter",
  "canCreateRuntimeDisplayUrl",
  "canTrackRuntimeDisplayUrl",
]) {
  puritySource = puritySource.replaceAll(allowedField, "");
}

for (const sideEffectNeedle of [
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
  "setNodes",
  "setEdges",
  "setState",
  "activeCropNodeId",
  "document.",
  "window.",
  "localStorage",
  "indexedDB",
  "fetch(",
  "/api/",
  "provider",
  "useWorkflowAgent",
  "workflow-agent",
  "Agent",
  "toolCall",
  "outpaint",
  "redraw",
  "image-generation",
]) {
  assertNotIncludes(puritySource, sideEffectNeedle, "crop command executor purity");
}

for (const realExecutionNeedle of [
  "exportImageCropToBlob",
  "storeWorkflowImageBlob",
  "createWorkflowAssetObjectUrl",
  "buildImageCropOperation",
]) {
  assertIncludes(executorSource, realExecutionNeedle, `executor real crop dependency ${realExecutionNeedle}`);
}

const cropWorkflowStart = cropRunnerSource.indexOf("const runImageCrop = useCallback(");
const cropWorkflowEnd = cropRunnerSource.indexOf("return { runImageCrop };", cropWorkflowStart);
assert(cropWorkflowStart >= 0 && cropWorkflowEnd > cropWorkflowStart, "image crop runner workflow block should be found");
const cropWorkflowSource = cropRunnerSource.slice(cropWorkflowStart, cropWorkflowEnd);

for (const callerNeedle of [
  "applyCanvasStateChange(\"裁剪图片\"",
  "showNotice(operation.noticeMessage)",
  ".createHistoryItem(operation.historyItemPayload)",
  "showNotice(createHistoryWriteFailureNotice(\"crop\"))",
  "throw error instanceof Error ? error : new Error(message)",
]) {
  assertIncludes(cropWorkflowSource, callerNeedle, `crop runner should keep caller responsibility ${callerNeedle}`);
}

for (const movedNeedle of [
  "const cropBlob = await exportImageCropToBlob",
  "const cropAsset = await storeWorkflowImageBlob",
  "const displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl",
  "const operation = buildImageCropOperation",
  "exportCrop: exportImageCropToBlob",
  "storeGeneratedImage: storeWorkflowImageBlob",
  "createRuntimeDisplayUrl: createWorkflowAssetObjectUrl",
  "buildOperation: buildImageCropOperation",
]) {
  assertNotIncludes(cropWorkflowSource, movedNeedle, `crop runner should keep crop executor work out ${movedNeedle}`);
}

const diagnosticTypeStart = executorSource.indexOf("export type CropCommandExecutorDiagnostic");
const diagnosticTypeEnd = executorSource.indexOf("export type CropCommandExecutorResult", diagnosticTypeStart);
assert(diagnosticTypeStart >= 0 && diagnosticTypeEnd > diagnosticTypeStart, "executor diagnostic type should be found");
const diagnosticSafetySource = executorSource.slice(diagnosticTypeStart, diagnosticTypeEnd);

for (const leakNeedle of [
  "rawUrl",
  "dataUrl",
  "base64",
  "Blob",
  "blob:",
  "fullCommand",
  "fullNodeData",
  "sourceImageUrl:",
  "imageUrl:",
  "displayUrl",
  "objectUrl",
  "assetId",
  "historyPayload",
  "historyItemPayload",
]) {
  assertNotIncludes(diagnosticSafetySource, leakNeedle, "crop command executor diagnostic safety");
}

console.log("crop command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("executor composes dry-run contracts: ok");
console.log("WorkflowCanvas minimal crop integration: ok");
console.log("executor purity: ok");
console.log("diagnostic safety: ok");
console.log("no Agent/API integration: ok");
