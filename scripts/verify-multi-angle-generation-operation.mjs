import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "multi-angle-generation-operation");
const operationPath = path.join(
  repoRoot,
  "src",
  "components",
  "workflow",
  "multi-angle",
  "multi-angle-generation-operation.ts"
);
const lifecyclePath = path.join(
  repoRoot,
  "src",
  "components",
  "workflow",
  "multi-angle",
  "multi-angle-generation-lifecycle.ts"
);
const frameSizePath = path.join(
  repoRoot,
  "src",
  "components",
  "workflow",
  "canvas-core",
  "canvas-image-frame-size.ts"
);

await mkdir(outputDir, { recursive: true });
for (const [sourcePath, outputName] of [
  [frameSizePath, "canvas-image-frame-size.mjs"],
  [operationPath, "multi-angle-generation-operation.mjs"],
  [lifecyclePath, "multi-angle-generation-lifecycle.mjs"],
]) {
  const source = await readFile(sourcePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName: path.basename(sourcePath),
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  );
  assert.equal(errors.length, 0, `${sourcePath} should transpile without syntax errors`);
  const outputSource = transpiled.outputText.replace(
    'from "../canvas-core/canvas-image-frame-size";',
    'from "./canvas-image-frame-size.mjs";'
  );
  await writeFile(path.join(outputDir, outputName), outputSource, "utf8");
}

const operationModule = await import(
  `${pathToFileURL(path.join(outputDir, "multi-angle-generation-operation.mjs")).href}?v=${Date.now()}`
);
const lifecycleModule = await import(
  `${pathToFileURL(path.join(outputDir, "multi-angle-generation-lifecycle.mjs")).href}?v=${Date.now()}`
);

function createImageNode(position, index) {
  return {
    id: `result-${index}`,
    type: "workflow",
    position,
    selected: false,
    data: {
      kind: "image",
      title: "Image",
      eyebrow: "IMAGE",
      suggestions: [],
      references: [],
      inputs: [{ id: "upstream", label: "upstream", kind: "any", multiple: true, required: false, sourceNodeIds: [] }],
      outputs: [{ id: "image", label: "image", kind: "image", artifactIds: [] }],
      artifacts: [],
      history: [],
      status: "idle",
      params: {
        prompt: "",
        model: "gpt-image-2",
        aspectRatio: "1:1",
        quality: "high",
        resolution: "1k",
        cameraControl: false,
        panorama: false,
        multiplier: "1x",
        price: "0",
      },
    },
  };
}

const sourceNode = {
  ...createImageNode({ x: 100, y: 80 }, 0),
  id: "source-1",
  selected: true,
  data: {
    ...createImageNode({ x: 100, y: 80 }, 0).data,
    title: "源图",
    params: {
      ...createImageNode({ x: 100, y: 80 }, 0).data.params,
      model: "nano-banana-pro",
      providerId: "provider-1",
      sourceImageUrl: "blob:source",
      sourceImageName: "source.png",
      sourceImageArtifactId: "source-artifact",
      sourceImageWidth: 1120,
      sourceImageHeight: 916,
      aspectRatio: "5:4",
      displayImageWidth: 360,
      displayImageHeight: 294,
    },
  },
};
const beforeSnapshot = {
  nodes: [sourceNode],
  edges: [],
  selection: { selectedNodeId: sourceNode.id, selectedNodeIds: [sourceNode.id], selectedEdgeIds: [] },
  canvasGroups: [],
  canvasAssetRefs: [],
};
const editorValue = {
  camera: { yaw: 60, pitch: 20, distance: 3.2, fov: 70, roll: 0 },
  presetId: "custom",
  userPrompt: "保持标签清晰",
  model: "nano-banana-pro",
  providerId: "provider-1",
  count: 2,
  resolution: "2k",
};
const results = [1, 2].map((index) => ({
  sourceUrl: `https://example.com/result-${index}.png`,
  displayUrl: `blob:result-${index}`,
  assetId: `asset-${index}`,
  storage: "indexeddb",
  width: 1280,
  height: 1024,
  storageSucceeded: true,
  fallbackUsed: false,
  diagnostics: {
    imageName: `result-${index}.png`,
    dimensionsRead: true,
    dimensionsReadFailed: false,
    storageFailed: false,
  },
  imageName: `result-${index}.png`,
  completedAt: `2026-07-17T00:00:0${index}.000Z`,
}));

