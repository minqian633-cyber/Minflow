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

const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const outpaintDryRunSource = read("src/components/workflow/expand/outpaint-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const outpaintRunnerSource = read("src/components/workflow/canvas-operations/use-image-outpaint-runner.ts");

for (const exportName of [
  "CanvasCommand",
  "CropImageCanvasCommand",
  "OutpaintImageCanvasCommand",
  "CanvasCommandDiagnosticUrlKind",
  "CanvasCommandImageSourceDiagnostic",
]) {
  assertIncludes(commandTypesSource, exportName, `command type export ${exportName}`);
}

for (const requiredShape of [
  'type: "outpaint-image"',
  "commandId: string",
  "sourceNodeId: string",
  "sourceImage: CanvasCommandImageSourceDiagnostic",
  "sourceFrameSize",
  "sourceNaturalSize",
  "targetFrameRect",
  "marginsCanvas",
  "aspectRatioPreset",
  "generation:",
  "promptPresent",
  "promptLength",
  "placement",
  'kind: "target-frame"',
  "history:",
  'label: "扩图接出图片" | "扩图接出多张图片"',
  'mediaSource: "image_to_image"',
  "selection:",
  'after: "select-first-result-node"',
  "diagnosticMetadata",
  'visualOperation: "outpaint"',
]) {
  assertIncludes(commandTypesSource, requiredShape, `OutpaintImageCanvasCommand shape ${requiredShape}`);
}

for (const dangerousConcept of [
  "Blob",
  "displayUrl",
  "objectUrl",
  "resultNodeId",
  "edgeId",
  "afterSnapshot",
  "historyService",
  "showNotice",
  "setState",
  "HTMLCanvasElement",
  "HTMLImageElement",
]) {
  assertNotIncludes(commandTypesSource, dangerousConcept, "outpaint command type safety");
}

for (const helperName of [
  "planOutpaintCommandDryRun",
  "normalizeOutpaintCommandCount",
  "OutpaintCommandDryRunDiagnostic",
  "OutpaintCommandDryRunResult",
]) {
  assertIncludes(outpaintDryRunSource, helperName, `outpaint dry-run helper ${helperName}`);
}

for (const sideEffectNeedle of [
  "setState",
  "setNodes",
  "setEdges",
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
  "fetch(",
  "prepareRemoteImageResultAsset",
  "buildImageOutpaintOperation",
  "trackAssetObjectUrl",
  "document.",
  "window.",
  "localStorage",
  "indexedDB",
  "useWorkflowAgent",
  "workflow-agent",
  "Agent",
  "/api/",
]) {
  assertNotIncludes(outpaintDryRunSource, sideEffectNeedle, "outpaint dry-run purity");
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
]) {
  assertNotIncludes(outpaintDryRunSource, leakNeedle, "outpaint dry-run diagnostic safety");
}

for (const allowedDiagnosticField of [
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageUrl",
  "sourceFrameSize",
  "sourceNaturalSize",
  "targetFrameRect",
  "marginsCanvas",
  "outputPlacementIntent",
  "normalizedCount",
]) {
  assertIncludes(outpaintDryRunSource, allowedDiagnosticField, `safe outpaint diagnostic field ${allowedDiagnosticField}`);
}

assertMatches(
  outpaintDryRunSource,
  /sourceImageUrlKind:\s*getSafeImageUrlKind\(value\)/,
  "safe diagnostic should derive URL kind instead of exposing raw URL"
);
assertMatches(
  outpaintDryRunSource,
  /sourceImageUrlLength:\s*value\.length/,
  "safe diagnostic should expose only URL length"
);

assertIncludes(
  workflowCanvasSource,
  'const { runImageExpand } = useImageOutpaintRunner({',
  "WorkflowCanvas should wire the outpaint runner hook"
);

const expandStart = outpaintRunnerSource.indexOf("const runImageExpand = useCallback(");
const expandEnd = outpaintRunnerSource.indexOf("return { runImageExpand };", expandStart);
assert(expandStart > 0 && expandEnd > expandStart, "outpaint runner should have an isolated runImageExpand implementation");
const runImageExpandSource = outpaintRunnerSource.slice(expandStart, expandEnd);

const dryRunCallIndex = runImageExpandSource.indexOf("planOutpaintCommandDryRun({");
const executorCallIndex = runImageExpandSource.indexOf("executeOutpaintCommand({", dryRunCallIndex);
assert(dryRunCallIndex > 0, "runImageExpand should plan an outpaint command dry-run");
assert(executorCallIndex > dryRunCallIndex, "outpaint dry-run should run before real executor execution");

const dryRunTryIndex = runImageExpandSource.lastIndexOf("try {", dryRunCallIndex);
const dryRunCatchIndex = runImageExpandSource.indexOf("} catch (error) {", dryRunCallIndex);
const runningNoticeIndex = runImageExpandSource.indexOf('showNotice("扩图生成中', dryRunCatchIndex);
assert(dryRunTryIndex >= 0 && dryRunTryIndex < dryRunCallIndex, "outpaint dry-run call should be inside try block");
assert(dryRunCatchIndex > dryRunCallIndex && dryRunCatchIndex < executorCallIndex, "outpaint dry-run should have an isolated catch before executor");
assert(runningNoticeIndex > dryRunCatchIndex && runningNoticeIndex < executorCallIndex, "running notice should stay after dry-run catch");

const dryRunCatchSource = runImageExpandSource.slice(dryRunCatchIndex, runningNoticeIndex);
for (const forbiddenCatchNeedle of ["throw ", "showNotice", "setState", "setNodes", "setEdges", "return;"]) {
  assertNotIncludes(dryRunCatchSource, forbiddenCatchNeedle, "outpaint dry-run catch isolation");
}

for (const executorNeedle of [
  "executeCanvasCommand",
  "executeOutpaintCommand",
  "runCanvasCommand",
  "CanvasCommandExecutor",
  "useCanvasCommandExecutor",
]) {
  assertNotIncludes(outpaintDryRunSource, executorNeedle, "no executor takeover");
}

for (const agentNeedle of ["useWorkflowAgent", "agent", "Agent", "toolCall", "canvas action adapter", "workflow-agent"]) {
  assertNotIncludes(outpaintDryRunSource, agentNeedle, "no Agent integration");
}

console.log("outpaint command types: ok");
console.log("outpaint dry-run purity: ok");
console.log("outpaint diagnostic safety: ok");
console.log("WorkflowCanvas dry-run call placement: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
