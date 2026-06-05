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
const redrawDryRunSource = read("src/components/workflow/redraw/redraw-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const redrawRunnerSource = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");

for (const exportName of [
  "CanvasCommand",
  "RedrawImageCanvasCommand",
  "CanvasCommandDiagnosticUrlKind",
  "CanvasCommandImageSourceDiagnostic",
]) {
  assertIncludes(commandTypesSource, exportName, `command type export ${exportName}`);
}

for (const requiredShape of [
  'type: "redraw-image"',
  "commandId: string",
  "sourceNodeId: string",
  "sourceImage: CanvasCommandImageSourceDiagnostic",
  "hasMaskPayload",
  "maskPayloadLength",
  "sourceSizeMatch",
  "generation:",
  "processMode",
  "lockUnmaskedPixels",
  "promptPresent",
  "promptLength",
  "placement",
  'kind: "right-of-source"',
  "runningResultNode",
  "history:",
  'runningLabel: "局部重绘中"',
  'successLabel: "局部重绘接出图片" | "局部重绘接出多张图片"',
  'mediaSource: "image_to_image"',
  "selection:",
  'after: "select-result-node"',
  "diagnosticMetadata",
  'visualOperation: "redraw"',
]) {
  assertIncludes(commandTypesSource, requiredShape, `RedrawImageCanvasCommand shape ${requiredShape}`);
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
  assertNotIncludes(commandTypesSource, dangerousConcept, "redraw command type safety");
}

for (const helperName of [
  "planRedrawCommandDryRun",
  "normalizeRedrawCommandMultiplier",
  "RedrawCommandDryRunDiagnostic",
  "RedrawCommandDryRunResult",
]) {
  assertIncludes(redrawDryRunSource, helperName, `redraw dry-run helper ${helperName}`);
}

for (const sideEffectNeedle of [
  "setState",
  "setNodes",
  "setEdges",
  "applyCanvasStateChange",
  "historyService",
  "showNotice",
  "fetch(",
  "resolveModelImageUrl",
  "prepareRemoteImageResultAsset",
  "buildImageRedrawRunningOperation",
  "buildImageRedrawSuccessOperation",
  "buildImageRedrawFailurePatch",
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
  assertNotIncludes(redrawDryRunSource, sideEffectNeedle, "redraw dry-run purity");
}

for (const leakNeedle of [
  "rawUrl",
  "base64",
  "Blob",
  "fullCommand",
  "fullNodeData",
  "sourceImageUrl:",
  "imageUrl:",
  "displayUrl",
  "objectUrl",
  "sourceUrl",
  "maskDataUrl",
]) {
  assertNotIncludes(redrawDryRunSource, leakNeedle, "redraw dry-run diagnostic safety");
}

for (const allowedDiagnosticField of [
  "sourceImageUrlKind",
  "sourceImageUrlLength",
  "hasSourceImageUrl",
  "maskWidth",
  "maskHeight",
  "sourceSizeMatch",
  "normalizedMultiplier",
  "requestedCount",
  "outputPlacementIntent",
]) {
  assertIncludes(redrawDryRunSource, allowedDiagnosticField, `safe redraw diagnostic field ${allowedDiagnosticField}`);
}

assertMatches(
  redrawDryRunSource,
  /sourceImageUrlKind:\s*getSafeImageUrlKind\(value\)/,
  "safe diagnostic should derive URL kind instead of exposing raw URL"
);
assertMatches(
  redrawDryRunSource,
  /sourceImageUrlLength:\s*value\.length/,
  "safe diagnostic should expose only URL length"
);

assertIncludes(
  workflowCanvasSource,
  "const { runImageRedraw } = useImageRedrawRunner({",
  "WorkflowCanvas should wire the redraw runner hook"
);
assertNotIncludes(workflowCanvasSource, "const runImageRedraw = useCallback(", "WorkflowCanvas should not keep local redraw runner");
const redrawStart = redrawRunnerSource.indexOf("const runImageRedraw = useCallback(");
const redrawEnd = redrawRunnerSource.indexOf("return { runImageRedraw };", redrawStart);
assert(redrawStart > 0 && redrawEnd > redrawStart, "redraw runner should still have an isolated runImageRedraw implementation");
const runImageRedrawSource = redrawRunnerSource.slice(redrawStart, redrawEnd);

assertIncludes(runImageRedrawSource, "await executeRedrawCommand({", "Phase 9 should delegate real redraw success execution");
assertIncludes(
  runImageRedrawSource,
  "buildRedrawCommandRunningOperation({",
  "Phase 9 should delegate redraw running operation construction"
);
assertIncludes(
  runImageRedrawSource,
  "buildRedrawCommandFailurePatch({",
  "Phase 9 should delegate redraw failure patch construction"
);
assertNotIncludes(
  runImageRedrawSource,
  "buildImageRedrawRunningOperation({",
  "Phase 9 should not build redraw running operation directly in WorkflowCanvas"
);
assertNotIncludes(
  runImageRedrawSource,
  "buildImageRedrawFailurePatch({",
  "Phase 9 should not build redraw failure patch directly in WorkflowCanvas"
);
assert(!runImageRedrawSource.includes("planRedrawCommandDryRun({"), "Phase 9 should keep dry-run out of production flow");

for (const executorNeedle of [
  "executeCanvasCommand",
  "executeRedrawCommand",
  "runCanvasCommand",
  "CanvasCommandExecutor",
  "useCanvasCommandExecutor",
]) {
  assertNotIncludes(redrawDryRunSource, executorNeedle, "no executor takeover");
}

for (const agentNeedle of ["useWorkflowAgent", "agent", "Agent", "toolCall", "canvas action adapter", "workflow-agent"]) {
  assertNotIncludes(redrawDryRunSource, agentNeedle, "no Agent integration");
}

console.log("redraw command types: ok");
console.log("redraw dry-run purity: ok");
console.log("redraw diagnostic safety: ok");
console.log("redraw runner keeps redraw dry-run out of production flow: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
