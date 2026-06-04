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

const resolverSource = read("src/components/workflow/crop/crop-source-image-resolver.ts");
const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const replaySource = read("src/components/workflow/crop/crop-command-replay.ts");
const replayVerifierSource = read("scripts/verify-crop-command-replay.mjs");

for (const commandTypeName of [
  "CropImageCanvasCommand",
  "CanvasCommandDiagnosticUrlKind",
  "CanvasCommandImageSourceDiagnostic",
]) {
  assertIncludes(commandTypesSource, commandTypeName, `command type dependency ${commandTypeName}`);
}

for (const replayName of ["executeCropCommandDryRun", "CropCommandDryRunReplayResult"]) {
  assertIncludes(replaySource, replayName, `replay helper dependency ${replayName}`);
}

for (const resolverExport of [
  "resolveCropSourceImageDryRun",
  "CropSourceImageResolverDiagnostic",
  "CropSourceImageResolverRequirements",
  "CropSourceImageResolverDryRunResult",
]) {
  assertIncludes(resolverSource, resolverExport, `crop source image resolver export ${resolverExport}`);
}

for (const resolverField of [
  "valid",
  "sourceNodeId",
  "hasSourceImageUrl",
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageArtifactId",
  "sourceWidth",
  "sourceHeight",
  "cropWidth",
  "cropHeight",
  "wouldNeedStableSource",
  "wouldRequireExecutionUrl",
  "wouldNeedArtifactResolution",
  "wouldNeedBlobUrlResolution",
  "wouldNeedRemoteFetchOrCorsSafeImageLoad",
  "warnings",
]) {
  assertIncludes(resolverSource, resolverField, `resolver output field ${resolverField}`);
}

for (const requirementField of [
  "needsExecutableImageUrl",
  "needsNaturalSize",
  "needsStableBrowserReadableSource",
  "canProceedWithCommandSummaryOnly: false",
  "reason",
]) {
  assertIncludes(resolverSource, requirementField, `resolver requirement field ${requirementField}`);
}

for (const sideEffectNeedle of [
  "ensureWorkflowImageStableSourceUrl",
  "stabilizeWorkflowImageNodeSource",
  "setState",
  "setNodes",
  "setEdges",
  "exportImageCropToBlob",
  "storeWorkflowImageBlob",
  "trackAssetObjectUrl",
  "buildImageCropOperation",
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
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
  assertNotIncludes(resolverSource, sideEffectNeedle, "crop source image resolver purity");
}

const resolverSourceWithoutAllowedBlobField = resolverSource.replaceAll("wouldNeedBlobUrlResolution", "");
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
  assertNotIncludes(resolverSourceWithoutAllowedBlobField, leakNeedle, "crop source image resolver diagnostic safety");
}

for (const allowedDiagnosticField of [
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageUrl",
  "hasSourceImageArtifactId",
  "sourceWidth",
  "sourceHeight",
  "cropWidth",
  "cropHeight",
  "wouldNeedStableSource",
  "wouldRequireExecutionUrl",
]) {
  assertIncludes(resolverSource, allowedDiagnosticField, `safe resolver diagnostic field ${allowedDiagnosticField}`);
}

for (const executorNeedle of [
  "executeCanvasCommand",
  "executeCropCommand",
  "runCanvasCommand",
  "CanvasCommandExecutor",
  "useCanvasCommandExecutor",
]) {
  assertNotIncludes(resolverSource, executorNeedle, "no executor takeover");
}

for (const agentNeedle of ["useWorkflowAgent", "agent", "Agent", "toolCall", "canvas action adapter", "workflow-agent"]) {
  assertNotIncludes(resolverSource, agentNeedle, "no Agent integration");
}

assertNotIncludes(resolverSource, "WorkflowCanvas", "no WorkflowCanvas integration");
assertIncludes(replayVerifierSource, "replay purity: ok", "existing replay verifier should keep replay purity guard");
assertIncludes(replayVerifierSource, "no executor takeover: ok", "existing replay verifier should keep executor guard");

console.log("crop source image resolver helper: ok");
console.log("resolver requirements: ok");
console.log("resolver purity: ok");
console.log("diagnostic safety: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
