import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const repoRoot = process.cwd();

function loadTsRuntime(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  assert.ok(existsSync(filePath), `Missing required file: ${relativePath}`);
  const output = ts.transpileModule(readFileSync(filePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const cjsModule = { exports: {} };
  vm.runInNewContext(output, { module: cjsModule, exports: cjsModule.exports }, { filename: relativePath });
  return cjsModule.exports;
}

const preflight = loadTsRuntime("src/components/workflow/agent/agent-generation-preflight.ts");
const source = {
  id: "ref-1",
  data: { kind: "image", status: "success", references: [] },
};
const generated = {
  id: "generated-1",
  data: {
    kind: "image",
    status: "running",
    references: [{ sourceNodeId: "ref-1" }],
    visualBrief: { sourceReferenceNodeIds: ["ref-1"] },
  },
};
const toolCalls = [{ id: "tool-1", name: "run_image_generation", arguments: { nodeId: "generated-1" } }];
const valid = preflight.validateAgentGenerationPreflight({
  nodes: [source, generated],
  edges: [{ id: "edge-1", source: "ref-1", target: "generated-1" }],
  toolCalls,
});
assert.equal(valid.ok, true);
assert.deepEqual(Array.from(valid.generatedNodeIds), ["generated-1"]);
assert.deepEqual(Array.from(valid.referenceNodeIds), ["ref-1"]);

const disconnected = preflight.validateAgentGenerationPreflight({
  nodes: [source, generated],
  edges: [],
  toolCalls,
});
assert.equal(disconnected.ok, false);
assert.match(disconnected.detail, /尚未连接/);

const reordered = preflight.validateAgentGenerationPreflight({
  nodes: [
    source,
    {
      ...generated,
      data: {
        ...generated.data,
        references: [{ sourceNodeId: "ref-other" }, { sourceNodeId: "ref-1" }],
        visualBrief: { sourceReferenceNodeIds: ["ref-1", "ref-other"] },
      },
    },
    { id: "ref-other", data: { kind: "image", status: "success", references: [] } },
  ],
  edges: [
    { id: "edge-1", source: "ref-1", target: "generated-1" },
    { id: "edge-2", source: "ref-other", target: "generated-1" },
  ],
  toolCalls,
});
assert.equal(reordered.ok, false);
assert.match(reordered.detail, /顺序/);

const notGenerating = preflight.validateAgentGenerationPreflight({
  nodes: [source, { ...generated, data: { ...generated.data, status: "idle" } }],
  edges: [{ id: "edge-1", source: "ref-1", target: "generated-1" }],
  toolCalls,
});
assert.equal(notGenerating.ok, false);
assert.match(notGenerating.detail, /生成中状态/);

assert.throws(
  () => preflight.assertAgentGenerationPreflight({ nodes: [source, generated], edges: [], toolCalls }),
  /Agent generation preflight failed/
);
console.log("Workflow Agent generation preflight verification passed.");
