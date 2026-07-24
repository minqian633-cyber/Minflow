import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

import ts from "typescript";

const repoRoot = process.cwd();
const sourceDir = path.join(repoRoot, "src", "components", "workflow", "multi-angle");
const globalCss = await readFile(path.join(repoRoot, "src", "app", "globals.css"), "utf8");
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
  "MULTI_ANGLE_OUTPUT_RESOLUTIONS",
  "buildMultiAngleAutoPrompt",
  "MultiAngleViewport",
  "自动视角提示词",
  "AI 最终提示词",
  'aria-label="Chat 模型"',
  'data-testid="multi-angle-ai-prompt"',
  "apiModelOptions.textModels",
  "onGenerateAiPrompt",
  "buildMultiAngleAiPromptBasisKey",
  "value.aiPromptBasisKey === currentAiPromptBasisKey",
  "isEditingAiPrompt ? value.aiPrompt : value.userPrompt",
  "userPrompt: nextPromptText",
  'aiPromptBasisKey: currentAiPromptBasisKey',
  'aiPrompt: ""',
  'event.key !== "Escape"',
  "mf-multi-angle-panel",
  'aria-label="输出分辨率"',
  "actions?: ReactNode",
]) {
  assert.equal(editorSource.includes(token), true, `editor should include ${token}`);
}
assert.equal(editorSource.includes('aria-label="输出规格"'), false);
assert.equal(editorSource.includes("outputSize.aspectRatio"), false);
assert.equal(editorSource.includes("补充提示词"), false);
assert.equal(editorSource.includes('data-testid="multi-angle-user-prompt"'), false);
assert.equal(editorSource.includes("补充要求（可选）"), true);
assert.equal(editorSource.includes("mf-multi-angle-content min-h-0 flex-1 p-4"), true);
assert.equal(editorSource.includes("min-h-0 flex-1 overflow-y-auto p-5"), false);
assert.equal(editorSource.includes("mf-multi-angle-auto-prompt mt-2 h-36"), true);

for (const token of [
  '.mf-theme-root[data-theme="light"] .mf-multi-angle-editor',
  ".mf-multi-angle-user-prompt:focus",
  ".mf-multi-angle-ai-button",
  ".mf-multi-angle-reasoning-control",
  ".mf-multi-angle-content",
  "overflow-y: hidden",
  "(max-height: 760px)",
  ".mf-multi-angle-preset[aria-pressed=\"true\"]",
  ".mf-multi-angle-resolution[aria-pressed=\"true\"]",
]) {
  assert.equal(globalCss.includes(token), true, `multi-angle theme CSS should include ${token}`);
}

for (const token of [
  "onPointerDown",
  "onPointerMove",
  "onWheel",
  "onKeyDown",
  "data-multi-angle-scene-status",
  "mf-multi-angle-viewport-chip",
]) {
  assert.equal(viewportSource.includes(token), true, `viewport should include ${token}`);
}

for (const token of [
  "WebGLRenderer",
  "PerspectiveCamera",
  "PlaneGeometry",
  "FrontSide",
  "BackSide",
  "frontMaterial",
  "backMaterial",
  "frontMesh",
  "backMesh",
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
assert.equal(sceneSource.includes("DoubleSide"), false, "the source image must not render on the back face");

for (const source of sources.values()) {
  for (const forbiddenToken of [
    "requestAiImageForWorkflow",
    "run_desktop_ai_image",
    "/api/ai/image",
    "/api/ai/reason",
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
