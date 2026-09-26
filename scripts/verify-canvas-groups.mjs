import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const sourcePath = path.join(repoRoot, "src", "components", "workflow", "canvas-groups.ts");
const workflowCanvasPath = path.join(repoRoot, "src", "components", "workflow", "WorkflowCanvas.tsx");
const canvasGroupActionsPath = path.join(repoRoot, "src", "components", "workflow", "canvas-interactions", "use-canvas-group-actions.ts");
const canvasGroupViewHelpersPath = path.join(repoRoot, "src", "components", "workflow", "canvas-interactions", "canvas-group-view-helpers.ts");
const canvasGroupDraggingPath = path.join(repoRoot, "src", "components", "workflow", "canvas-interactions", "use-canvas-group-dragging.ts");
const selectionDragPath = path.join(repoRoot, "src", "components", "workflow", "canvas-interactions", "use-selection-drag.ts");
const canvasStagePath = path.join(repoRoot, "src", "components", "workflow", "canvas-shell", "CanvasStage.tsx");
const canvasToolbarComponentsPath = path.join(repoRoot, "src", "components", "workflow", "canvas-shell", "CanvasToolbarComponents.tsx");
const globalsPath = path.join(repoRoot, "src", "app", "globals.css");
const outputDir = path.join(repoRoot, ".codex-runlogs", "canvas-groups");
const outputPath = path.join(outputDir, "canvas-groups.mjs");

const source = await readFile(sourcePath, "utf8");
const workflowCanvasSource = await readFile(workflowCanvasPath, "utf8");
const canvasGroupActionsSource = await readFile(canvasGroupActionsPath, "utf8");
const canvasGroupViewHelpersSource = await readFile(canvasGroupViewHelpersPath, "utf8");
const canvasGroupDraggingSource = await readFile(canvasGroupDraggingPath, "utf8");
const selectionDragSource = await readFile(selectionDragPath, "utf8");
const canvasStageSource = await readFile(canvasStagePath, "utf8");
const canvasToolbarComponentsSource = await readFile(canvasToolbarComponentsPath, "utf8");
const globalsSource = await readFile(globalsPath, "utf8");
const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
});

await mkdir(outputDir, { recursive: true });
await writeFile(outputPath, transpiled.outputText, "utf8");

const groups = await import(pathToFileURL(outputPath).href);

const legacyGroups = groups.normalizeWorkflowCanvasGroups(undefined);
assert.deepEqual(legacyGroups, [], "old documents without canvasGroups should normalize to []");

const normalized = groups.normalizeWorkflowCanvasGroups([
  {
    id: "group-a",
    name: "  First Group  ",
    nodeIds: ["a", "b", "a"],
    hidden: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:01.000Z",
  },
  { id: "invalid-single-node", nodeIds: ["c"] },
]);
assert.equal(normalized.length, 1, "groups with fewer than two nodes should be dropped");
assert.equal(normalized[0].name, "First Group");
assert.equal(normalized[0].hidden, true, "hidden group state should survive normalization");
assert.deepEqual(normalized[0].nodeIds, ["a", "b"], "group nodeIds should be unique and stable");

const cleaned = groups.cleanupWorkflowCanvasGroups(
  [
    { id: "group-a", name: "A", nodeIds: ["a", "b", "gone"], hidden: true, createdAt: "c", updatedAt: "u" },
    { id: "group-b", name: "B", nodeIds: ["b", "c"], createdAt: "c", updatedAt: "u" },
    { id: "group-c", name: "C", nodeIds: ["d", "gone"], createdAt: "c", updatedAt: "u" },
  ],
  ["a", "b", "c", "d"],
  "2026-01-02T00:00:00.000Z"
);
assert.deepEqual(
  cleaned.map((group) => ({ id: group.id, nodeIds: group.nodeIds, hidden: group.hidden })),
  [{ id: "group-a", nodeIds: ["a", "b"], hidden: true }],
  "cleanup should remove missing nodes, enforce one group per node, and drop groups below two nodes"
);

const created = groups.createCanvasGroup({ id: "group-new", name: "", nodeIds: ["x", "y", "x"] });
assert.equal(created.name, "Group");
assert.equal(created.hidden, undefined, "new groups should be visible by default");
assert.deepEqual(created.nodeIds, ["x", "y"]);
assert.equal(groups.createCanvasGroup({ id: "bad", name: "Bad", nodeIds: ["x"] }), null);

const items = [
  { id: "a", x: 100, y: 100, width: 100, height: 80 },
  { id: "b", x: 260, y: 140, width: 120, height: 90 },
  { id: "c", x: 110, y: 320, width: 80, height: 70 },
  { id: "d", x: 900, y: 900, width: 60, height: 60 },
];

const horizontal = groups.layoutCanvasItems(items.slice(0, 3), "horizontal", 40);
assert.deepEqual(
  horizontal.map((item) => ({ id: item.id, x: item.x, y: item.y })),
  [
    { id: "a", x: 100, y: 100 },
    { id: "b", x: 240, y: 100 },
    { id: "c", x: 400, y: 100 },
  ],
  "horizontal layout should keep order and use uniform spacing"
);

const vertical = groups.layoutCanvasItems(items.slice(0, 3), "vertical", 40);
assert.deepEqual(
  vertical.map((item) => ({ id: item.id, x: item.x, y: item.y })),
  [
    { id: "a", x: 100, y: 100 },
    { id: "b", x: 100, y: 220 },
    { id: "c", x: 100, y: 350 },
  ],
  "vertical layout should keep order and use uniform spacing"
);

