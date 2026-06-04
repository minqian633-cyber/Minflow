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
  "executeCropCommandPilot",
  "executeCropCommandDryRunIntegration",
  "CropCommandExecutorInput",
  "CropCommandExecutorResult",
  "CropCommandExecutorPlannedOperation",
  "CropCommandExecutorDiagnostic",
  "CropExecutorAdapterDiagnostic",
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

assertNotIncludes(workflowCanvasSource, "crop-command-executor", "WorkflowCanvas must not import executor pilot");
assertNotIncludes(workflowCanvasSource, "executeCropCommandPilot", "WorkflowCanvas must not call executor pilot");
assertNotIncludes(workflowCanvasSource, "executeCropCommandDryRunIntegration", "WorkflowCanvas must not call executor integration");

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
  "exportImageCropToBlob",
  "storeWorkflowImageBlob",
  "createWorkflowAssetObjectUrl",
  "trackAssetObjectUrl",
  "buildImageCropOperation",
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

let diagnosticSafetySource = executorSource;
for (const allowedField of ["canStoreGeneratedImage"]) {
  diagnosticSafetySource = diagnosticSafetySource.replaceAll(allowedField, "");
}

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
console.log("WorkflowCanvas not integrated: ok");
console.log("executor purity: ok");
console.log("diagnostic safety: ok");
console.log("no Agent/API integration: ok");
