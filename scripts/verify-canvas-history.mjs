import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const sourcePath = path.join(repoRoot, "src", "components", "workflow", "canvas-history.ts");
const outputDir = path.join(repoRoot, ".codex-runlogs", "canvas-history");
const outputPath = path.join(outputDir, "canvas-history.mjs");

const source = await readFile(sourcePath, "utf8");
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});

await mkdir(outputDir, { recursive: true });
await writeFile(outputPath, transpiled.outputText, "utf8");

const history = await import(pathToFileURL(outputPath).href);

function makeNode(id, position = { x: 0, y: 0 }) {
  return {
    id,
    type: "workflowNode",
    position,
    selected: false,
    data: {
      kind: "image",
      title: id,
      eyebrow: "",
      suggestions: [],
      references: [],
      inputs: [],
      outputs: [],
      artifacts: [],
      history: [],
      params: {
        prompt: "",
        model: "gpt-image-2",
        aspectRatio: "1:1",
        quality: "medium",
        resolution: "2k",
        cameraControl: false,
        panorama: false,
        multiplier: "1",
        price: "",
      },
      status: "ready",
    },
  };
}

function makeEdge(id, source, target) {
  return {
    id,
    source,
    target,
    type: "workflow",
    selected: false,
  };
}

function snapshot(nodes, edges, selection = {}) {
  return history.createCanvasSnapshot(nodes, edges, {
    selectedNodeId: selection.selectedNodeId ?? null,
    selectedNodeIds: selection.selectedNodeIds ?? [],
    selectedEdgeIds: selection.selectedEdgeIds ?? [],
  }, selection.canvasGroups ?? []);
}

function commit(state, label, before, after) {
  return history.commitCanvasHistoryAction(state, label, before, after);
}

const emptySelection = { selectedNodeId: null, selectedNodeIds: [], selectedEdgeIds: [] };
const inputTarget = { closest: () => ({ nodeName: "textarea" }) };
const canvasTarget = { closest: () => null };

assert.equal(
  history.getCanvasHistoryKeyboardIntent({ key: "z", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: inputTarget }),
  null,
  "Ctrl+Z inside editable targets must not trigger canvas undo"
);
assert.equal(
  history.getCanvasHistoryKeyboardIntent({ key: "z", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: canvasTarget }),
  "undo",
  "Ctrl+Z outside editable targets should trigger canvas undo"
);
assert.equal(
  history.getCanvasHistoryKeyboardIntent({ key: "z", ctrlKey: false, metaKey: true, shiftKey: true, altKey: false, target: canvasTarget }),
  "redo",
  "Cmd+Shift+Z should trigger redo"
);
assert.equal(
  history.getCanvasHistoryKeyboardIntent({ key: "y", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: canvasTarget }),
  "redo",
  "Ctrl+Y should trigger redo"
);

let state = history.createCanvasHistoryState();
const empty = snapshot([], [], emptySelection);
const afterAdd = snapshot([makeNode("node-a")], [], { selectedNodeId: "node-a", selectedNodeIds: ["node-a"] });
state = commit(state, "add node", empty, afterAdd);
assert.equal(state.undoStack.length, 1, "adding a node should enter undo stack");

let result = history.undoCanvasHistory(state);
state = result.state;
assert.deepEqual(result.snapshot.nodes, [], "undoing add node should restore empty canvas");
assert.equal(state.redoStack.length, 1, "undo should move action to redo stack");

result = history.redoCanvasHistory(state);
state = result.state;
assert.deepEqual(result.snapshot.nodes.map((node) => node.id), ["node-a"], "redo should restore added node");

const nodeA = makeNode("node-a");
const nodeB = makeNode("node-b", { x: 100, y: 0 });
const edgeAB = makeEdge("edge-a-b", "node-a", "node-b");
const beforeDelete = snapshot([nodeA, nodeB], [edgeAB], { selectedNodeIds: ["node-b"], selectedNodeId: "node-b" });
const afterDelete = snapshot([nodeA], [], emptySelection);
state = commit(state, "delete node", beforeDelete, afterDelete);
result = history.undoCanvasHistory(state);
assert.deepEqual(result.snapshot.nodes.map((node) => node.id), ["node-a", "node-b"], "undoing delete should restore removed node");
assert.deepEqual(result.snapshot.edges.map((edge) => edge.id), ["edge-a-b"], "undoing delete should restore connected edge");

state = history.createCanvasHistoryState();
const beforeMove = snapshot([makeNode("node-a", { x: 0, y: 0 }), makeNode("node-b", { x: 20, y: 0 })], [], {
  selectedNodeId: "node-a",
  selectedNodeIds: ["node-a", "node-b"],
});
const afterMove = snapshot([makeNode("node-a", { x: 60, y: 40 }), makeNode("node-b", { x: 80, y: 40 })], [], {
  selectedNodeId: "node-a",
  selectedNodeIds: ["node-a", "node-b"],
});
state = commit(state, "batch move", beforeMove, afterMove);
result = history.undoCanvasHistory(state);
assert.deepEqual(
  result.snapshot.nodes.map((node) => node.position),
  [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
  ],
  "batch move should undo as one action"
);

state = history.createCanvasHistoryState();
const group = {
  id: "group-a-b",
  name: "Group AB",
  nodeIds: ["node-a", "node-b"],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const beforeGroup = snapshot([nodeA, nodeB], [], { selectedNodeId: "node-a", selectedNodeIds: ["node-a", "node-b"] });
const afterGroup = snapshot([nodeA, nodeB], [], {
  selectedNodeId: "node-a",
  selectedNodeIds: ["node-a", "node-b"],
  canvasGroups: [group],
});
state = commit(state, "group nodes", beforeGroup, afterGroup);
result = history.undoCanvasHistory(state);
assert.deepEqual(result.snapshot.canvasGroups, [], "undoing group creation should remove group data");

const groupUndoState = result.state;
result = history.redoCanvasHistory(groupUndoState);
assert.deepEqual(result.snapshot.canvasGroups.map((canvasGroup) => canvasGroup.id), ["group-a-b"], "redoing group creation should restore group data");

state = groupUndoState;
const beforeNewAction = snapshot([makeNode("node-a")], [], { selectedNodeId: "node-a", selectedNodeIds: ["node-a"] });
const afterNewAction = snapshot([makeNode("node-a"), makeNode("node-c")], [], { selectedNodeId: "node-c", selectedNodeIds: ["node-c"] });
state = commit(state, "new add after undo", beforeNewAction, afterNewAction);
assert.equal(state.redoStack.length, 0, "new canvas operation should clear redo stack");

console.log("canvas history verification passed");
