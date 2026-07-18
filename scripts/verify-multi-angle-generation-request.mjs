import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

const repoRoot = process.cwd();
const sourceDir = path.join(repoRoot, "src", "components", "workflow", "multi-angle");
const outputDir = path.join(repoRoot, ".codex-runlogs", "multi-angle-generation-request");
const moduleNames = [
  "multi-angle-types",
  "multi-angle-camera",
  "multi-angle-presets",
  "multi-angle-prompt",
  "multi-angle-ai-prompt",
  "multi-angle-output-size",
  "multi-angle-editor-state",
  "multi-angle-generation-request",
];

await mkdir(outputDir, { recursive: true });
for (const moduleName of moduleNames) {
  const source = await readFile(path.join(sourceDir, `${moduleName}.ts`), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: `${moduleName}.ts`,
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  );
  assert.equal(errors.length, 0, `${moduleName} should transpile without syntax errors`);
  const nodeCompatibleSource = transpiled.outputText.replace(
    /from "(\.\/multi-angle-[^"]+)";/g,
    'from "$1.mjs";'
  );
  await writeFile(path.join(outputDir, `${moduleName}.mjs`), nodeCompatibleSource, "utf8");
}

const clientSource = await readFile(
  path.join(sourceDir, "multi-angle-generation-client.ts"),
  "utf8"
);
const clientTranspiled = ts.transpileModule(clientSource, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
  fileName: "multi-angle-generation-client.ts",
  reportDiagnostics: true,
});
const clientErrors = (clientTranspiled.diagnostics ?? []).filter(
  (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
);
assert.equal(clientErrors.length, 0, "multi-angle-generation-client should transpile without syntax errors");
await writeFile(
  path.join(outputDir, "ai-image-client-stub.mjs"),
  'export async function requestAiImageForWorkflow() { throw new Error("unexpected default request"); }\n',
  "utf8"
);
await writeFile(
  path.join(outputDir, "multi-angle-generation-client.mjs"),
  clientTranspiled.outputText
    .replace('from "../ai-runtime/ai-image-client";', 'from "./ai-image-client-stub.mjs";')
    .replace('from "./multi-angle-generation-request";', 'from "./multi-angle-generation-request.mjs";'),
  "utf8"
);

const requestModule = await import(
  `${pathToFileURL(path.join(outputDir, "multi-angle-generation-request.mjs")).href}?v=${Date.now()}`
);
const stateModule = await import(
  `${pathToFileURL(path.join(outputDir, "multi-angle-editor-state.mjs")).href}?v=${Date.now()}`
);
const clientModule = await import(
  `${pathToFileURL(path.join(outputDir, "multi-angle-generation-client.mjs")).href}?v=${Date.now()}`
);

const inheritedValue = stateModule.createDefaultMultiAngleEditorValue({
  model: "nano banana pro",
  providerId: "provider-1",
  count: "4x",
});
assert.equal(inheritedValue.model, "nano banana pro");
assert.equal(inheritedValue.providerId, "provider-1");
assert.equal(inheritedValue.count, 4);
assert.equal(inheritedValue.userPrompt, "");
assert.equal(inheritedValue.reasoningModel, undefined);
assert.equal(inheritedValue.reasoningProviderId, undefined);
assert.equal(inheritedValue.aiPrompt, "");
assert.equal(inheritedValue.aiPromptBasisKey, undefined);
assert.equal(inheritedValue.resolution, undefined);

const blankPromptDecision = requestModule.buildMultiAngleGenerationRequest({
  editorValue: inheritedValue,
  sourceImageUrl: "https://example.com/source.png",
});
assert.equal(
  blankPromptDecision.prompt.includes("Additional user requirements:"),
  false,
  "blank supplemental prompt should not append a hidden default"
);
assert.equal(
  blankPromptDecision.prompt.includes("Create a photorealistic new-camera view"),
  true,
  "empty AI state should keep the existing automatic prompt path"
);

const decision = requestModule.buildMultiAngleGenerationRequest({
  editorValue: {
    ...inheritedValue,
    camera: { yaw: 45, pitch: 20, distance: 3.4, fov: 70, roll: 0 },
    presetId: "custom",
    userPrompt: "保持包装标签文字清晰",
    resolution: "4k",
  },
  sourceImageUrl: "https://example.com/source.png",
  sourceWidth: 1920,
  sourceHeight: 1080,
  fallbackAspectRatio: "1:1",
  fallbackResolution: "1k",
  quality: "medium",
});

assert.equal(decision.outputSize.source, "natural-size");
assert.equal(decision.request.ratio, "16:9");
assert.equal(decision.request.resolution, "4k");
assert.equal(decision.request.quality, "medium");
assert.equal(decision.request.count, 4);
assert.equal(decision.request.model, "nano banana pro");
assert.equal(decision.request.providerId, "provider-1");
assert.deepEqual(decision.request.imageUrls, ["https://example.com/source.png"]);
assert.match(decision.prompt, /保持包装标签文字清晰/);
assert.equal(decision.outputSize.aspectRatio, "16:9");
assert.equal(decision.outputSize.resolution, "4k");
assert.throws(
  () => requestModule.buildMultiAngleGenerationRequest({ editorValue: inheritedValue, sourceImageUrl: "" }),
  /缺少源图片/
);

const abortController = new AbortController();
let capturedRequest;
let capturedSignal;
const clientResult = await clientModule.requestMultiAngleGeneration(
  {
    editorValue: inheritedValue,
    sourceImageUrl: "blob:test-source",
    sourceWidth: 1024,
    sourceHeight: 1536,
    quality: "high",
  },
  {
    signal: abortController.signal,
    resolveSourceImageUrl: async () => "data:image/png;base64,dGVzdA==",
    requestImage: async (request, options) => {
      capturedRequest = request;
      capturedSignal = options?.signal;
      return {
        ok: true,
        payload: {
          images: [
            { url: "https://example.com/result-1.png" },
            { url: " https://example.com/result-1.png " },
            { url: "https://example.com/result-2.png" },
          ],
        },
      };
    },
  }
);
assert.deepEqual(capturedRequest.imageUrls, ["data:image/png;base64,dGVzdA=="]);
assert.equal(capturedRequest.ratio, "2:3");
assert.equal(capturedRequest.resolution, "1k");
assert.equal(capturedSignal, abortController.signal);
assert.deepEqual(clientResult.imageUrls, [
  "https://example.com/result-1.png",
  "https://example.com/result-2.png",
]);

for (const token of [
  "requestAiImageForWorkflow",
  "buildMultiAngleGenerationRequest",
  "resolveSourceImageUrl",
  "signal: options.signal",
]) {
  assert.equal(clientSource.includes(token), true, `client should include ${token}`);
}
for (const forbiddenToken of ["/api/ai/image", "run_desktop_ai_image"]) {
  assert.equal(clientSource.includes(forbiddenToken), false, `client must use the shared facade instead of ${forbiddenToken}`);
}

const editorSource = await readFile(path.join(sourceDir, "MultiAngleEditor.tsx"), "utf8");
for (const token of [
  "useApiSettingsModelOptions",
  "MULTI_ANGLE_GENERATION_COUNTS",
  "MULTI_ANGLE_OUTPUT_RESOLUTIONS",
  'aria-label="生成模型"',
  'aria-label="生成数量"',
  'aria-label="输出分辨率"',
]) {
  assert.equal(editorSource.includes(token), true, `editor should include ${token}`);
}
assert.equal(editorSource.includes("aspectRatios.map"), false, "editor must not expose a size selector");
assert.equal(editorSource.includes("outputSize.aspectRatio"), false, "editor must not display the automatic aspect ratio");

const imageEditActionsSource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "canvas-operations", "use-image-edit-mode-actions.ts"),
  "utf8"
);
for (const token of ["model: imageParams.model", "providerId: imageParams.providerId", "count: imageParams.multiplier"]) {
  assert.equal(imageEditActionsSource.includes(token), true, `source settings should include ${token}`);
}

console.log("multi-angle generation request verification passed");
