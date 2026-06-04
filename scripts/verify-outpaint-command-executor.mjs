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

const executorSource = read("src/components/workflow/expand/outpaint-command-executor.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunSource = read("src/components/workflow/expand/outpaint-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");

for (const typeName of ["CanvasCommand", "OutpaintImageCanvasCommand", "CanvasCommandDiagnosticUrlKind"]) {
  assertIncludes(commandTypesSource, typeName, `command type dependency ${typeName}`);
  assertIncludes(executorSource, typeName, `executor command dependency ${typeName}`);
}

for (const executorExport of [
  "executeOutpaintCommandPilot",
  "executeOutpaintCommandDryRunIntegration",
  "OutpaintCommandExecutorInput",
  "OutpaintCommandExecutorResult",
  "OutpaintCommandExecutorDiagnostic",
  "OutpaintCommandExecutorPlannedOperation",
  "OutpaintCommandPlannedSideEffects",
]) {
  assertIncludes(executorSource, executorExport, `outpaint command executor export ${executorExport}`);
}

for (const adapterType of [
  "OutpaintApiAdapter",
  "OutpaintResultAssetAdapter",
  "OutpaintOperationBuilderAdapter",
  "OutpaintExecutorClockAdapter",
  "OutpaintExecutorIdAdapter",
  "OutpaintCommandExecutorAdapters",
  "OutpaintExecutorAdapterDiagnostic",
]) {
  assertIncludes(executorSource, adapterType, `outpaint executor adapter type ${adapterType}`);
}

for (const plannedField of [
  "wouldResolveSourceImage",
  "wouldRequestOutpaint",
  "wouldPrepareResultAssets",
  "wouldBuildOperation",
  "wouldApplyCanvasStateChange",
  "wouldWriteMediaHistory",
  "wouldSelectFirstResultNode",
]) {
  assertIncludes(executorSource, plannedField, `planned side effect field ${plannedField}`);
}

for (const plannedOperationField of [
  "wouldReturnOperationForCallerCommit",
  "wouldRequireCallerCanvasCommit",
  "wouldRequireCallerMediaHistoryWrite",
  "wouldRequireCallerNotice",
  "wouldRequireCallerOverlayCompletion",
]) {
  assertIncludes(executorSource, plannedOperationField, `planned operation field ${plannedOperationField}`);
}

for (const adapterDiagnosticField of [
  "hasApiAdapter",
  "hasResultAssetAdapter",
  "hasOperationBuilderAdapter",
  "hasClockAdapter",
  "hasIdAdapter",
  "allAdaptersAvailable",
]) {
  assertIncludes(executorSource, adapterDiagnosticField, `adapter diagnostic field ${adapterDiagnosticField}`);
}

for (const sideEffectNeedle of [
  "fetch(",
  "prepareRemoteImageResultAsset",
  "buildImageOutpaintOperation",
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
  assertNotIncludes(executorSource, sideEffectNeedle, "outpaint command executor pilot purity");
}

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
  "historyPayload",
  "historyItemPayload",
  "afterSnapshot",
]) {
  assertNotIncludes(executorSource, leakNeedle, "outpaint command executor diagnostic safety");
}

for (const allowedDiagnosticField of [
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageUrl",
  "sourceFrameSize",
  "sourceNaturalSize",
  "targetFrameRect",
  "marginsCanvas",
  "requestedCount",
  "outputPlacementIntent",
  "historyLabel",
  "selectionIntent",
]) {
  assertIncludes(executorSource, allowedDiagnosticField, `safe executor diagnostic field ${allowedDiagnosticField}`);
}

assertIncludes(dryRunSource, "planOutpaintCommandDryRun", "Phase 5-1 dry-run should remain in place");
assert(!workflowCanvasSource.includes("executeOutpaintCommandPilot"), "WorkflowCanvas must not call outpaint executor pilot");
assert(!workflowCanvasSource.includes("executeOutpaintCommandDryRunIntegration"), "WorkflowCanvas must not call outpaint dry-run integration");
assert(!workflowCanvasSource.includes("executeOutpaintCommand({"), "WorkflowCanvas must not call real outpaint executor in Phase 5-2");

for (const realExecutionNeedle of [
  'fetch("/api/ai/outpaint"',
  "prepareRemoteImageResultAsset",
  "buildImageOutpaintOperation({",
  "historyService",
  "applyCanvasStateChange(operation.historyLabel",
]) {
  assertIncludes(workflowCanvasSource, realExecutionNeedle, `WorkflowCanvas should still own real outpaint execution before Phase 5-3: ${realExecutionNeedle}`);
}

console.log("outpaint command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("planned side effects: ok");
console.log("executor pilot purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas production path unchanged: ok");
