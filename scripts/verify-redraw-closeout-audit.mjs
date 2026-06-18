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

function assertOccurrenceCount(source, needle, expectedCount, label) {
  let count = 0;
  let cursor = -1;

  while (true) {
    const index = source.indexOf(needle, cursor + 1);
    if (index < 0) break;
    count += 1;
    cursor = index;
  }

  assert.equal(count, expectedCount, `${label} expected ${expectedCount} occurrence(s) of ${needle}, found ${count}`);
}

function assertInOrder(source, needles, label) {
  let cursor = -1;

  for (const needle of needles) {
    const index = source.indexOf(needle, cursor + 1);
    assert(index > cursor, `${label} order is invalid or missing: ${needle}`);
    cursor = index;
  }
}

function getBetween(source, startNeedle, endNeedle, label) {
  const start = source.indexOf(startNeedle);
  assert(start >= 0, `${label} start is missing: ${startNeedle}`);
  const end = source.indexOf(endNeedle, start + startNeedle.length);
  assert(end > start, `${label} end is missing: ${endNeedle}`);
  return source.slice(start, end);
}

const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const redrawRunnerSource = read("src/components/workflow/canvas-operations/use-image-redraw-runner.ts");
const redrawExecutorSource = read("src/components/workflow/redraw/redraw-command-executor.ts");
const redrawDryRunSource = read("src/components/workflow/redraw/redraw-command-dry-run.ts");

assertIncludes(
  workflowCanvasSource,
  "const { runImageRedraw } = useImageRedrawRunner({",
  "WorkflowCanvas redraw runner hook wiring"
);
assertNotIncludes(workflowCanvasSource, "const runImageRedraw = useCallback(", "WorkflowCanvas local redraw runner");
const runImageRedrawSource = getBetween(
  redrawRunnerSource,
  "const runImageRedraw = useCallback(",
  "return { runImageRedraw };",
  "image redraw runner"
);

for (const delegatedNeedle of [
  "buildRedrawCommandRunOptions({",
  "buildRedrawCommandResultNodePosition({",
  "buildRedrawCommandRunningOperation({",
  "buildRedrawCommandRequestParams({",
  "await executeRedrawCommand({",
  "buildRedrawCommandSuccessHistoryWriteRequests({",
  "buildRedrawCommandFailureHistoryPatch({",
  "buildRedrawCommandFailurePatch({",
]) {
  assertOccurrenceCount(runImageRedrawSource, delegatedNeedle, 1, `redraw delegated stage ${delegatedNeedle}`);
}

assertInOrder(
  runImageRedrawSource,
  [
    "const { runOptions } = buildRedrawCommandRunOptions({",
    "const { resultNodePosition } = buildRedrawCommandResultNodePosition({",
    "const { operation: runningOperation } = buildRedrawCommandRunningOperation({",
    "setNodes(runningNodes)",
    "historyService.createHistoryItem(runningOperation.runningHistoryItemPayload)",
    "const { requestParams } = buildRedrawCommandRequestParams({",
    "const { operation: successOperation } = await executeRedrawCommand({",
    "const { requests: successHistoryWriteRequests } = buildRedrawCommandSuccessHistoryWriteRequests({",
    "applyCanvasStateChange(successOperation.historyLabel",
    "} catch (error) {",
    "buildRedrawCommandFailureHistoryPatch({",
    "buildRedrawCommandFailurePatch({",
    "showNotice(message)",
  ],
  "redraw caller/executor closeout order"
);

for (const callerBoundaryNeedle of [
  "getCurrentCanvasSnapshot()",
  "await stabilizeWorkflowImageNodeSource(generationTargetNode)",
  "shouldKeepRedrawOverlayAfterSubmit({",
  "nodesRef.current = runningNodes",
  "edgesRef.current = runningOperation.runningEdges",
  "setNodes(runningNodes)",
  "setEdges(runningOperation.runningEdges)",
  "selectionRef.current =",
  "setSelectedNodeId(generationTargetNode.id)",
  "setSelectedNodeIds([generationTargetNode.id])",
  "setSelectedEdgeIds([])",
  "setSelectedGroupId(null)",
  "historyService.createHistoryItem",
  "historyService.updateHistoryItem",
  "clearHistoryListCache()",
  "refreshHistory({ force: true })",
  "applyCanvasStateChange(successOperation.historyLabel",
  "showNotice(runningOperation.noticeMessage",
  "showNotice(successOperation.noticeMessage",
  "showNotice(message)",
  "model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model)",
  "modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model)",
]) {
  assertIncludes(runImageRedrawSource, callerBoundaryNeedle, `redraw caller-owned boundary ${callerBoundaryNeedle}`);
}

