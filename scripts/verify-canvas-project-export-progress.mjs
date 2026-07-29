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
  packageSource,
  actionsSource,
  desktopAdapterSource,
  workflowCanvasSource,
  overlaysSource,
  exportOverlaySource,
  rustSource,
] = await Promise.all([
  readSource("src/components/workflow/canvas-persistence/workflow-project-package.ts"),
  readSource("src/components/workflow/canvas-persistence/use-canvas-project-actions.ts"),
  readSource("src/components/workflow/canvas-persistence/desktop-project-package-export.ts"),
  readSource("src/components/workflow/WorkflowCanvas.tsx"),
  readSource("src/components/workflow/canvas-shell/CanvasOverlays.tsx"),
  readSource("src/components/workflow/canvas-shell/CanvasProjectExportOverlay.tsx"),
  readSource("src-tauri/src/project_package_export.rs"),
]);

assert.match(
  packageSource,
  /phase: "collecting-assets",\s*completedItems: index \+ 1,\s*totalItems: drafts\.length/g,
  "each inspected package asset must report real completed/total progress"
);
assert.ok(
  packageSource.match(/phase: "collecting-assets",\s*completedItems: index \+ 1,\s*totalItems: drafts\.length/g)?.length === 2,
  "both found and missing assets must advance collection progress"
);
assert.match(
  packageSource,
  /zip\.generateAsync\([\s\S]*Math\.round\(metadata\.percent\)[\s\S]*phase: "compressing", percent/,
  "compression progress must come from JSZip metadata"
);
assert.doesNotMatch(
  `${packageSource}\n${actionsSource}`,
  /setInterval|Math\.random/,
  "project export progress must not use simulated timers or random percentages"
);

assertBefore(
  actionsSource,
  'setProjectExportState({ phase: "preparing" });',
  "const workflowDocument = saveWorkflow(true);",
  "the blocking export overlay must be scheduled before the synchronous workflow snapshot"
);
assertBefore(
  actionsSource,
  'setProjectExportState({ phase: "selecting-location" });',
  "saveDesktopProjectPackage(result.blob, result.fileName, {",
  "desktop packaging must reach 100% before the native save dialog opens"
);
assert.match(
  actionsSource,
  /setProjectExportState\(\{ phase: "selecting-location" \}\);\s*await waitForCanvasProjectExportPaint\(\);/,
  "desktop save dialog must wait for the completed progress state to paint"
);
assert.match(
  actionsSource,
  /setProjectExportState\(\{ phase: "starting-download" \}\);\s*await waitForCanvasProjectExportPaint\(\);/,
  "Web download must wait for the completed progress state to paint"
);
assert.ok(actionsSource.includes("setProjectExportState(null);"), "export overlay must unlock in the finally path");

assert.ok(
  desktopAdapterSource.includes('onPhaseChange?.("selecting-location")') &&
    desktopAdapterSource.includes('onPhaseChange?.("writing-file")'),
  "desktop adapter must distinguish save dialog and file writing phases"
);
assert.ok(
  rustSource.includes("prepare_desktop_project_package_export") &&
    rustSource.includes("write_desktop_project_package"),
  "existing Tauri save-dialog and binary-write commands must remain in place"
);

assert.ok(
  workflowCanvasSource.includes("const canvasInteractionLocked = projectLoadBlocking || projectExportBlocking") &&
    workflowCanvasSource.includes("interactionLocked={canvasInteractionLocked}") &&
    workflowCanvasSource.includes("disabled: projectLoadBlocking || projectExportBlocking"),
  "project export must lock React Flow and canvas shortcuts"
);
assert.ok(
  overlaysSource.includes("<CanvasProjectExportOverlay state={projectExportState} />") &&
    exportOverlaySource.includes('data-testid="canvas-project-export-overlay"'),
  "CanvasOverlays must mount the blocking project export progress UI"
);
assert.ok(
  exportOverlaySource.includes("state.completedItems / state.totalItems") &&
    exportOverlaySource.includes("state.percent"),
  "export overlay must render real collection and compression progress"
);

console.log("canvas project export progress verification passed");
