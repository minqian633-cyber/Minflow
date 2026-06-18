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

const executorSource = read("src/components/workflow/expand/outpaint-command-executor.ts");
const outpaintClientSource = read("src/components/workflow/expand/outpaint-api-client.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunSource = read("src/components/workflow/expand/outpaint-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const outpaintRunnerSource = read("src/components/workflow/canvas-operations/use-image-outpaint-runner.ts");

for (const typeName of ["CanvasCommand", "OutpaintImageCanvasCommand", "CanvasCommandDiagnosticUrlKind"]) {
  assertIncludes(commandTypesSource, typeName, `command type dependency ${typeName}`);
  assertIncludes(executorSource, typeName, `executor command dependency ${typeName}`);
}

for (const executorExport of [
  "executeOutpaintCommandPilot",
  "executeOutpaintCommand",
  "executeOutpaintCommandDryRunIntegration",
  "OutpaintCommandExecutorInput",
  "OutpaintCommandExecutorResult",
  "OutpaintCommandExecutorDiagnostic",
  "OutpaintCommandExecutorPlannedOperation",
  "OutpaintCommandPlannedSideEffects",
  "OutpaintCommandExecutionInput",
  "OutpaintCommandExecutionResult",
  "OutpaintCommandExecutionDiagnostic",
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
  assertNotIncludes(executorSource, sideEffectNeedle, "outpaint command executor caller-boundary purity");
}

for (const realExecutionNeedle of [
  "requestOutpaintForWorkflow",
  "prepareRemoteImageResultAsset",
  "buildImageOutpaintOperation",
  "requestOutpaintWithWorkflowClient",
  "normalizeGeneratedImages",
]) {
  assertIncludes(executorSource, realExecutionNeedle, `outpaint executor should own real execution detail ${realExecutionNeedle}`);
}
assertNotIncludes(executorSource, 'fetch("/api/ai/outpaint"', "outpaint executor should use the workflow outpaint facade");

for (const outpaintClientNeedle of [
  'fetch("/api/ai/outpaint"',
  "canUseDesktopAiImageBridge",
  "requestAiImageForWorkflow",
  "maskDataUrl",
  "pixelLockSourceImageUrl",
  "lockUnmaskedPixels: true",
  "editSize",
  "sourceRectInOutput",
  "outpaintStrategy",
]) {
  assertIncludes(outpaintClientSource, outpaintClientNeedle, `outpaint client bridge detail ${outpaintClientNeedle}`);
}

const diagnosticTypeSource = getBetween(
  executorSource,
  "export type OutpaintCommandExecutorDiagnostic",
  "export type OutpaintCommandExecutorResult",
  "outpaint executor diagnostic type"
);
const executionDiagnosticTypeSource = getBetween(
  executorSource,
  "export type OutpaintCommandExecutionDiagnostic",
  "export type OutpaintCommandExecutionResult",
  "outpaint execution diagnostic type"
);
const diagnosticSafetySource = `${diagnosticTypeSource}\n${executionDiagnosticTypeSource}`;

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
  assertNotIncludes(diagnosticSafetySource, leakNeedle, "outpaint command executor diagnostic safety");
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
assertIncludes(
  workflowCanvasSource,
  'import { useImageOutpaintRunner } from "./canvas-operations/use-image-outpaint-runner";',
  "WorkflowCanvas should import outpaint runner hook"
);
assertNotIncludes(workflowCanvasSource, "import { executeOutpaintCommand }", "WorkflowCanvas should not import real outpaint executor");
assertNotIncludes(workflowCanvasSource, "planOutpaintCommandDryRun", "WorkflowCanvas should not call outpaint dry-run directly");
assertIncludes(
  outpaintRunnerSource,
  'import { executeOutpaintCommand } from "../expand/outpaint-command-executor";',
  "outpaint runner real executor import"
);

const expandStart = outpaintRunnerSource.indexOf("const runImageExpand = useCallback(");
const expandEnd = outpaintRunnerSource.indexOf("return { runImageExpand };", expandStart);
assert(expandStart > 0 && expandEnd > expandStart, "outpaint runner should have an isolated runImageExpand implementation");
const runImageExpandSource = outpaintRunnerSource.slice(expandStart, expandEnd);

assertIncludes(runImageExpandSource, "await executeOutpaintCommand({", "outpaint runner should delegate outpaint execution");
assertIncludes(runImageExpandSource, "showNotice(\"扩图生成中", "outpaint runner should keep running notice");
assertIncludes(runImageExpandSource, "historyService", "outpaint runner should keep history writes");
assertIncludes(runImageExpandSource, "applyCanvasStateChange(operation.historyLabel", "outpaint runner should keep canvas commit");
assertIncludes(runImageExpandSource, "showNotice(operation.noticeMessage)", "outpaint runner should keep success notice");

for (const movedNeedle of [
  'fetch("/api/ai/outpaint"',
  "requestOutpaintForWorkflow",
  "prepareRemoteImageResultAsset",
  "buildImageOutpaintOperation({",
  "const payload =",
  "const preparedResults",
]) {
  assertNotIncludes(runImageExpandSource, movedNeedle, `outpaint runner should keep executor work out ${movedNeedle}`);
}

console.log("outpaint command executor pilot: ok");
console.log("executor adapter contract: ok");
console.log("planned side effects: ok");
console.log("executor owns real outpaint execution detail: ok");
console.log("caller-boundary purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas minimal outpaint integration: ok");