const lifecycleCommonInput = {
  activeCanvasId: "canvas-1",
  sourceNode,
  sourceImageParams: sourceNode.data.params,
  safeSourceImageUrl: "/api/asset-media/source.png",
  editorValue,
  prompt: "multi-angle prompt",
  outputSize: { aspectRatio: "5:4", resolution: "2k", source: "natural-size" },
  requestedCount: 2,
  runId: "run-multi-angle-lifecycle-1",
  startedAt: "2026-07-17T00:00:00.000Z",
};
const createSnapshot = (nodes, edges, selection) => ({
  nodes,
  edges,
  selection,
  canvasGroups: [],
  canvasAssetRefs: [],
});
const startOperation = lifecycleModule.buildMultiAngleGenerationStartOperation({
  ...lifecycleCommonInput,
  beforeSnapshot,
  generatedAt: 900,
  resultNodeGap: 76,
  createImageNode,
  addResultEdge: (edge, edges) => [...edges, edge],
  ensureReferenceForResultEdge: (nodes) => nodes,
  createSnapshot,
});

assert.equal(startOperation.afterSnapshot.nodes.length, 3);
assert.equal(startOperation.placeholderNodes.length, 2);
assert.deepEqual(startOperation.placeholderNodeIds, ["result-1", "result-2"]);
assert.equal(startOperation.edges.length, 2);
assert.equal(startOperation.placeholderNodes[0].data.status, "running");
assert.equal(startOperation.placeholderNodes[0].data.canCancelGeneration, true);
assert.equal(startOperation.placeholderNodes[0].data.params.resolution, "2k");
assert.equal(startOperation.placeholderNodes[0].data.params.aspectRatio, "5:4");
assert.equal(startOperation.historyItemPayloads[0].payload.status, "running");
assert.equal(startOperation.afterSnapshot.selection.selectedNodeId, "result-1");

const liveSnapshot = createSnapshot(
  startOperation.afterSnapshot.nodes.map((node) => ({
    ...node,
    selected: node.id === sourceNode.id,
  })),
  startOperation.afterSnapshot.edges,
  { selectedNodeId: sourceNode.id, selectedNodeIds: [sourceNode.id], selectedEdgeIds: [] }
);
const successOperation = lifecycleModule.buildMultiAngleGenerationSuccessOperation({
  ...lifecycleCommonInput,
  currentSnapshot: liveSnapshot,
  generatedAt: 1000,
  placeholderNodeIds: startOperation.placeholderNodeIds,
  results,
  createSnapshot,
});

assert.equal(successOperation.afterSnapshot.nodes.length, 3, "success must update placeholders in place");
assert.deepEqual(successOperation.resultNodeIds, startOperation.placeholderNodeIds);
assert.equal(successOperation.resultNodes[0].position.x, startOperation.placeholderNodes[0].position.x);
assert.equal(successOperation.resultNodes[0].data.status, "success");
assert.equal(successOperation.resultNodes[0].data.canCancelGeneration, false);
assert.equal(successOperation.resultNodes[0].data.params.sourceImageUrl, "blob:result-1");
assert.equal(successOperation.resultNodes[0].data.params.resolution, "2k");
assert.equal(successOperation.historyItemPayloads[1].payload.params.resolution, "2k");
assert.equal(
  successOperation.afterSnapshot.selection.selectedNodeId,
  sourceNode.id,
  "completion must preserve the user's live selection"
);

const partialOperation = lifecycleModule.buildMultiAngleGenerationSuccessOperation({
  ...lifecycleCommonInput,
  currentSnapshot: startOperation.afterSnapshot,
  generatedAt: 1000,
  placeholderNodeIds: startOperation.placeholderNodeIds,
  results: results.slice(0, 1),
  createSnapshot,
});
assert.deepEqual(partialOperation.missingResultNodeIds, ["result-2"]);
assert.equal(partialOperation.afterSnapshot.nodes.find((node) => node.id === "result-2").data.status, "error");
assert.equal(partialOperation.historyFailurePatches[0].patch.status, "failed");

const failureOperation = lifecycleModule.buildMultiAngleGenerationFailureOperation({
  currentSnapshot: startOperation.afterSnapshot,
  placeholderNodeIds: startOperation.placeholderNodeIds,
  inputArtifactIds: ["source-artifact"],
  runId: lifecycleCommonInput.runId,
  startedAt: lifecycleCommonInput.startedAt,
  completedAt: "2026-07-17T00:00:10.000Z",
  message: "multi-angle failed",
  cancelled: false,
  createSnapshot,
});
assert.equal(failureOperation.affectedNodeIds.length, 2);
assert.equal(failureOperation.afterSnapshot.nodes.find((node) => node.id === "result-1").data.status, "error");
assert.equal(failureOperation.historyPatches[0].patch.status, "failed");

