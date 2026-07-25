import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "control-map-result-operation");
const require = createRequire(import.meta.url);

const transpileTargets = [
  ["src/components/workflow/canvas-assets.ts", "canvas-assets.js"],
  ["src/components/workflow/canvas-groups.ts", "canvas-groups.js"],
  ["src/components/workflow/canvas-history.ts", "canvas-history.js"],
  ["src/components/workflow/control-map/control-map-contract.ts", "control-map/control-map-contract.js"],
  ["src/components/workflow/control-map/control-map-node-constants.ts", "control-map/control-map-node-constants.js"],
  ["src/components/workflow/control-map/control-map-result-operation.ts", "control-map/control-map-result-operation.js"],
  ["src/components/workflow/workflow-data.ts", "workflow-data.js"],
  ["src/components/workflow/workflow-reference-sync.ts", "workflow-reference-sync.js"],
];

await Promise.all(
  transpileTargets.map(async ([sourceRelativePath, outputRelativePath]) => {
    const source = await readFile(path.join(repoRoot, sourceRelativePath), "utf8");
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: path.basename(sourceRelativePath),
      reportDiagnostics: true,
    });
    assert.equal(
      transpiled.diagnostics?.length ?? 0,
      0,
      `${sourceRelativePath} should transpile without diagnostics`
    );
    const outputPath = path.join(outputDir, outputRelativePath);
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, transpiled.outputText, "utf8");
  })
);

const canvasHistory = require(path.join(outputDir, "canvas-history.js"));
const operationModule = require(path.join(outputDir, "control-map", "control-map-result-operation.js"));
const workflowData = require(path.join(outputDir, "workflow-data.js"));
const referenceSync = require(path.join(outputDir, "workflow-reference-sync.js"));

const sourceBaseNode = workflowData.createWorkflowNode("image", { x: 0, y: 40 }, 0);
const sourceArtifact = {
  id: "source-image-asset",
  kind: "image",
  label: "source.png",
  createdAt: "2026-07-25T03:00:00.000Z",
  sourceNodeId: sourceBaseNode.id,
  sourceOutputId: "image",
  url: "/api/asset-media/source.png",
  width: 1024,
  height: 768,
};
const sourceImageNode = {
  ...sourceBaseNode,
  data: {
    ...sourceBaseNode.data,
    status: "success",
    params: {
      ...sourceBaseNode.data.params,
      sourceImageUrl: sourceArtifact.url,
      sourceImageName: sourceArtifact.label,
      sourceImageArtifactId: sourceArtifact.id,
      sourceImageWidth: sourceArtifact.width,
      sourceImageHeight: sourceArtifact.height,
    },
    artifacts: [sourceArtifact],
    outputs: sourceBaseNode.data.outputs.map((output) =>
      output.id === "image" ? { ...output, artifactIds: [sourceArtifact.id] } : output
    ),
  },
};
const controlMapBaseNode = workflowData.createWorkflowNode("control-map", { x: 520, y: 40 }, 1);
const inputEdge = {
  id: "edge-source-control-map",
  source: sourceImageNode.id,
  sourceHandle: "right",
  target: controlMapBaseNode.id,
  targetHandle: "left",
  type: "workflow",
  animated: false,
};
const connectedNodes = referenceSync.syncNodeReferencesWithEdges(
  [sourceImageNode, controlMapBaseNode],
  [inputEdge]
);
const controlMapNode = connectedNodes.find((node) => node.id === controlMapBaseNode.id);
const beforeSnapshot = canvasHistory.createCanvasSnapshot(
  connectedNodes,
  [inputEdge],
  {
    selectedNodeId: controlMapNode.id,
    selectedNodeIds: [controlMapNode.id],
    selectedEdgeIds: [],
  }
);

const result = {
  assetId: "control-map-result-asset",
  displayUrl: "blob:control-map-result",
  imageName: "depth-control-map.png",
  width: 1024,
  height: 768,
  runtimeName: "depth-anything-v2-small",
  storage: "indexeddb",
  mimeType: "image/png",
  sizeBytes: 345678,
};
const operation = operationModule.buildControlMapResultOperation({
  activeCanvasId: "control-map-operation-canvas",
  beforeSnapshot,
  controlMapNode,
  sourceImageNode,
  processor: "depth",
  result,
  generatedAt: 1784948400000,
  runId: "run-control-map-depth-1",
  startedAt: "2026-07-25T03:00:00.000Z",
  completedAt: "2026-07-25T03:00:02.000Z",
  createImageNode: (position, index) => workflowData.createWorkflowNode("image", position, index),
  addResultEdge: (edge, edges) => [...edges, edge],
  createSnapshot: (nodes, edges, selection) => canvasHistory.createCanvasSnapshot(nodes, edges, selection),
});

assert.equal(operation.afterSnapshot.nodes.length, 3, "the operation should create one result node");
assert.equal(operation.afterSnapshot.edges.length, 2, "the operation should create one result edge");
assert.equal(operation.resultNode.type, "workflowNode", "the result must be a normal workflow image node");
assert.equal(operation.resultNode.data.kind, "image", "the result must keep normal image-node behavior");
assert.equal(operation.resultNode.data.status, "success");
assert.equal(operation.resultNode.data.params.sourceImageArtifactId, result.assetId);
assert.equal(operation.resultNode.data.params.sourceImageUrl, result.displayUrl);
assert.equal(operation.resultNode.data.params.model, result.runtimeName);
assert.equal(operation.resultNode.data.params.price, "本地");
assert.deepEqual(operation.resultNode.data.references, [], "result edges must not become Agent references");
assert.deepEqual(operation.resultNode.data.outputs[0].artifactIds, [result.assetId]);
assert.equal(operation.resultNode.data.artifacts[0].metadata.visualOperation, "control-map");
assert.equal(operation.resultNode.data.artifacts[0].metadata.processor, "depth");

