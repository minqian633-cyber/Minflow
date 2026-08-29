import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "control-map-node-foundation");
const require = createRequire(import.meta.url);

const transpileTargets = [
  ["src/components/workflow/canvas-assets.ts", "canvas-assets.js"],
  ["src/components/workflow/canvas-groups.ts", "canvas-groups.js"],
  ["src/components/workflow/control-map/control-map-contract.ts", "control-map/control-map-contract.js"],
  ["src/components/workflow/control-map/control-map-connection-rules.ts", "control-map/control-map-connection-rules.js"],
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
    const diagnostics = transpiled.diagnostics ?? [];
    assert.equal(diagnostics.length, 0, `${sourceRelativePath} should transpile without diagnostics`);

    const outputPath = path.join(outputDir, outputRelativePath);
    await mkdir(path.dirname(outputPath), { recursive: true });
    await writeFile(outputPath, transpiled.outputText, "utf8");
  })
);

const contract = require(path.join(outputDir, "control-map", "control-map-contract.js"));
const connectionRules = require(path.join(outputDir, "control-map", "control-map-connection-rules.js"));
const workflowData = require(path.join(outputDir, "workflow-data.js"));
const referenceSync = require(path.join(outputDir, "workflow-reference-sync.js"));

assert.deepEqual(
  contract.CONTROL_MAP_PROCESSORS,
  ["canny", "lineart", "depth", "pose"],
  "the MVP processor set should remain fixed"
);
assert.deepEqual(
  contract.normalizeWorkflowControlMapParams({ processor: "pose", ignored: true }),
  { processor: "pose" },
  "valid control-map params should normalize without UI-only fields"
);
assert.deepEqual(
  contract.normalizeWorkflowControlMapParams({ processor: "unknown" }),
  { processor: "canny" },
  "unknown processors should fall back safely"
);

const sourceImage = workflowData.createWorkflowNode("image", { x: 0, y: 0 }, 0);
const secondImage = workflowData.createWorkflowNode("image", { x: 0, y: 360 }, 1);
const textNode = workflowData.createWorkflowNode("text", { x: 0, y: 720 }, 2);
const controlMapNode = workflowData.createWorkflowNode("control-map", { x: 520, y: 0 }, 3);
const resultImage = workflowData.createWorkflowNode("image", { x: 1040, y: 0 }, 4);

assert.equal(controlMapNode.type, "controlMapNode", "control-map nodes should use their dedicated renderer type");
assert.equal(controlMapNode.data.kind, "control-map");
assert.deepEqual(controlMapNode.data.params, { processor: "canny" });
assert.deepEqual(controlMapNode.data.inputs, [
  {
    id: "source-image",
    label: "源图片",
    kind: "image",
    multiple: false,
    required: true,
    sourceNodeIds: [],
  },
]);
assert.deepEqual(controlMapNode.data.outputs, [
  {
    id: "control-image",
    label: "控制图",
    kind: "image",
    artifactIds: [],
  },
]);

assert.deepEqual(
  connectionRules.validateControlMapConnection({ sourceNode: sourceImage, targetNode: controlMapNode, edges: [] }),
  { allowed: true },
  "an image should connect to a control-map node"
);
assert.equal(
  connectionRules.validateControlMapConnection({ sourceNode: textNode, targetNode: controlMapNode, edges: [] }).code,
  "control-map-input-requires-image",
  "text nodes should not connect to control-map inputs"
);
assert.equal(
  connectionRules.validateControlMapConnection({ sourceNode: controlMapNode, targetNode: resultImage, edges: [] }).code,
  "control-map-source-reserved",
  "manual control-map output connections should remain reserved for result creation"
);
assert.deepEqual(
  connectionRules.validateControlMapConnection({ sourceNode: textNode, targetNode: resultImage, edges: [] }),
  { allowed: true },
  "existing connection behavior should remain unchanged"
);

const inputEdge = {
  id: "edge-source-control",
  source: sourceImage.id,
  target: controlMapNode.id,
  sourceHandle: "right",
  targetHandle: "left",
  type: "workflow",
};
assert.equal(
  connectionRules.validateControlMapConnection({
    sourceNode: secondImage,
    targetNode: controlMapNode,
    edges: [inputEdge],
  }).code,
  "control-map-input-already-connected",
  "control-map nodes should accept only one upstream image"
);

