import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

const repoRoot = process.cwd();
const sourceDir = path.join(repoRoot, "src", "components", "workflow", "multi-angle");
const outputDir = path.join(repoRoot, ".codex-runlogs", "multi-angle-ai-reason");
const foundationModuleNames = [
  "multi-angle-types",
  "multi-angle-camera",
  "multi-angle-presets",
  "multi-angle-prompt",
  "multi-angle-ai-prompt",
];

function assertIncludes(source, token, label) {
  assert.equal(source.includes(token), true, `${label} should include ${token}`);
}

await mkdir(outputDir, { recursive: true });
for (const moduleName of foundationModuleNames) {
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
  await writeFile(
    path.join(outputDir, `${moduleName}.mjs`),
    transpiled.outputText.replace(
      /from "(\.\/multi-angle-[^"]+)";/g,
      'from "$1.mjs";'
    ),
    "utf8"
  );
}

const clientSource = await readFile(
  path.join(sourceDir, "multi-angle-ai-prompt-client.ts"),
  "utf8"
);
const clientTranspiled = ts.transpileModule(clientSource, {
  compilerOptions: {
    module: ts.ModuleKind.ES2022,
    target: ts.ScriptTarget.ES2022,
  },
  fileName: "multi-angle-ai-prompt-client.ts",
  reportDiagnostics: true,
});
const clientErrors = (clientTranspiled.diagnostics ?? []).filter(
  (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
);
assert.equal(clientErrors.length, 0, "multi-angle AI prompt client should transpile");
await writeFile(
  path.join(outputDir, "ai-reason-client-stub.mjs"),
  'export async function runAiReasonForWorkflow() { throw new Error("unexpected default reason request"); }\n',
  "utf8"
);
await writeFile(
  path.join(outputDir, "multi-angle-ai-prompt-client.mjs"),
  clientTranspiled.outputText
    .replace(
      'from "../ai-runtime/ai-reason-client";',
      'from "./ai-reason-client-stub.mjs";'
    )
    .replace(
      /from "(\.\/multi-angle-[^"]+)";/g,
      'from "$1.mjs";'
    ),
  "utf8"
);

const clientModule = await import(
  `${pathToFileURL(path.join(outputDir, "multi-angle-ai-prompt-client.mjs")).href}?v=${Date.now()}`
);

const input = {
  sourceImageUrl: "blob:source-image",
  camera: { yaw: 180, pitch: 0, distance: 4, fov: 50, roll: 0 },
  presetId: "back-view",
  userPrompt: "Preserve the kitchen materials.",
  model: " gpt-5.6 ",
  providerId: " provider-chat ",
};
let capturedRequest;
const result = await clientModule.requestMultiAngleAiPrompt(input, {
  resolveSourceImageUrl: async () => "data:image/png;base64,dGVzdA==",
  requestReason: async (request) => {
    capturedRequest = request;
    return {
      ok: true,
      payload: {
        text: '```json\n{"finalPrompt":"从场景背面重新拍摄同一间厨房，并呈现明确的反向透视与遮挡关系。"}\n```',
      },
    };
  },
});

assert.equal(capturedRequest.task, "multi_angle_prompt");
assert.equal(capturedRequest.model, "gpt-5.6");
assert.equal(capturedRequest.providerId, "provider-chat");
assert.deepEqual(capturedRequest.imageUrls, ["data:image/png;base64,dGVzdA=="]);
assert.match(capturedRequest.prompt, /original reference image/);
assert.match(capturedRequest.prompt, /no distinct subject/);
assert.match(capturedRequest.prompt, /entirely in Simplified Chinese/);
assert.match(capturedRequest.prompt, /Automatic camera prompt:/);
assert.match(capturedRequest.prompt, /User additional requirements:\nPreserve the kitchen materials\./);
assert.equal(result.aiPrompt, "从场景背面重新拍摄同一间厨房，并呈现明确的反向透视与遮挡关系。");
assert.equal(result.basisKey, result.task.basisKey);

await assert.rejects(
  () =>
    clientModule.requestMultiAngleAiPrompt(
      { ...input, sourceImageUrl: "https://example.com/source.png" },
      {
        requestReason: async () => ({ ok: false, payload: { errorMessage: "private upstream detail" } }),
      }
    ),
  /AI 提示词生成失败/
);
await assert.rejects(
  () =>
    clientModule.requestMultiAngleAiPrompt(
      { ...input, sourceImageUrl: "https://example.com/source.png" },
      {
        requestReason: async () => ({ ok: true, payload: { content: '{"message":"missing"}' } }),
      }
    ),
  /没有返回可用的最终提示词/
);
await assert.rejects(
  () =>
    clientModule.requestMultiAngleAiPrompt(input, {
      resolveSourceImageUrl: async () => "blob:still-pending",
      requestReason: async () => {
        throw new Error("request should not run");
      },
    }),
  /尚未完成可用化/
);

const reasonClientSource = await readFile(
  path.join(repoRoot, "src", "components", "workflow", "ai-runtime", "ai-reason-client.ts"),
  "utf8"
);
const webRouteSource = await readFile(
  path.join(repoRoot, "src", "app", "api", "ai", "reason", "route.ts"),
  "utf8"
);
const tauriReasonSource = await readFile(
  path.join(repoRoot, "src-tauri", "src", "ai_reason.rs"),
  "utf8"
);

assertIncludes(reasonClientSource, "task?: string;", "shared reason request task field");
assertIncludes(webRouteSource, 'const MULTI_ANGLE_PROMPT_TASK = "multi_angle_prompt"', "Web task marker");
assertIncludes(webRouteSource, "imageUrls.length > 0 && !isMultiAnglePromptTask(task)", "Web reverse-prompt isolation");
assertIncludes(webRouteSource, "if (isMultiAnglePromptTask(args.task))", "Web explicit model bypass");
assertIncludes(webRouteSource, "? prompt", "Web direct multi-angle prompt");
assertIncludes(webRouteSource, "(!isMultiAnglePromptTask(task) ? messages : undefined)", "Web task message isolation");
assertIncludes(webRouteSource, "VISION_MODEL_ALLOWLIST", "legacy vision allowlist preservation");
assertIncludes(webRouteSource, "getReverseImagePrompt", "legacy reverse prompt preservation");

assertIncludes(tauriReasonSource, 'const MULTI_ANGLE_PROMPT_TASK: &str = "multi_angle_prompt"', "Tauri task marker");
assertIncludes(tauriReasonSource, "pub task: Option<String>", "Tauri task input");
assertIncludes(tauriReasonSource, "validate_multi_angle_prompt_input", "Tauri task validation");
assertIncludes(tauriReasonSource, "if !is_multi_angle_prompt_task(input)", "Tauri legacy message preservation");
assertIncludes(tauriReasonSource, "multi_angle_prompt_uses_direct_prompt_and_requested_provider_model", "Tauri task runtime test");

console.log("multi-angle AI reason verification passed");