assert.equal(operation.resultEdge.source, controlMapNode.id);
assert.equal(operation.resultEdge.target, operation.resultNode.id);
assert.equal(operation.resultEdge.sourceHandle, "right");
assert.equal(operation.resultEdge.targetHandle, "left");
assert.equal(operation.controlMapNode.data.status, "success");
assert.deepEqual(operation.controlMapNode.data.params, { processor: "depth" });
assert.deepEqual(operation.controlMapNode.data.outputs[0].artifactIds, [result.assetId]);
assert.equal(operation.controlMapNode.data.history.at(-1).id, "run-control-map-depth-1");
assert.deepEqual(operation.controlMapNode.data.history.at(-1).inputArtifactIds, [sourceArtifact.id]);
assert.deepEqual(operation.controlMapNode.data.history.at(-1).outputArtifactIds, [result.assetId]);
assert.equal(operation.afterSnapshot.selection.selectedNodeId, operation.resultNode.id);
assert.equal(
  referenceSync.validateEdgeReferenceConsistency(
    operation.afterSnapshot.nodes,
    operation.afterSnapshot.edges
  ).issueCount,
  0,
  "the automatic result edge must preserve reference consistency"
);

assert.equal(operation.historyItemPayload.canvasId, "control-map-operation-canvas");
assert.equal(operation.historyItemPayload.source, "image_to_image");
assert.equal(operation.historyItemPayload.nodeId, operation.resultNode.id);
assert.equal(operation.historyItemPayload.assetId, result.assetId);
assert.equal(operation.historyItemPayload.params.processor, "depth");

const committedHistory = canvasHistory.commitCanvasHistoryAction(
  canvasHistory.createCanvasHistoryState(),
  "生成控制图",
  beforeSnapshot,
  operation.afterSnapshot
);
assert.equal(committedHistory.undoStack.length, 1, "the whole result commit should be one undo step");
const undoResult = canvasHistory.undoCanvasHistory(committedHistory);
assert.equal(undoResult.snapshot.nodes.length, 2, "undo should remove the result node");
assert.equal(undoResult.snapshot.edges.length, 1, "undo should remove the automatic result edge");
const redoResult = canvasHistory.redoCanvasHistory(undoResult.state);
assert.equal(redoResult.snapshot.nodes.length, 3, "redo should restore the result node");
assert.equal(redoResult.snapshot.edges.length, 2, "redo should restore the automatic result edge");

const document = workflowData.buildWorkflowDocument({
  id: "control-map-operation-canvas",
  name: "Control Map Operation",
  nodes: operation.afterSnapshot.nodes,
  edges: operation.afterSnapshot.edges,
  viewport: { x: 0, y: 0, zoom: 1 },
});
const restoredDocument = workflowData.normalizeWorkflowDocument(JSON.parse(JSON.stringify(document)));
const restoredResultNode = restoredDocument.nodes.find((node) => node.id === operation.resultNode.id);
const restoredControlMapNode = restoredDocument.nodes.find((node) => node.id === controlMapNode.id);
assert.equal(restoredResultNode.data.kind, "image");
assert.equal(restoredResultNode.data.params.sourceImageArtifactId, result.assetId);
assert.deepEqual(restoredControlMapNode.data.outputs[0].artifactIds, [result.assetId]);
assert.equal(restoredDocument.edges.length, 2, "save and restore should keep both edges");

assert.throws(
  () =>
    operationModule.buildControlMapResultOperation({
      activeCanvasId: "control-map-operation-canvas",
      beforeSnapshot: { ...beforeSnapshot, edges: [] },
      controlMapNode,
      sourceImageNode,
      processor: "depth",
      result,
      generatedAt: 1784948400000,
      runId: "run-control-map-depth-invalid",
      startedAt: "2026-07-25T03:00:00.000Z",
      completedAt: "2026-07-25T03:00:02.000Z",
      createImageNode: (position, index) => workflowData.createWorkflowNode("image", position, index),
      addResultEdge: (edge, edges) => [...edges, edge],
      createSnapshot: (nodes, edges, selection) => canvasHistory.createCanvasSnapshot(nodes, edges, selection),
    }),
  /control-map-result-source-not-connected/,
  "disconnected nodes must not create a result"
);

const commitHookSource = await readFile(
  path.join(
    repoRoot,
    "src",
    "components",
    "workflow",
    "canvas-operations",
    "use-control-map-result-commit.ts"
  ),
  "utf8"
);
assert.match(commitHookSource, /applyCanvasStateChange\("生成控制图"/);
assert.match(commitHookSource, /createHistoryItem\(operation\.historyItemPayload\)/);
assert.match(commitHookSource, /createWorkflowNode\("image"/);
assert.equal(
  commitHookSource.includes("CONTROL_MAP_RUN_REQUEST_EVENT"),
  false,
  "Phase 3 must not connect the unfinished runtime event path"
);

console.log("control-map result operation verification passed");
