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

function assertNotMatches(source, pattern, label) {
  assert(!pattern.test(source), `${label} should not match: ${pattern}`);
}

const replaySource = read("src/components/workflow/crop/crop-command-replay.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunVerifierSource = read("scripts/verify-crop-command-dry-run.mjs");

for (const typeName of [
  "CanvasCommand",
  "CropImageCanvasCommand",
  "CanvasCommandDiagnosticUrlKind",
  "CanvasCommandImageSourceDiagnostic",
]) {
  assertIncludes(commandTypesSource, typeName, `command type dependency ${typeName}`);
}

for (const replayExport of [
  "executeCropCommandDryRun",
  "CropCommandReplayDiagnostic",
  "CropCommandPlannedSideEffects",
  "CropCommandDryRunReplayResult",
]) {
  assertIncludes(replaySource, replayExport, `crop command replay export ${replayExport}`);
}

for (const plannedField of [
  "wouldResolveSourceImage",
  "wouldExportCrop",
  "wouldStoreAsset",
  "wouldBuildOperation",
  "wouldApplyCanvasStateChange",
  "wouldWriteMediaHistory",
  "wouldSelectResultNode",
]) {
  assertIncludes(replaySource, plannedField, `planned side effect field ${plannedField}`);
}

for (const sideEffectNeedle of [
  "exportImageCropToBlob",
  "storeWorkflowImageBlob",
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
  assertNotIncludes(replaySource, sideEffectNeedle, "crop command replay purity");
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
]) {
  assertNotIncludes(replaySource, leakNeedle, "crop command replay diagnostic safety");
}

for (const allowedDiagnosticField of [
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageUrl",
  "sourceFrameSize",
  "sourceNaturalSize",
  "cropPixelRect",
  "cropFrameRect",
  "outputPlacementIntent",
  "historyLabel",
  "selectionIntent",
]) {
  assertIncludes(replaySource, allowedDiagnosticField, `safe replay diagnostic field ${allowedDiagnosticField}`);
}

for (const executorNeedle of [
  "executeCanvasCommand",
  "runCanvasCommand",
  "CanvasCommandExecutor",
  "useCanvasCommandExecutor",
]) {
  assertNotIncludes(replaySource, executorNeedle, "no executor takeover");
}

const replaySourceWithoutDryRunName = replaySource.replaceAll("executeCropCommandDryRun", "");
assertNotMatches(replaySourceWithoutDryRunName, /\bexecuteCropCommand\b/, "no real crop executor");

for (const agentNeedle of ["useWorkflowAgent", "agent", "Agent", "toolCall", "canvas action adapter", "workflow-agent"]) {
  assertNotIncludes(replaySource, agentNeedle, "no Agent integration");
}

assertIncludes(dryRunVerifierSource, "WorkflowCanvas call placement: ok", "existing dry-run verifier should keep call placement guard");
assertIncludes(dryRunVerifierSource, "no executor takeover: ok", "existing dry-run verifier should keep executor guard");
assertIncludes(dryRunVerifierSource, "no Agent integration: ok", "existing dry-run verifier should keep Agent guard");

console.log("crop command replay helper: ok");
console.log("planned side effects: ok");
console.log("replay purity: ok");
console.log("diagnostic safety: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
