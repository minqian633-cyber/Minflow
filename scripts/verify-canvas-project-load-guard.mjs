import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();

async function readSource(relativePath) {
  return readFile(path.join(repoRoot, relativePath), "utf8");
}

function assertBefore(source, first, second, message) {
  const firstIndex = source.indexOf(first);
  const secondIndex = source.indexOf(second);
  assert.notEqual(firstIndex, -1, `${message}: missing ${first}`);
  assert.notEqual(secondIndex, -1, `${message}: missing ${second}`);
  assert.ok(firstIndex < secondIndex, message);
}

const [
  persistenceSource,
  hydrationSource,
  workflowCanvasSource,
  canvasStageSource,
  overlaysSource,
  blockingOverlaySource,
  shortcutsSource,
  globalsSource,
  projectStorageSource,
] = await Promise.all([
  readSource("src/components/workflow/canvas-persistence/use-canvas-persistence.ts"),
  readSource("src/components/workflow/canvas-persistence/workflow-document-hydration.ts"),
  readSource("src/components/workflow/WorkflowCanvas.tsx"),
  readSource("src/components/workflow/canvas-shell/CanvasStage.tsx"),
  readSource("src/components/workflow/canvas-shell/CanvasOverlays.tsx"),
  readSource("src/components/workflow/canvas-shell/CanvasBlockingProgressOverlay.tsx"),
  readSource("src/components/workflow/canvas-interactions/use-canvas-shortcuts.ts"),
  readSource("src/app/globals.css"),
  readSource("src/components/workflow/project-storage.ts"),
]);

assert.match(
  persistenceSource,
  /"loading"\s*\|\s*"hydrating"\s*\|\s*"applying"\s*\|\s*"ready"\s*\|\s*"error"/,
  "project loading must use explicit phases"
);
assert.match(
  persistenceSource,
  /const projectLoadBlocking = Boolean\(projectId && currentProjectLoadState\.phase !== "ready"\)/,
  "project routes must remain blocked until loading reaches ready"
);
assertBefore(
  persistenceSource,
  "if (projectLoadBlocking || (!projectId && !restoredRef.current))",
  "const document = createDocument();",
  "save guard must run before a canvas document can be created"
);
assert.match(
  persistenceSource,
  /if \(projectLoadBlocking \|\| !restoredRef\.current\) return;/,
  "autosave must be blocked while the project is loading"
);
assert.match(
  persistenceSource,
  /setProjectLoadState\(\{ projectId, phase: "error" \}\);\s*showNotice\("未能安全加载项目，已阻止空画布覆盖原项目。"\);/,
  "a missing project document must fail closed instead of applying an empty snapshot"
);
assert.doesNotMatch(
  persistenceSource.slice(
    persistenceSource.indexOf("} else if (projectId && isActiveLoad())"),
    persistenceSource.indexOf("} else if (!projectId && isActiveLoad())")
  ),
  /applyCanvasSnapshot|createCanvasSnapshotRef/,
  "the project-load failure branch must not replace the canvas with an empty snapshot"
);
assert.match(
  persistenceSource,
  /activeProjectIdRef\.current === request\.targetProjectId[\s\S]*activeLoadGenerationRef\.current === request\.loadGeneration/,
  "late saves must not update the active project's persisted signature"
);
assert.match(
  hydrationSource,
  /onProgress\?\.\(\{ completedItems, totalItems: nodes\.length \}\)/,
  "asset hydration must report completed and total node counts"
);

for (const prop of [
  "nodesDraggable={!interactionLocked}",
  "nodesConnectable={!interactionLocked}",
  "elementsSelectable={!interactionLocked}",
  "panOnDrag={!interactionLocked}",
  "panOnScroll={!interactionLocked}",
  "zoomOnScroll={!interactionLocked}",
  "zoomOnPinch={!interactionLocked}",
]) {
  assert.ok(canvasStageSource.includes(prop), `React Flow loading lock is missing ${prop}`);
}
assert.ok(shortcutsSource.includes("if (disabled) return;"), "canvas keyboard shortcuts must stop while loading");
assert.match(
  workflowCanvasSource,
  /disabled:\s*projectLoadBlocking(?:\s*\|\|[^,\n]+)?/,
  "WorkflowCanvas must wire the project loading lock to keyboard shortcuts"
);
assert.ok(
  workflowCanvasSource.includes("interactionLocked={projectLoadBlocking}") ||
    (workflowCanvasSource.includes("const canvasInteractionLocked = projectLoadBlocking") &&
      workflowCanvasSource.includes("interactionLocked={canvasInteractionLocked}")),
  "WorkflowCanvas must wire the project loading lock to React Flow interactions"
);
assert.ok(
  overlaysSource.includes("nodesCount === 0 && !projectLoadBlocking"),
  "the empty-canvas add-node prompt must stay hidden while loading"
);
assert.ok(
  overlaysSource.includes("<CanvasBlockingProgressOverlay") &&
    blockingOverlaySource.includes('data-testid="canvas-project-loading-overlay"'),
  "the blocking progress overlay must be mounted by CanvasOverlays"
);
assert.match(
  workflowCanvasSource,
  /const exitProjectLoad = useCallback\(\(\) => \{\s*pushWorkflowRoute\(navigation, "\/canvas\/projects"\);\s*\}, \[navigation\]\);/,
  "the loading escape action must navigate without attempting to save"
);

for (const cssToken of [
  "--mf-blocking-overlay-bg",
  "--mf-blocking-card-bg",
  ".mf-theme-root[data-theme=\"light\"]",
  ".mf-canvas-blocking-progress-indeterminate",
  "prefers-reduced-motion",
]) {
  assert.ok(globalsSource.includes(cssToken), `loading overlay theme styling is missing ${cssToken}`);
}

assert.match(
  projectStorageSource,
  /readProjectDocumentFromServer[\s\S]*canUseDesktopProjectStorage\(\)[\s\S]*readDesktopCanvasProject/,
  "desktop project reads must continue through the shared project-storage adapter"
);
assert.match(
  projectStorageSource,
  /saveProjectDocumentToServer[\s\S]*canUseDesktopProjectStorage\(\)[\s\S]*writeDesktopCanvasProject/,
  "desktop project saves must continue through the shared project-storage adapter"
);

console.log("canvas project load guard verification passed");
