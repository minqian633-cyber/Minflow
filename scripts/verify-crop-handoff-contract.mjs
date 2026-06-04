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

const contractSource = read("src/components/workflow/crop/crop-handoff-contract.ts");
const exportStorageSource = read("src/components/workflow/crop/crop-export-storage-contract.ts");
const resolverSource = read("src/components/workflow/crop/crop-source-image-resolver.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const exportStorageVerifierSource = read("scripts/verify-crop-export-storage-contract.mjs");

for (const dependencyName of [
  "CropImageCanvasCommand",
  "CropSourceImageResolverDryRunResult",
  "CropExportStorageDryRunResult",
]) {
  assertIncludes(
    `${commandTypesSource}\n${resolverSource}\n${exportStorageSource}`,
    dependencyName,
    `handoff contract dependency ${dependencyName}`
  );
}

for (const verifierSummary of ["contract purity: ok", "diagnostic safety: ok"]) {
  assertIncludes(exportStorageVerifierSource, verifierSummary, `export/storage verifier guard ${verifierSummary}`);
}

for (const contractExport of [
  "planCropHandoffDryRun",
  "CropHandoffDryRunResult",
  "CropBuilderHandoffContract",
  "CropHistoryHandoffContract",
  "CropSelectionHandoffContract",
  "CropNoticeHandoffContract",
  "CropHandoffRequirements",
  "CropHandoffDiagnostic",
]) {
  assertIncludes(contractSource, contractExport, `crop handoff contract export ${contractExport}`);
}

for (const builderField of [
  "plannedBuilderHandoff",
  "wouldBuildResultNode",
  "wouldBuildCropEdge",
  "wouldCreateAfterSnapshot",
  "wouldCreateMediaHistoryPayload",
  "wouldUseCreateImageNodeCallback",
  "wouldUseAddCropEdgeCallback",
  "wouldUseEnsureReferenceForCropEdgeCallback",
  "wouldUseCreateSnapshotCallback",
  "requiresCropAssetId",
  "requiresRuntimeDisplayUrl",
  "requiresImageName",
  "requiresResultNodePosition",
  "requiresSourceMetadataSummary",
]) {
  assertIncludes(contractSource, builderField, `plannedBuilderHandoff field ${builderField}`);
}

for (const historyField of [
  "plannedHistoryHandoff",
  "wouldApplyCanvasStateChange",
  "wouldCommitCanvasUndoSnapshot",
  "wouldWriteMediaHistoryItem",
  "mediaHistoryFailureShouldDegradeOnly",
  "undoRedoDependsOnBeforeSnapshot",
  "undoRedoDependsOnAfterSnapshot",
]) {
  assertIncludes(contractSource, historyField, `plannedHistoryHandoff field ${historyField}`);
}

for (const selectionField of [
  "plannedSelectionHandoff",
  "wouldSelectResultNode",
  "selectionShouldBeEncodedInAfterSnapshot",
  "shouldNotMutateSelectionDirectlyInContract",
]) {
  assertIncludes(contractSource, selectionField, `plannedSelectionHandoff field ${selectionField}`);
}

for (const noticeField of [
  "plannedNoticeHandoff",
  "successNoticeIntent",
  "mediaHistoryFailureNoticeIntent",
  "mainFailureNoticeHandledByCaller",
  "shouldNotCallShowNoticeInContract",
]) {
  assertIncludes(contractSource, noticeField, `plannedNoticeHandoff field ${noticeField}`);
}

for (const requirementField of [
  "needsBuilderExecutionArtifacts",
  "needsBeforeSnapshot",
  "needsAfterSnapshot",
  "needsCanvasStateCommitLayer",
  "needsHistoryService",
  "needsNoticeLayer",
  "needsOverlaySubmitCompletionLayer",
  "canProceedWithoutSideEffects",
]) {
  assertIncludes(contractSource, requirementField, `requirements field ${requirementField}`);
}

for (const diagnosticField of [
  "commandId",
  "commandType",
  "sourceNodeId",
  "outputWidth",
  "outputHeight",
  "resolverValid",
  "exportStorageContractValid",
  "hasPlannedBuilderHandoff",
  "hasPlannedHistoryHandoff",
  "hasPlannedSelectionHandoff",
  "hasPlannedNoticeHandoff",
  "warnings",
]) {
  assertIncludes(contractSource, diagnosticField, `safe diagnostic field ${diagnosticField}`);
}

let puritySource = contractSource;
for (const allowedField of [
  "wouldApplyCanvasStateChange",
  "needsHistoryService",
  "shouldNotCallShowNoticeInContract",
]) {
  puritySource = puritySource.replaceAll(allowedField, "");
}

for (const sideEffectNeedle of [
  "buildImageCropOperation",
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
  "setState",
  "setNodes",
  "setEdges",
  "activeCropNodeId",
  "exportImageCropToBlob",
  "storeWorkflowImageBlob",
  "createWorkflowAssetObjectUrl",
  "trackAssetObjectUrl",
  "new Image",
  "document.createElement",
  "toBlob",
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
  assertNotIncludes(puritySource, sideEffectNeedle, "crop handoff contract purity");
}

let diagnosticSafetySource = contractSource;
for (const allowedField of [
  "requiresCropAssetId",
  "requiresRuntimeDisplayUrl",
  "wouldCreateMediaHistoryPayload",
]) {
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
  "resultNodeId",
  "edgeId",
]) {
  assertNotIncludes(diagnosticSafetySource, leakNeedle, "crop handoff diagnostic safety");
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

console.log("crop handoff contract helper: ok");
console.log("planned builder handoff: ok");
console.log("planned history handoff: ok");
console.log("planned selection handoff: ok");
console.log("planned notice handoff: ok");
console.log("requirements contract: ok");
console.log("handoff purity: ok");
console.log("diagnostic safety: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
