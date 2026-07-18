import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "multi-angle-editor-integration");
const integrationFiles = [
  "src/components/workflow/image-edit-mode.ts",
  "src/components/workflow/redraw/redraw-context.tsx",
  "src/components/workflow/canvas-operations/use-image-edit-mode-actions.ts",
  "src/components/workflow/WorkflowNode.tsx",
  "src/components/workflow/canvas-shell/CanvasOverlays.tsx",
  "src/components/workflow/WorkflowCanvas.tsx",
  "src/components/workflow/multi-angle/MultiAngleEditorOverlay.tsx",
  "src/components/workflow/multi-angle/multi-angle-editor-state.ts",
];

await mkdir(outputDir, { recursive: true });
const sources = new Map();
for (const relativePath of integrationFiles) {
  const source = await readFile(path.join(repoRoot, relativePath), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: relativePath,
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  );
  assert.equal(errors.length, 0, `${relativePath} should transpile without syntax errors`);
  sources.set(relativePath, source);

  if (relativePath.endsWith("image-edit-mode.ts")) {
    await writeFile(path.join(outputDir, "image-edit-mode.mjs"), transpiled.outputText, "utf8");
  }
}

const imageEditModeModule = await import(
  `${pathToFileURL(path.join(outputDir, "image-edit-mode.mjs")).href}?v=${Date.now()}`
);
const multiAngleIds = imageEditModeModule.getActiveImageEditNodeIds("multi-angle", "image-1");
assert.deepEqual(multiAngleIds, {
  activeRedrawNodeId: null,
  activeExpandNodeId: null,
  activeCropNodeId: null,
  activeMultiAngleNodeId: "image-1",
});
assert.deepEqual(
  imageEditModeModule.getActiveImageEditModeStateFromIds(null, null, null, "image-1"),
  { activeNodeId: "image-1", activeMode: "multi-angle" }
);

const nodeSource = sources.get("src/components/workflow/WorkflowNode.tsx");
assert.equal(nodeSource.includes("startMultiAngle"), true);
assert.equal(nodeSource.includes('action.key === "multi-angle"'), true);

const actionSource = sources.get(
  "src/components/workflow/canvas-operations/use-image-edit-mode-actions.ts"
);
for (const token of [
  "activeMultiAngleNodeId",
  "createDefaultMultiAngleEditorValue",
  'startImageEditMode("multi-angle"',
  "setActiveMultiAngleNodeId",
]) {
  assert.equal(actionSource.includes(token), true, `image edit actions should include ${token}`);
}

const overlaySource = sources.get(
  "src/components/workflow/multi-angle/MultiAngleEditorOverlay.tsx"
);
for (const token of [
  "MultiAngleEditor",
  'event.key !== "Escape"',
  "aria-modal",
  "onPointerDown={closeEditor}",
  "requestMultiAngleAiPrompt",
  "submitAiPrompt",
  "resolveSourceImageUrl",
  "aiPromptBasisKey: result.basisKey",
]) {
  assert.equal(overlaySource.includes(token), true, `overlay should include ${token}`);
}

const canvasOverlaysSource = sources.get(
  "src/components/workflow/canvas-shell/CanvasOverlays.tsx"
);
assert.equal(canvasOverlaysSource.includes("MultiAngleEditorOverlay"), true);
assert.equal(canvasOverlaysSource.includes("multiAngleEditorProps?.node.id"), true);
assert.equal(canvasOverlaysSource.includes('lazy(async () =>'), true);
assert.equal(canvasOverlaysSource.includes('import("../multi-angle/MultiAngleEditorOverlay")'), true);

const workflowCanvasSource = sources.get("src/components/workflow/WorkflowCanvas.tsx");
assert.equal(workflowCanvasSource.includes("activeMultiAngleNodeId"), true);
assert.equal(workflowCanvasSource.includes("multiAngleEditorProps={multiAngleEditorProps}"), true);
assert.equal(workflowCanvasSource.includes("resolveSourceImageUrl: resolveModelImageUrl"), true);

for (const source of sources.values()) {
  for (const forbiddenToken of [
    "requestAiImageForWorkflow",
    "run_desktop_ai_image",
    "/api/ai/image",
  ]) {
    assert.equal(source.includes(forbiddenToken), false, `Phase 3 must not include ${forbiddenToken}`);
  }
}

console.log("multi-angle editor integration verification passed");