const grid = groups.layoutCanvasItems(items.slice(0, 3), "grid", 40);
assert.deepEqual(
  grid.map((item) => ({ id: item.id, x: item.x, y: item.y })),
  [
    { id: "a", x: 100, y: 100 },
    { id: "b", x: 260, y: 100 },
    { id: "c", x: 100, y: 230 },
  ],
  "grid layout should use near-square columns"
);

const targetIds = new Set(["a", "b", "c"]);
const laidOutById = new Map(horizontal.map((item) => [item.id, item]));
const nextItems = items.map((item) => {
  if (!targetIds.has(item.id)) return item;
  const layoutItem = laidOutById.get(item.id);
  return { ...item, x: layoutItem.x, y: layoutItem.y };
});
assert.deepEqual(nextItems.find((item) => item.id === "d"), items[3], "layout application should not move untargeted nodes");

const bounds = groups.getCanvasItemsBounds(items.slice(0, 2), 24);
assert.deepEqual(
  bounds && { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom },
  { left: 76, top: 76, right: 404, bottom: 254 },
  "group bounds should be derived from live node bounds plus padding"
);

assert.match(workflowCanvasSource, /startCanvasGroupDrag/, "group frame should expose a drag handler");
assert.match(workflowCanvasSource, /renderedCanvasNodes/, "hidden group nodes should be filtered before React Flow rendering");
assert.match(workflowCanvasSource, /nodes=\{renderedCanvasNodes\}/, "CanvasStage should receive render-filtered nodes");
assert.match(workflowCanvasSource, /edges=\{renderedCanvasEdges\}/, "CanvasStage should receive render-filtered edges");
assert.match(workflowCanvasSource, /onToggleGroupHidden=\{toggleCanvasGroupHidden\}/, "WorkflowCanvas should wire hidden group toggling");
assert.match(canvasStageSource, /onMovePointerDown/, "group frame should wire drag pointer down");
assert.match(canvasStageSource, /onToggleGroupHidden/, "selected group toolbar should expose hidden group toggling");
assert.match(canvasGroupDraggingSource, /commitCanvasHistory\("移动分组"/, "group drag should commit to canvas history");
assert.match(canvasGroupActionsSource, /toggleCanvasGroupHidden/, "group actions should own hidden group toggling");
assert.match(canvasGroupActionsSource, /"隐藏分组"/, "hidden group toggling should commit to canvas history");
assert.match(canvasGroupActionsSource, /group\.hidden\) return group\.id/, "hidden groups should allow blank-frame selection");
assert.match(canvasGroupViewHelpersSource, /getHiddenCanvasGroupNodeIds/, "group view helpers should expose hidden-node id collection");
assert.match(canvasGroupViewHelpersSource, /getRenderableCanvasNodesForGroups/, "group view helpers should filter hidden nodes for rendering");
assert.match(canvasGroupViewHelpersSource, /getRenderableCanvasEdgesForGroups/, "group view helpers should filter edges connected to hidden nodes");
assert.match(canvasToolbarComponentsSource, /cursor-move/, "group drag handles should communicate move affordance");
assert.match(canvasToolbarComponentsSource, /mf-canvas-group-toggle-button/, "group toolbar should include hidden/show control");
assert.match(canvasToolbarComponentsSource, /已隐藏/, "hidden groups should show a visible placeholder state");
assert.match(canvasToolbarComponentsSource, /mf-canvas-group-run-button/, "group run button should use theme-safe styling");
assert.match(canvasToolbarComponentsSource, /mf-canvas-layout-menu/, "layout menu should use theme-safe styling");
assert.match(canvasToolbarComponentsSource, /mf-canvas-group-label/, "group labels should use theme-safe styling");
assert.match(globalsSource, /--mf-canvas-group-run-text: #111827;/, "light theme group run action should be dark, not bright teal");
assert.match(globalsSource, /\.mf-canvas-layout-menu/, "layout menu theme rules should exist");
assert.match(globalsSource, /\.mf-canvas-group-label/, "group label theme rules should exist");
assert.match(globalsSource, /\.mf-canvas-group-frame-hidden/, "hidden group frame theme rules should exist");
assert.match(workflowCanvasSource, /getBlankCanvasGroupIdAtClientPoint/, "group blank area should be detected from canvas pointer events");
assert.match(selectionDragSource, /\.react-flow__node/, "group blank dragging should not intercept node hits");
assert.match(
  selectionDragSource,
  /readCanvasViewportSnapshot/,
  "selection drag should re-read the viewport transform so stale screen rects cannot decide the result"
);
assert.match(
  selectionDragSource,
  /selectionDrag\.nodeScreenRects = undefined/,
  "selection drag should drop cached node screen rects when the viewport moves"
);
assert.match(canvasGroupDraggingSource, /skipNextPaneClickRef\.current = true/, "group clicks should not be cleared by pane click");
assert.match(canvasToolbarComponentsSource, /size="large"/, "selected group toolbar should use the larger toolbar size");
assert.match(canvasToolbarComponentsSource, /CANVAS_FLOATING_TOOLBAR_MIN_VISUAL_ZOOM/, "floating canvas toolbars should keep a readable minimum screen size");
assert.match(canvasToolbarComponentsSource, /scale\(\$\{counterScale\}\)/, "floating canvas toolbars should counter-scale at low zoom");
assert.match(canvasToolbarComponentsSource, /labelCounterScale/, "group label should keep a readable minimum screen size");

console.log("Canvas group verification passed.");