const lifecycleSource = await readFile(lifecyclePath, "utf8");
for (const forbiddenToken of ["applyCanvasStateChange", "commitCanvasHistory", "canvasHistory"]) {
  assert.equal(
    lifecycleSource.includes(forbiddenToken),
    false,
    `lifecycle operation must not touch canvas undo/redo via ${forbiddenToken}`
  );
}

const operation = operationModule.buildMultiAngleGenerationOperation({
  activeCanvasId: "canvas-1",
  beforeSnapshot,
  sourceNode,
  sourceImageParams: sourceNode.data.params,
  safeSourceImageUrl: "/api/asset-media/source.png",
  editorValue,
  prompt: "multi-angle prompt",
  outputSize: { aspectRatio: "5:4", resolution: "2k", source: "natural-size" },
  requestedCount: 2,
  generatedAt: 1000,
  runId: "run-multi-angle-1",
  startedAt: "2026-07-17T00:00:00.000Z",
  resultNodeGap: 76,
  results,
  createImageNode,
  addResultEdge: (edge, edges) => [...edges, edge],
  ensureReferenceForResultEdge: (nodes) => nodes,
  createSnapshot: (nodes, edges, selection) => ({
    nodes,
    edges,
    selection,
    canvasGroups: [],
    canvasAssetRefs: [],
  }),
});

assert.equal(operation.actualResultCount, 2);
assert.equal(operation.resultNodes.length, 2);
assert.equal(operation.edges.length, 2);
assert.equal(operation.historyItemPayloads.length, 2);
assert.equal(operation.afterSnapshot.nodes.length, 3);
assert.equal(operation.afterSnapshot.nodes[0].data.params.sourceImageUrl, "blob:source", "source node must remain unchanged");
assert.equal(operation.resultNodes[0].position.x, 536);
assert.equal(operation.resultNodes[1].position.x, 972);
assert.equal(operation.resultNodes[0].data.params.sourceImageUrl, "blob:result-1");
assert.equal(operation.resultNodes[0].data.params.providerId, "provider-1");
assert.equal(operation.resultNodes[0].data.params.multiplier, "2x");
assert.equal(operation.resultNodes[0].data.params.resolution, "2k");
assert.equal(operation.resultNodes[0].data.params.displayImageHeight, 288);
assert.equal(operation.resultNodes[0].data.visualOperation, "multi-angle");
assert.equal(operation.resultNodes[0].data.artifacts[0].metadata.presetId, "custom");
assert.equal(operation.historyItemPayloads[1].payload.source, "image_to_image");
assert.equal(operation.historyItemPayloads[1].payload.params.resolution, "2k");
assert.equal(operation.afterSnapshot.selection.selectedNodeId, operation.resultNodes[0].id);

const runnerSource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "canvas-operations", "use-image-multi-angle-runner.ts"),
  "utf8"
);
for (const token of [
  "stabilizeWorkflowImageNodeSource",
  "requestMultiAngleGeneration",
  "prepareRemoteImageResultAsset",
  "buildMultiAngleGenerationOperation",
  "historyService.createHistoryItem",
  "applyCanvasStateChange",
  "AbortController",
]) {
  assert.equal(runnerSource.includes(token), true, `runner should include ${token}`);
}
for (const forbiddenToken of ["/api/ai/image", "run_desktop_ai_image", "setActiveMultiAngleNodeId"]) {
  assert.equal(runnerSource.includes(forbiddenToken), false, `runner should not include ${forbiddenToken}`);
}

const overlaySource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "multi-angle", "MultiAngleEditorOverlay.tsx"),
  "utf8"
);
for (const token of ["onGenerate", "onCancel", "submitGeneration", "正在生成多角度图片", "role=\"alert\""]) {
  assert.equal(overlaySource.includes(token), true, `overlay should include ${token}`);
}

const canvasSource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "WorkflowCanvas.tsx"),
  "utf8"
);
assert.equal(canvasSource.includes("useImageMultiAngleRunner"), true);
assert.equal(canvasSource.includes("runImageMultiAngle({ nodeId: multiAngleEditorNode.id"), true);
assert.equal(canvasSource.includes("onCancel: cancelImageMultiAngle"), true);

console.log("multi-angle generation operation verification passed");
