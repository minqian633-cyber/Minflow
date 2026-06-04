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

function assertMatches(source, pattern, label) {
  assert(pattern.test(source), `${label} is missing pattern: ${pattern}`);
}

function getBetween(source, startNeedle, endNeedle, label) {
  const start = source.indexOf(startNeedle);
  assert(start >= 0, `${label} start is missing: ${startNeedle}`);
  const end = source.indexOf(endNeedle, start + startNeedle.length);
  assert(end > start, `${label} end is missing: ${endNeedle}`);
  return source.slice(start, end);
}

function assertSingleOccurrence(source, needle, label) {
  const first = source.indexOf(needle);
  assert(first >= 0, `${label} is missing: ${needle}`);
  assert.equal(source.indexOf(needle, first + needle.length), -1, `${label} should occur once: ${needle}`);
  return first;
}

const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const cropDryRunSource = read("src/components/workflow/crop/crop-command-dry-run.ts");
const cropExecutorSource = read("src/components/workflow/crop/crop-command-executor.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");

for (const exportName of [
  "CanvasCommand",
  "CropImageCanvasCommand",
  "CanvasCommandDiagnosticUrlKind",
  "CanvasCommandImageSourceDiagnostic",
]) {
  assertIncludes(commandTypesSource, exportName, `command type export ${exportName}`);
}

for (const requiredShape of [
  'type: "crop-image"',
  "commandId: string",
  "sourceNodeId: string",
  "sourceImage: CanvasCommandImageSourceDiagnostic",
  "sourceFrameSize",
  "sourceNaturalSize",
  "cropFrameRect",
  "cropPixelRect",
  "aspectRatioPreset",
  "placement",
  'kind: "right-of-source"',
  "history:",
  'label: "裁剪图片"',
  'mediaSource: "image_to_image"',
  'modelName: "local-crop"',
  "selection:",
  'after: "select-result-node"',
  "diagnosticMetadata",
]) {
  assertIncludes(commandTypesSource, requiredShape, `CropImageCanvasCommand shape ${requiredShape}`);
}

for (const dangerousConcept of [
  "cropBlob",
  "Blob",
  "displayUrl",
  "objectUrl",
  "resultNodeId",
  "edgeId",
  "afterSnapshot",
  "historyService",
  "showNotice",
  "setState",
  "provider",
  "Agent",
  "HTMLCanvasElement",
  "HTMLImageElement",
]) {
  assertNotIncludes(commandTypesSource, dangerousConcept, "command type safety");
}

for (const helperName of [
  "planCropCommandDryRun",
  "createSafeImageUrlDiagnostic",
  "normalizeCropCommandRect",
  "CropCommandDryRunDiagnostic",
  "CropCommandDryRunResult",
]) {
  assertIncludes(cropDryRunSource, helperName, `dry-run helper ${helperName}`);
}

for (const sideEffectNeedle of [
  "setState",
  "setNodes",
  "setEdges",
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
  "fetch(",
  "exportImageCropToBlob",
  "storeWorkflowImageBlob",
  "trackAssetObjectUrl",
  "document.",
  "window.",
  "localStorage",
  "indexedDB",
  "Agent",
  "provider",
  "/api/",
]) {
  assertNotIncludes(cropDryRunSource, sideEffectNeedle, "dry-run purity");
}

const safeDiagnosticReturn = getBetween(
  cropDryRunSource,
  "return {\n    hasSourceImageUrl",
  "\n  };",
  "safe image URL diagnostic return"
);

for (const allowedSafeField of ["hasSourceImageUrl", "sourceImageUrlKind", "sourceImageUrlLength"]) {
  assertIncludes(safeDiagnosticReturn, allowedSafeField, `safe image diagnostic field ${allowedSafeField}`);
}

for (const leakNeedle of ["dataUrl", "base64", "rawUrl", "imageUrl:", "sourceImageUrl:", "fullNodeData", "Blob"]) {
  assertNotIncludes(cropDryRunSource, leakNeedle, "dry-run diagnostic leak guard");
}
assertNotIncludes(cropDryRunSource, "blob: crop", "dry-run diagnostic leak guard");

