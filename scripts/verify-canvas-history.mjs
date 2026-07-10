import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const sourcePath = path.join(repoRoot, "src", "components", "workflow", "canvas-history.ts");
const referenceSyncSourcePath = path.join(repoRoot, "src", "components", "workflow", "workflow-reference-sync.ts");
const outputDir = path.join(repoRoot, ".codex-runlogs", "canvas-history");
const outputPath = path.join(outputDir, "canvas-history.mjs");
const referenceSyncOutputPath = path.join(outputDir, "workflow-reference-sync.mjs");

const source = await readFile(sourcePath, "utf8");
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});

await mkdir(outputDir, { recursive: true });
await writeFile(outputPath, transpiled.outputText, "utf8");
const referenceSyncSource = await readFile(referenceSyncSourcePath, "utf8");
const referenceSyncTranspiled = ts.transpileModule(referenceSyncSource, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});
await writeFile(referenceSyncOutputPath, referenceSyncTranspiled.outputText, "utf8");

const history = await import(pathToFileURL(outputPath).href);
const referenceSync = await import(pathToFileURL(referenceSyncOutputPath).href);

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

function makeTextNode(id, references = []) {
  return {
    id,
    type: "workflowNode",
    position: { x: 0, y: 0 },
    selected: false,
    data: {
      kind: "text",
      title: id,
      eyebrow: "",
      suggestions: [],
      references,
      inputs: [{ id: "text", sourceNodeIds: [] }],
      outputs: [],
      artifacts: [],
      history: [],
      params: {
        prompt: "text",
        model: "gpt-5.5",
        mode: references.length ? "reverse-prompt" : "script",
        textBoxWidth: 620,
        textBoxHeight: 300,
      },
      status: "ready",
    },
  };
}

function makeAnnotationNode(id, position = { x: 0, y: 0 }) {
  return {
    id,
    type: "workflowNode",
    position,
    selected: false,
    data: {
      kind: "annotation",
      title: "Annotation",
      eyebrow: "标注",
      suggestions: [],
      references: [],
      inputs: [],
      outputs: [],
      artifacts: [],
      history: [],
      params: {
        text: "note",
        width: 260,
        height: 48,
        fontSize: 28,
      },
      status: "idle",
    },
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

const copiedTargetAlone = referenceSync.syncNodeReferencesWithEdges([makeTextNode("text-copy")], []);
assert.deepEqual(copiedTargetAlone[0].data.references, [], "copying a target without copied edges should not preserve dangling references");
assert.equal(copiedTargetAlone[0].data.params.mode, "script", "target-only copy should return text nodes to script mode");
assert.equal(referenceSync.validateEdgeReferenceConsistency(copiedTargetAlone, []).issueCount, 0, "target-only copy should keep references edge-consistent");

const copiedSource = makeNode("image-copy");
const copiedTarget = makeTextNode("text-copy");
const copiedEdge = makeEdge("edge-copy", "image-copy", "text-copy");
const copiedPair = referenceSync.syncNodeReferencesWithEdges([copiedSource, copiedTarget], [copiedEdge]);
const copiedPairTarget = copiedPair.find((node) => node.id === "text-copy");
assert.deepEqual(
  copiedPairTarget.data.references.map((reference) => reference.sourceNodeId),
  ["image-copy"],
  "copying connected selected nodes should rebuild references to the copied source"
);
assert.deepEqual(copiedPairTarget.data.inputs[0].sourceNodeIds, ["image-copy"], "copied references should sync input source ids");
assert.equal(copiedPairTarget.data.params.mode, "reverse-prompt", "copied image references should keep text nodes in reverse-prompt mode");
assert.equal(referenceSync.validateEdgeReferenceConsistency(copiedPair, [copiedEdge]).issueCount, 0, "copied internal references should match copied edges");

const annotationPair = referenceSync.syncNodeReferencesWithEdges(
  [makeAnnotationNode("annotation-a"), makeTextNode("text-a")],
  [makeEdge("edge-annotation-text", "annotation-a", "text-a")]
);
assert.deepEqual(annotationPair.find((node) => node.id === "text-a").data.references, [], "annotation nodes should not become workflow references");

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
assert.equal(state.undoStack.length, 1, "position changes should enter undo stack");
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
const beforeNoop = snapshot([makeNode("node-a", { x: 0, y: 0 })], [], { selectedNodeId: "node-a", selectedNodeIds: ["node-a"] });
const afterNoop = snapshot([makeNode("node-a", { x: 0, y: 0 })], [], { selectedNodeId: "node-a", selectedNodeIds: ["node-a"] });
state = commit(state, "noop", beforeNoop, afterNoop);
assert.equal(state.undoStack.length, 0, "unchanged canvas content should not enter undo stack");

state = history.createCanvasHistoryState();
const mutableBefore = snapshot([makeNode("node-a", { x: 0, y: 0 })], [], { selectedNodeId: "node-a", selectedNodeIds: ["node-a"] });
const mutableAfter = snapshot([makeNode("node-a", { x: 24, y: 0 })], [], { selectedNodeId: "node-a", selectedNodeIds: ["node-a"] });
state = commit(state, "clone safety", mutableBefore, mutableAfter);
mutableAfter.nodes[0].position.x = 999;
assert.equal(state.undoStack[0].after.nodes[0].position.x, 24, "public history commits should clone snapshots by default");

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

state = history.createCanvasHistoryState();
const beforeAnnotationResize = snapshot([makeAnnotationNode("annotation-a")], [], {
  selectedNodeId: "annotation-a",
  selectedNodeIds: ["annotation-a"],
});
const resizedAnnotation = makeAnnotationNode("annotation-a");
resizedAnnotation.data.params.width = 460;
resizedAnnotation.data.params.height = 220;
resizedAnnotation.data.params.fontSize = 56;
const afterAnnotationResize = snapshot([resizedAnnotation], [], {
  selectedNodeId: "annotation-a",
  selectedNodeIds: ["annotation-a"],
});
state = commit(state, "resize annotation", beforeAnnotationResize, afterAnnotationResize);
result = history.undoCanvasHistory(state);
assert.equal(result.snapshot.nodes[0].data.params.width, 260, "annotation resize should undo width");
assert.equal(result.snapshot.nodes[0].data.params.height, 48, "annotation resize should undo height");
assert.equal(result.snapshot.nodes[0].data.params.fontSize, 28, "annotation resize should undo font size");

state = history.createCanvasHistoryState();
const editedAnnotation = makeAnnotationNode("annotation-a");
editedAnnotation.data.params.text = "edited note";
state = commit(
  state,
  "edit annotation",
  snapshot([makeAnnotationNode("annotation-a")], [], { selectedNodeId: "annotation-a", selectedNodeIds: ["annotation-a"] }),
  snapshot([editedAnnotation], [], { selectedNodeId: "annotation-a", selectedNodeIds: ["annotation-a"] })
);
result = history.undoCanvasHistory(state);
assert.equal(result.snapshot.nodes[0].data.params.text, "note", "annotation text edits should undo");

console.log("canvas history verification passed");
