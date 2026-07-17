import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

import ts from "typescript";

const repoRoot = process.cwd();
const sourceDir = path.join(repoRoot, "src", "components", "workflow", "multi-angle");
const sourceFiles = [
  "MultiAngleEditor.tsx",
  "MultiAngleViewport.tsx",
  "use-multi-angle-three-scene.ts",
];

const sources = new Map();
for (const fileName of sourceFiles) {
  const source = await readFile(path.join(sourceDir, fileName), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
    fileName,
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  );
  assert.equal(errors.length, 0, `${fileName} should transpile without syntax errors`);
  sources.set(fileName, source);
}

const editorSource = sources.get("MultiAngleEditor.tsx");
const viewportSource = sources.get("MultiAngleViewport.tsx");
const sceneSource = sources.get("use-multi-angle-three-scene.ts");

for (const token of [
  "MULTI_ANGLE_PRESETS",
  "buildMultiAngleAutoPrompt",
  "MultiAngleViewport",
  "自动视角提示词",
  "补充提示词",
  "actions?: ReactNode",
]) {
  assert.equal(editorSource.includes(token), true, `editor should include ${token}`);
}

for (const token of [
  "onPointerDown",
  "onPointerMove",
  "onWheel",
  "onKeyDown",
  "data-multi-angle-scene-status",
]) {
  assert.equal(viewportSource.includes(token), true, `viewport should include ${token}`);
}

for (const token of [
  "WebGLRenderer",
  "PerspectiveCamera",
  "PlaneGeometry",
  "TextureLoader",
  "GridHelper",
  "ResizeObserver",
  "forceContextLoss",
  "texture?.dispose",
  "geometry.dispose",
  "material.dispose",
]) {
  assert.equal(sceneSource.includes(token), true, `three scene should include ${token}`);
}

for (const source of sources.values()) {
  for (const forbiddenToken of [
    "requestAiImageForWorkflow",
    "run_desktop_ai_image",
    "/api/ai/image",
    "WorkflowCanvas",
  ]) {
    assert.equal(
      source.includes(forbiddenToken),
      false,
      `Phase 2 editor shell must not include ${forbiddenToken}`
    );
  }
}

console.log("multi-angle editor shell verification passed");