for (const shellAdapterBoundaryNeedle of [
  "adapters: {",
  "runningOperationBuilderAdapter: {",
  "successOperationBuilderAdapter: {",
  "failurePatchBuilderAdapter: {",
  "modelImageAdapter: {",
  "apiAdapter: {",
  "resultAssetAdapter: {",
  'createImageNode: (position, index) => createWorkflowNode("image", position, index)',
  "addRedrawEdge: (redrawEdge, currentEdges) => addEdge(redrawEdge, currentEdges)",
  "ensureReferenceForRedrawEdge: ensureReferenceForEdge",
  "createSnapshot: (snapshotNodes, snapshotEdges, selection) =>",
  "createCanvasSnapshotRef.current(snapshotNodes, snapshotEdges, selection)",
  "resolveModelImageUrl",
  "resolvePixelLockSourceImageUrl",
  "readImageDimensions",
  "trackAssetObjectUrl",
  "upsertNodeArtifact",
  "upsertNodeHistoryEntry",
  "updateNodeOutputArtifacts",
]) {
  assertIncludes(runImageRedrawSource, shellAdapterBoundaryNeedle, `redraw shell adapter boundary ${shellAdapterBoundaryNeedle}`);
}

for (const movedOutNeedle of [
  'fetch("/api/ai/image"',
  "const payload =",
  "seenGeneratedUrls",
  "prepareRemoteImageResultAsset",
  "buildImageRedrawRunningOperation({",
  "buildImageRedrawSuccessOperation({",
  "buildImageRedrawFailurePatch({",
  "createHistorySuccessWriteRequest(",
  "successOperation.historyItemPayloads.map",
  ".updateHistoryItem(primaryHistoryId, {",
  "ratio: getImageRatioForRequest(imageParams)",
  "count: getImageCountForRequest(redrawMultiplier)",
  "input.prompt.trim()",
  "input.processMode === \"manual\"",
  "redrawProcessMode === \"auto\"",
  "redrawPixelLockMetadata",
  "normalizeRedrawImageMultiplier(",
  "resultNodePosition: getRedrawResultNodePosition(generationTargetNode, imageParams)",
  "quality: imageParams.quality",
  "resolution: imageParams.resolution",
  "RedrawOperationImageInput",
]) {
  assertNotIncludes(runImageRedrawSource, movedOutNeedle, `redraw moved-out execution detail ${movedOutNeedle}`);
}

for (const executorOwnedNeedle of [
  "buildRedrawCommandRunOptions",
  "normalizeRedrawCommandProcessMode",
  "normalizeRedrawCommandMultiplier",
  "buildRedrawCommandResultNodePosition",
  "getRedrawCommandClampedResultWidth",
  "buildRedrawCommandRequestParams",
  "getRedrawCommandRatioForRequest",
  "getRedrawCommandCountForRequest",
  "requestRedrawWithAiImageBridge",
  "normalizeGeneratedImages",
  "buildImageRedrawSuccessOperation",
  "buildImageRedrawFailurePatch",
  "buildRedrawCommandSuccessHistoryWriteRequests",
  "buildRedrawCommandFailureHistoryPatch",
]) {
  assertIncludes(redrawExecutorSource, executorOwnedNeedle, `redraw executor-owned closeout ${executorOwnedNeedle}`);
}

for (const executorForbiddenNeedle of [
  "applyCanvasStateChange",
  "historyService",
  "historyListCacheRef",
  "refreshHistory",
  "setNodes",
  "setEdges",
  "selectionRef",
  "setActiveRedrawNodeId",
  "activeModal",
  "getImageModelId",
  "getImageModelConfigId",
]) {
  assertNotIncludes(redrawExecutorSource, executorForbiddenNeedle, `redraw executor must not own shell boundary ${executorForbiddenNeedle}`);
}

assertIncludes(redrawDryRunSource, "planRedrawCommandDryRun", "redraw closeout keeps dry-run planning in place");
assertNotIncludes(workflowCanvasSource, "executeRedrawCommandPilot", "WorkflowCanvas must not call redraw pilot");
assertNotIncludes(workflowCanvasSource, "executeRedrawCommandDryRunIntegration", "WorkflowCanvas must not call redraw dry-run integration");
assertNotIncludes(redrawRunnerSource, "executeRedrawCommandPilot", "redraw runner must not call redraw pilot");
assertNotIncludes(redrawRunnerSource, "executeRedrawCommandDryRunIntegration", "redraw runner must not call redraw dry-run integration");
assertNotIncludes(workflowCanvasSource, 'from "./redraw/redraw-operation"', "WorkflowCanvas must not import redraw operation directly");

console.log("redraw closeout delegated stages: ok");
console.log("redraw closeout caller-owned shell boundaries: ok");
console.log("redraw closeout shell adapter boundaries: ok");
console.log("redraw closeout moved-out execution details: ok");
console.log("redraw closeout complete: ok");