const runImageCropSource = getBetween(
  workflowCanvasSource,
  "const runImageCrop = useCallback(",
  "const runImageExpand = useCallback(",
  "runImageCrop source"
);
const dryRunCallIndex = assertSingleOccurrence(runImageCropSource, "planCropCommandDryRun({", "runImageCrop dry-run call");
assert.equal(
  workflowCanvasSource.match(/planCropCommandDryRun\(\{/g)?.length ?? 0,
  1,
  "WorkflowCanvas should call planCropCommandDryRun exactly once"
);

for (const beforeNeedle of [
  "const cropPixelRect = {",
  "cropPixelRect.width = Math.min",
  "cropPixelRect.height = Math.min",
]) {
  const beforeIndex = runImageCropSource.indexOf(beforeNeedle);
  assert(beforeIndex >= 0 && beforeIndex < dryRunCallIndex, `dry-run should run after crop clamp step: ${beforeNeedle}`);
}

const executorCallIndex = runImageCropSource.indexOf("executeCropCommand({", dryRunCallIndex);
assert(executorCallIndex > dryRunCallIndex, "dry-run should run before crop executor call");

for (const executorNeedle of ["exportImageCropToBlob", "storeWorkflowImageBlob", "buildImageCropOperation"]) {
  assertIncludes(cropExecutorSource, executorNeedle, `crop executor should own side effect: ${executorNeedle}`);
}

const dryRunTryIndex = runImageCropSource.lastIndexOf("try {", dryRunCallIndex);
const dryRunCatchIndex = runImageCropSource.indexOf("} catch (error) {", dryRunCallIndex);
assert(dryRunTryIndex >= 0 && dryRunTryIndex < dryRunCallIndex, "dry-run call should be inside try block");
assert(dryRunCatchIndex > dryRunCallIndex && dryRunCatchIndex < executorCallIndex, "dry-run call should have an isolated catch before executor");

const dryRunCatchSource = runImageCropSource.slice(dryRunCatchIndex, executorCallIndex);
for (const forbiddenCatchNeedle of ["throw ", "showNotice", "setState", "setNodes", "setEdges", "return;"]) {
  assertNotIncludes(dryRunCatchSource, forbiddenCatchNeedle, "dry-run catch isolation");
}

const dryRunLogSource = getBetween(
  runImageCropSource,
  'console.info("[workflow-canvas] crop command dry-run"',
  "});\n        }\n      } catch",
  "dry-run console diagnostic"
);
for (const forbiddenLogNeedle of [
  "cropCommandDryRun.command,",
  "sourceImageUrl",
  "rawUrl",
  "dataUrl",
  "base64",
  "fullNodeData",
  "cropBlob",
  "displayUrl",
]) {
  assertNotIncludes(dryRunLogSource, forbiddenLogNeedle, "dry-run console diagnostic safety");
}
assertIncludes(dryRunLogSource, "diagnostic: cropCommandDryRun.diagnostic", "dry-run console diagnostic summary");

const newlyAddedSources = `${commandTypesSource}\n${cropDryRunSource}\n${dryRunLogSource}\n${dryRunCatchSource}`;
for (const executorNeedle of [
  "executeCanvasCommand",
  "executeCropCommand",
  "runCanvasCommand",
  "CanvasCommandExecutor",
  "useCanvasCommandExecutor",
]) {
  assertNotIncludes(newlyAddedSources, executorNeedle, "no executor takeover");
}

for (const agentNeedle of ["useWorkflowAgent", "agent", "Agent", "toolCall", "canvas action adapter", "workflow-agent"]) {
  assertNotIncludes(newlyAddedSources, agentNeedle, "no Agent integration");
}

assertMatches(
  cropDryRunSource,
  /sourceImageUrlKind:\s*getSafeImageUrlKind\(value\)/,
  "safe diagnostic should derive URL kind instead of exposing raw URL"
);
assertMatches(
  cropDryRunSource,
  /sourceImageUrlLength:\s*value\.length/,
  "safe diagnostic should expose only URL length"
);

console.log("command types: ok");
console.log("dry-run purity: ok");
console.log("diagnostic safety: ok");
console.log("WorkflowCanvas call placement: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