const resultEdge = {
  id: "edge-control-result",
  source: controlMapNode.id,
  target: resultImage.id,
  sourceHandle: "right",
  targetHandle: "left",
  type: "workflow",
};
const syncedNodes = referenceSync.syncNodeReferencesWithEdges(
  [sourceImage, controlMapNode, resultImage],
  [inputEdge, resultEdge]
);
const syncedControlMapNode = syncedNodes.find((node) => node.id === controlMapNode.id);
const syncedResultImage = syncedNodes.find((node) => node.id === resultImage.id);
assert.deepEqual(
  syncedControlMapNode.data.references.map((reference) => reference.sourceNodeId),
  [sourceImage.id],
  "image input edges should hydrate the control-map reference"
);
assert.deepEqual(
  syncedControlMapNode.data.inputs[0].sourceNodeIds,
  [sourceImage.id],
  "control-map input ports should stay synchronized with references"
);
assert.deepEqual(
  syncedResultImage.data.references,
  [],
  "result edges should not expose control-map nodes as Agent image references"
);
assert.equal(
  referenceSync.validateEdgeReferenceConsistency(syncedNodes, [inputEdge, resultEdge]).issueCount,
  0,
  "control-map input and result edges should remain reference-consistent"
);

const document = workflowData.buildWorkflowDocument({
  id: "control-map-foundation",
  name: "Control Map Foundation",
  nodes: syncedNodes,
  edges: [inputEdge, resultEdge],
  viewport: { x: 0, y: 0, zoom: 1 },
});
const restoredDocument = workflowData.normalizeWorkflowDocument(JSON.parse(JSON.stringify(document)));
assert.ok(restoredDocument, "saved control-map documents should restore");
const restoredControlMapNode = restoredDocument.nodes.find((node) => node.id === controlMapNode.id);
assert.equal(restoredControlMapNode.type, "controlMapNode");
assert.deepEqual(restoredControlMapNode.data.params, { processor: "canny" });
assert.deepEqual(restoredControlMapNode.data.inputs[0].sourceNodeIds, [sourceImage.id]);
assert.equal(restoredDocument.edges.length, 2, "control-map topology should survive save and restore");

const malformedDocument = JSON.parse(JSON.stringify(document));
const malformedControlMapNode = malformedDocument.nodes.find((node) => node.id === controlMapNode.id);
malformedControlMapNode.type = "workflowNode";
malformedControlMapNode.data.params = { processor: "unsupported", transientUiValue: true };
malformedControlMapNode.data.references.push({
  id: "invalid-text-reference",
  sourceNodeId: textNode.id,
  sourceNodeKind: "text",
  title: "Text",
  label: "Text",
  createdAt: new Date().toISOString(),
});
const normalizedMalformedDocument = workflowData.normalizeWorkflowDocument(malformedDocument);
const normalizedMalformedNode = normalizedMalformedDocument.nodes.find((node) => node.id === controlMapNode.id);
assert.equal(normalizedMalformedNode.type, "controlMapNode", "hydration should restore the dedicated node renderer");
assert.deepEqual(normalizedMalformedNode.data.params, { processor: "canny" });
assert.equal(normalizedMalformedNode.data.references.length, 1, "hydration should keep only one image reference");
assert.equal(normalizedMalformedNode.data.references[0].sourceNodeKind, "image");

const workflowTypesSource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "workflow-types.ts"),
  "utf8"
);
const edgeConnectionsSource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "canvas-interactions", "use-edge-connections.ts"),
  "utf8"
);
assert.match(
  workflowTypesSource,
  /export type WorkflowNodeKind = "text" \| "image" \| "annotation" \| "agent";/,
  "workflow node kinds should include Agent"
);
assert.match(
  workflowTypesSource,
  /export type WorkflowExecutableNodeKind = "text" \| "image" \| "agent";/,
  "executable workflow node kinds should include Agent"
);
assert.match(
  edgeConnectionsSource,
  /validateControlMapConnection\(\{/,
  "the canvas connection hook should enforce control-map connection rules"
);
assert.match(
  edgeConnectionsSource,
  /showNotice\(connectionDecision\.message\)/,
  "rejected control-map connections should explain the reason"
);

console.log("control-map node foundation verification passed");
