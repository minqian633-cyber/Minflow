import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

const repoRoot = process.cwd();
const sourceDir = path.join(repoRoot, "src", "components", "workflow", "multi-angle");
const outputDir = path.join(repoRoot, ".codex-runlogs", "multi-angle-ai-prompt");
const moduleNames = [
  "multi-angle-types",
  "multi-angle-camera",
  "multi-angle-presets",
  "multi-angle-prompt",
  "multi-angle-ai-prompt",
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

async function importModule(moduleName) {
  return import(
    `${pathToFileURL(path.join(outputDir, `${moduleName}.mjs`)).href}?v=${Date.now()}`
  );
}

const promptModule = await importModule("multi-angle-prompt");
const aiPromptModule = await importModule("multi-angle-ai-prompt");

const {
  buildMultiAngleAiPromptBasisKey,
  buildMultiAngleAiPromptTask,
  isMultiAngleAiPromptCurrent,
  parseMultiAngleAiPromptResponse,
  resolveMultiAngleGenerationPrompt,
} = aiPromptModule;

const camera = { yaw: 180, pitch: 5, distance: 4, fov: 50, roll: 0 };
const basisInput = { camera, presetId: "back-view" };
const basisKey = buildMultiAngleAiPromptBasisKey(basisInput);

assert.equal(
  buildMultiAngleAiPromptBasisKey({ camera: { ...camera }, presetId: "back-view" }),
  basisKey,
  "the same normalized camera should always produce the same basis key"
);

for (const [parameter, value] of Object.entries({
  yaw: 179,
  pitch: 6,
  distance: 4.1,
  fov: 51,
  roll: 1,
})) {
  assert.notEqual(
    buildMultiAngleAiPromptBasisKey({
      camera: { ...camera, [parameter]: value },
      presetId: "back-view",
    }),
    basisKey,
    `${parameter} changes should invalidate the AI prompt basis`
  );
}
assert.notEqual(
  buildMultiAngleAiPromptBasisKey({ camera, presetId: "custom" }),
  basisKey,
  "preset changes should invalidate the AI prompt basis"
);

const aiPrompt =
  "Render the same kitchen from the opposite side, revealing the woman's face and the coherent area behind her.";
const userPrompt = "Preserve the cabinet materials.";
const validSelection = {
  ...basisInput,
  userPrompt,
  aiPrompt,
  aiPromptBasisKey: basisKey,
};
assert.equal(isMultiAngleAiPromptCurrent(validSelection), true);
assert.equal(
  resolveMultiAngleGenerationPrompt(validSelection),
  aiPrompt,
  "a current AI prompt should fully replace the automatic prompt"
);
assert.equal(resolveMultiAngleGenerationPrompt(validSelection).includes(userPrompt), false);
assert.equal(
  resolveMultiAngleGenerationPrompt(validSelection).includes("Create a photorealistic new-camera view"),
  false,
  "the automatic prompt must not be appended again after AI rewriting"
);

const expectedFallback = promptModule.buildMultiAngleGenerationPrompt({
  ...basisInput,
  userPrompt,
});
assert.equal(
  resolveMultiAngleGenerationPrompt({
    ...validSelection,
    camera: { ...camera, pitch: 10 },
  }),
  promptModule.buildMultiAngleGenerationPrompt({
    camera: { ...camera, pitch: 10 },
    presetId: "back-view",
    userPrompt,
  }),
  "a stale AI prompt should fall back to the current automatic path"
);
assert.equal(
  resolveMultiAngleGenerationPrompt({
    ...basisInput,
    userPrompt,
    aiPrompt: "",
    aiPromptBasisKey: basisKey,
  }),
  expectedFallback,
  "an empty AI prompt should preserve the existing generation path"
);

const task = buildMultiAngleAiPromptTask({
  sourceImageUrl: "https://example.com/source.png",
  ...basisInput,
  userPrompt,
});
assert.equal(task.task, "multi_angle_prompt");
assert.equal(task.sourceImageUrl, "https://example.com/source.png");
assert.equal(task.basisKey, basisKey);
assert.deepEqual(task.camera, camera);
assert.equal(task.basePrompt, expectedFallback);
assert.match(task.prompt, /original reference image/);
assert.match(task.prompt, /may contain clear subjects or no distinct subject/);
assert.match(task.prompt, /concrete visible evidence from this image/);
assert.match(task.prompt, /entirely in Simplified Chinese/);
assert.match(task.prompt, /Do not return an English prompt or a bilingual prompt/);
assert.match(task.prompt, /Automatic camera prompt:/);
assert.match(task.prompt, /User additional requirements:/);
assert.match(task.prompt, new RegExp(userPrompt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
assert.match(task.prompt, /"finalPrompt"/);
const taskWithoutUserPrompt = buildMultiAngleAiPromptTask({
  sourceImageUrl: "https://example.com/source.png",
  ...basisInput,
});
assert.equal(taskWithoutUserPrompt.prompt.includes("User additional requirements:"), false);
assert.throws(
  () => buildMultiAngleAiPromptTask({ sourceImageUrl: " ", ...basisInput }),
  /requires a source image/
);

assert.equal(parseMultiAngleAiPromptResponse({ finalPrompt: "  object prompt  " }), "object prompt");
assert.equal(
  parseMultiAngleAiPromptResponse('{"finalPrompt":"json prompt"}'),
  "json prompt"
);
assert.equal(
  parseMultiAngleAiPromptResponse('```json\n{"finalPrompt":"fenced json prompt"}\n```'),
  "fenced json prompt"
);
assert.equal(
  parseMultiAngleAiPromptResponse("```\nfenced plain prompt\n```"),
  "fenced plain prompt"
);
assert.equal(parseMultiAngleAiPromptResponse("plain final prompt"), "plain final prompt");
assert.equal(parseMultiAngleAiPromptResponse('{"message":"missing final prompt"}'), "");
assert.equal(parseMultiAngleAiPromptResponse("   "), "");
assert.equal(parseMultiAngleAiPromptResponse(null), "");

console.log("multi-angle AI prompt verification passed");
