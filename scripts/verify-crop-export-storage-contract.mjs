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

const contractSource = read("src/components/workflow/crop/crop-export-storage-contract.ts");
const resolverSource = read("src/components/workflow/crop/crop-source-image-resolver.ts");
const replaySource = read("src/components/workflow/crop/crop-command-replay.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const resolverVerifierSource = read("scripts/verify-crop-source-image-resolver.mjs");

for (const dependencyName of [
  "CropImageCanvasCommand",
  "CanvasCommandDiagnosticUrlKind",
  "CropSourceImageResolverDryRunResult",
]) {
  assertIncludes(
    `${commandTypesSource}\n${resolverSource}`,
    dependencyName,
    `export/storage contract dependency ${dependencyName}`
  );
}

for (const replayName of ["executeCropCommandDryRun", "CropCommandDryRunReplayResult"]) {
  assertIncludes(replaySource, replayName, `replay dependency ${replayName}`);
}

for (const verifierSummary of ["resolver purity: ok", "diagnostic safety: ok"]) {
  assertIncludes(resolverVerifierSource, verifierSummary, `resolver verifier guard ${verifierSummary}`);
}

for (const contractExport of [
  "planCropExportStorageDryRun",
  "CropExportStorageDryRunResult",
  "CropPlannedExportContract",
  "CropPlannedStorageContract",
  "CropPlannedRuntimeDisplayContract",
  "CropExportStorageDiagnostic",
]) {
  assertIncludes(contractSource, contractExport, `crop export/storage contract export ${contractExport}`);
}

for (const plannedExportField of [
  "wouldLoadSourceImage",
  "wouldCreateCanvas",
  "wouldDrawCropRect",
  "wouldCreateBlob",
  "outputMimeType",
  "outputWidth",
  "outputHeight",
  "requiresExecutableImageUrl",
  "requiresBrowserCanvas",
]) {
  assertIncludes(contractSource, plannedExportField, `plannedExport field ${plannedExportField}`);
}

for (const plannedStorageField of [
  "wouldStoreAsset",
  "storageSource",
  "imageNameIntent",
  "requiresBlob",
  "wouldReturnAssetId",
  "wouldReturnStoredAssetMetadata",
]) {
  assertIncludes(contractSource, plannedStorageField, `plannedStorage field ${plannedStorageField}`);
}

for (const plannedRuntimeDisplayField of [
  "wouldCreateObjectUrl",
  "wouldTrackObjectUrl",
  "objectUrlIsRuntimeOnly",
  "shouldNotEnterCommand",
  "shouldNotBePersistedAsStableHistoryUrl",
]) {
  assertIncludes(contractSource, plannedRuntimeDisplayField, `plannedRuntimeDisplay field ${plannedRuntimeDisplayField}`);
}

for (const requirementField of [
  "needsExecutableImageUrl",
  "needsBrowserCanvas",
  "needsBlob",
  "needsIndexedDbStorage",
  "needsRuntimeObjectUrl",
  "needsObjectUrlTracking",
  "canProceedWithoutSideEffects",
]) {
  assertIncludes(contractSource, requirementField, `requirements field ${requirementField}`);
}

for (const sideEffectNeedle of [
  "exportImageCropToBlob",
  "new Image",
  "document.createElement",
  "toBlob",
  "storeWorkflowImageBlob",
  "createWorkflowAssetObjectUrl",
  "trackAssetObjectUrl",
  "buildImageCropOperation",
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
  "setState",
  "setNodes",
  "setEdges",
  "fetch(",
  "/api/",
  "provider",
  "document.",
  "window.",
  "localStorage",
  "indexedDB",
  "useWorkflowAgent",
  "workflow-agent",
  "Agent",
  "toolCall",
  "throw ",
]) {
  assertNotIncludes(contractSource, sideEffectNeedle, "crop export/storage contract purity");
}

let diagnosticSafetySource = contractSource;
for (const allowedField of [
  "wouldCreateBlob",
  "requiresBlob",
  "needsBlob",
  "wouldCreateObjectUrl",
  "wouldTrackObjectUrl",
  "objectUrlIsRuntimeOnly",
  "needsRuntimeObjectUrl",
  "needsObjectUrlTracking",
]) {
  diagnosticSafetySource = diagnosticSafetySource.replaceAll(allowedField, "");
}

for (const leakNeedle of [
  "rawUrl",
  "dataUrl",
  "base64",
  "Blob",
  "blob:",
  "assetObject",
  "fullCommand",
  "fullNodeData",
  "sourceImageUrl:",
  "imageUrl:",
  "displayUrl",
  "objectUrl",
  "historyPayload",
  "resultNodeId",
  "edgeId",
]) {
  assertNotIncludes(diagnosticSafetySource, leakNeedle, "crop export/storage diagnostic safety");
}

for (const allowedDiagnosticField of [
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageUrl",
  "hasSourceImageArtifactId",
  "outputMimeType",
  "outputWidth",
  "outputHeight",
  "resolverValid",
]) {
  assertIncludes(contractSource, allowedDiagnosticField, `safe diagnostic field ${allowedDiagnosticField}`);
}

for (const executorNeedle of [
  "executeCanvasCommand",
  "executeCropCommand",
  "runCanvasCommand",
  "CanvasCommandExecutor",
  "useCanvasCommandExecutor",
]) {
  assertNotIncludes(contractSource, executorNeedle, "no executor takeover");
}

for (const agentNeedle of ["useWorkflowAgent", "agent", "Agent", "toolCall", "canvas action adapter", "workflow-agent"]) {
  assertNotIncludes(contractSource, agentNeedle, "no Agent integration");
}

assertNotIncludes(contractSource, "WorkflowCanvas", "no WorkflowCanvas integration");

console.log("crop export/storage contract helper: ok");
console.log("planned export contract: ok");
console.log("planned storage contract: ok");
console.log("planned runtime display contract: ok");
console.log("requirements contract: ok");
console.log("contract purity: ok");
console.log("diagnostic safety: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
