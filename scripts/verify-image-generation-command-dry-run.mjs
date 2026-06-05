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

const commandTypesSource = read("src/components/workflow/canvas-command-types.ts");
const dryRunSource = read("src/components/workflow/generation/image-generation-command-dry-run.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const imageGenerationRunnerSource = read("src/components/workflow/canvas-operations/use-image-generation-runner.ts");

for (const exportName of [
  "CanvasCommand",
  "GenerateImageCanvasCommand",
  "CanvasCommandDiagnosticUrlKind",
  "CanvasCommandImageSourceDiagnostic",
]) {
  assertIncludes(commandTypesSource, exportName, `command type export ${exportName}`);
}

for (const requiredShape of [
  'type: "generate-image"',
  "commandId: string",
  "targetNodeId: string",
  "targetNodeKind",
  "prompt:",
  "present: boolean",
  "length: number",
  "references:",
  "directReferenceCount",
  "referencedTextPromptCount",
  "referencedImageCount",
  "inputArtifactCount",
  "imageSources: CanvasCommandImageSourceDiagnostic[]",
  "generation:",
  "mode: \"text-to-image\" | \"image-to-image\"",
  "placement",
  'kind: "update-target-node"',
  "cancellation",
  "canCancel: true",
  "history:",
  'runningLabel: "图片生成中"',
  'successLabel: "生成图片" | "生成多张图片"',
  'mediaSource: "text_to_image" | "image_to_image"',
  "selection:",
  'after: "select-target-node"',
  "diagnosticMetadata",
  'visualOperation: "image-generation"',
]) {
  assertIncludes(commandTypesSource, requiredShape, `GenerateImageCanvasCommand shape ${requiredShape}`);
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
  assertNotIncludes(commandTypesSource, dangerousConcept, "image generation command type safety");
}

for (const helperName of [
  "planImageGenerationCommandDryRun",
  "normalizeImageGenerationCommandCount",
  "ImageGenerationCommandDryRunDiagnostic",
  "ImageGenerationCommandDryRunResult",
]) {
  assertIncludes(dryRunSource, helperName, `image generation dry-run helper ${helperName}`);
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
  "buildImageGenerationSuccessPayload",
  "buildImageGenerationSuccessOperation",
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
  assertNotIncludes(dryRunSource, sideEffectNeedle, "image generation dry-run purity");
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
  "promptPreview",
  "fullPrompt",
  "requestPayload",
  "historyPayload",
  "afterSnapshot",
]) {
  assertNotIncludes(dryRunSource, leakNeedle, "image generation dry-run diagnostic safety");
}

for (const allowedDiagnosticField of [
  "referenceImageUrlKinds",
  "referenceImageUrlLengths",
  "promptPresent",
  "promptLength",
  "requestedCount",
  "referenceImageCount",
  "inputArtifactCount",
  "historySource",
  "outputPlacementIntent",
]) {
  assertIncludes(dryRunSource, allowedDiagnosticField, `safe image generation diagnostic field ${allowedDiagnosticField}`);
}

assertIncludes(
  workflowCanvasSource,
  'from "./canvas-operations/use-image-generation-runner"',
  "WorkflowCanvas should import image generation runner hook"
);
assertNotIncludes(
  workflowCanvasSource,
  'from "./generation/image-generation-command-executor"',
  "WorkflowCanvas should not import image generation executor directly"
);

const generationStart = imageGenerationRunnerSource.indexOf("const runImageGeneration = useCallback(");
const generationEnd = imageGenerationRunnerSource.indexOf("  return { runImageGeneration };", generationStart);
assert(generationStart > 0 && generationEnd > generationStart, "image generation runner should have an isolated runImageGeneration implementation");
const runImageGenerationSource = imageGenerationRunnerSource.slice(generationStart, generationEnd);
const runningPatchStart = runImageGenerationSource.indexOf("imageGenerationControllersRef.current.set");
const runningPatchEnd = runImageGenerationSource.indexOf("const historySource = resolvedImageUrls.length", runningPatchStart);
assert(runningPatchStart > 0 && runningPatchEnd > runningPatchStart, "runImageGeneration should have an isolated running patch section");
const runningPatchSource = runImageGenerationSource.slice(runningPatchStart, runningPatchEnd);
const failurePatchStart = runImageGenerationSource.indexOf("const { patchNodes: patchFailureNodes }");
const failurePatchEnd = runImageGenerationSource.indexOf("showNotice(finalMessageSafe)", failurePatchStart);
assert(failurePatchStart > 0 && failurePatchEnd > failurePatchStart, "runImageGeneration should have an isolated failure patch section");
const failurePatchSource = runImageGenerationSource.slice(failurePatchStart, failurePatchEnd);

assertIncludes(runImageGenerationSource, "await executeImageGenerationCommand({", "Phase 7-6 should delegate image generation payload execution");
assertIncludes(
  runningPatchSource,
  "buildImageGenerationCommandRunningStatePatch({",
  "Phase 7-6 should delegate running patch construction"
);
assertIncludes(runningPatchSource, "setNodes(patchRunningNodes)", "Phase 7-6 should keep running patch application in WorkflowCanvas");
assertNotIncludes(runningPatchSource, "current.map((currentNode)", "Phase 7-6 should not build running patch inline");
assertIncludes(
  failurePatchSource,
  "buildImageGenerationCommandFailureStatePatch({",
  "Phase 7-6 should delegate failure patch construction"
);
assertIncludes(failurePatchSource, "setNodes(patchFailureNodes)", "Phase 7-6 should keep failure patch application in WorkflowCanvas");
assertNotIncludes(failurePatchSource, "current.map((currentNode)", "Phase 7-6 should not build failure patch inline");
assertIncludes(
  runImageGenerationSource,
  "buildImageGenerationCommandSuccessOperation({",
  "Phase 7-6 should delegate success operation construction"
);
assertNotIncludes(
  runImageGenerationSource,
  "buildImageGenerationSuccessOperation({",
  "Phase 7-6 should not build success operation directly in WorkflowCanvas"
);
assertIncludes(runImageGenerationSource, "historyService.createHistoryItem", "Phase 7-6 should keep history writes in WorkflowCanvas");
assertIncludes(runImageGenerationSource, "historyService.updateHistoryItem", "Phase 7-6 should keep failure history writes in WorkflowCanvas");
assertIncludes(runImageGenerationSource, "applyCanvasStateChange(operation.historyLabel", "Phase 7-6 should keep canvas commit in WorkflowCanvas");
assert(!runImageGenerationSource.includes("planImageGenerationCommandDryRun({"), "Phase 7-6 should not add runtime dry-run logging yet");

for (const executorNeedle of [
  "executeImageGenerationCommand",
  "executeCanvasCommand",
  "runCanvasCommand",
  "CanvasCommandExecutor",
  "useCanvasCommandExecutor",
]) {
  assertNotIncludes(dryRunSource, executorNeedle, "no executor takeover");
}

for (const agentNeedle of ["useWorkflowAgent", "agent", "Agent", "toolCall", "canvas action adapter", "workflow-agent"]) {
  assertNotIncludes(dryRunSource, agentNeedle, "no Agent integration");
}

console.log("image generation command types: ok");
console.log("image generation dry-run purity: ok");
console.log("image generation diagnostic safety: ok");
console.log("WorkflowCanvas keeps image generation dry-run out of production flow: ok");
console.log("no executor takeover: ok");
console.log("no Agent integration: ok");
