import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();

async function read(relativePath) {
  return readFile(path.join(repoRoot, relativePath), "utf8");
}

function assertIncludes(source, expected, message) {
  assert.equal(source.includes(expected), true, message);
}

const [
  workflowTypes,
  workflowData,
  addNodeMenu,
  addNodeActions,
  nodeTypes,
  overlays,
  minimap,
  snapInput,
  model3dNode,
  model3dConstants,
  agentCanvasContext,
  generationContextCollector,
] = await Promise.all([
  read("src/components/workflow/workflow-types.ts"),
  read("src/components/workflow/workflow-data.ts"),
  read("src/components/workflow/AddNodeMenu.tsx"),
  read("src/components/workflow/canvas-operations/use-add-node-actions.ts"),
  read("src/components/workflow/canvas-shell/WorkflowNodeTypes.ts"),
  read("src/components/workflow/canvas-shell/CanvasOverlays.tsx"),
  read("src/components/workflow/canvas-shell/canvas-view-constants.ts"),
  read("src/components/workflow/canvas-core/canvas-node-snap-input.ts"),
  read("src/components/workflow/model3d/Model3DNode.tsx"),
  read("src/components/workflow/model3d/model3d-node-constants.ts"),
  read("src/components/workflow/agent/collect-agent-canvas-context.ts"),
  read("src/lib/workflow-agent/generation-context-collector.ts"),
]);

assertIncludes(
  workflowTypes,
  'export type WorkflowNodeKind = "text" | "image" | "annotation";',
  "Agent-facing workflow node kinds must stay unchanged"
);
assertIncludes(
  workflowTypes,
  'export type WorkflowCanvasNodeKind = WorkflowNodeKind | "model3d" | "control-map";',
  "canvas node kinds should add model3d and control-map without widening Agent kinds"
);
assertIncludes(
  workflowTypes,
  'export type WorkflowExecutableNodeKind = "text" | "image";',
  "only text and image nodes should remain executable"
);
assertIncludes(
  workflowTypes,
  '"workflowNode" | "model3dNode" | "controlMapNode"',
  "React Flow node types should keep model3dNode while adding controlMapNode"
);

assertIncludes(workflowData, 'if (kind === "model3d")', "workflow node factory should create model3d nodes");
assertIncludes(workflowData, 'type: "model3dNode"', "model3d nodes should use their independent renderer");
assertIncludes(
  workflowData,
  'node.data.kind === "text" || node.data.kind === "image"',
  "workflow validation should ignore non-executable model3d nodes"
);
assertIncludes(addNodeMenu, 'kind: "model3d" as const', "add-node menu should expose the model3d node");
assertIncludes(
  addNodeMenu,
  'item.kind === "text" || item.kind === "image"',
  "reference menu should only offer executable target nodes"
);
assertIncludes(
  addNodeActions,
  'kind === "text" || kind === "image"',
  "add-node actions should not attach references to model3d nodes"
);
assertIncludes(nodeTypes, "model3dNode: Model3DNode", "React Flow should register the independent model3d renderer");
assertIncludes(
  overlays,
  'selectedNode.data.kind === "text" || selectedNode.data.kind === "image"',
  "PromptPanel should remain limited to executable nodes"
);
assertIncludes(minimap, 'node.data.kind === "model3d"', "minimap should define a model3d color");
assertIncludes(snapInput, 'node.data.kind === "model3d"', "snapping should use the model3d fixed size");
assertIncludes(
  agentCanvasContext,
  "input.nodes.filter(isAgentCanvasSourceNode)",
  "Agent canvas context should exclude model3d nodes before summarizing"
);
assertIncludes(
  generationContextCollector,
  "!isWorkflowReferenceSourceNode(sourceNode)",
  "generation context should reject model3d edge references"
);
assertIncludes(model3dNode, 'data-testid="workflow-model3d-node"', "model3d renderer should expose a UI test target");
assertIncludes(model3dNode, "尚未导入模型", "model3d renderer should show its empty state");
assert.doesNotMatch(model3dNode, /<Handle\b/, "Phase 2 model3d nodes must not expose React Flow handles");
for (const format of ["fbx", "obj", "glb", "gltf"]) {
  assertIncludes(model3dConstants, `"${format}"`, `model3d shell should list ${format.toUpperCase()} support`);
}

console.log("model3d node shell verification passed");
