import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) throw new Error(`Missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function loadTsRuntime(relativePath) {
  const output = ts.transpileModule(read(relativePath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  vm.runInNewContext(output, {
    module: cjsModule,
    exports: cjsModule.exports,
    require,
    Promise,
  }, { filename: relativePath });
  return cjsModule.exports;
}

const imageBatch = loadTsRuntime("src/lib/workflow-agent/agent-image-batch.ts");
const batchRunner = loadTsRuntime("src/components/workflow/agent/agent-tool-call-batch-runner.ts");

const brainPriority = imageBatch.resolveAgentImageBatchSpec({
  requestedCount: 2,
  imageGenerationSettings: {
    model: "configured-model",
    aspectRatio: "16:9",
    resolution: "2k",
    multiplier: "8x",
  },
});
assert.equal(brainPriority.batchCount, 2);
assert.equal(brainPriority.countSource, "brain");
assert.equal(brainPriority.nodeImageGenerationSettings.multiplier, "1x");
assert.equal(brainPriority.nodeImageGenerationSettings.model, "configured-model");
assert.equal(brainPriority.nodeImageGenerationSettings.aspectRatio, "16:9");
assert.equal(brainPriority.nodeImageGenerationSettings.resolution, "2k");

const legacySettingsMustNotControlCount = imageBatch.resolveAgentImageBatchSpec({
  imageGenerationSettings: { multiplier: "4x", quality: "high" },
});
assert.equal(legacySettingsMustNotControlCount.batchCount, 1);
assert.equal(legacySettingsMustNotControlCount.countSource, "default");
assert.equal(legacySettingsMustNotControlCount.nodeImageGenerationSettings.multiplier, "1x");
assert.equal(legacySettingsMustNotControlCount.nodeImageGenerationSettings.quality, "high");

const defaultFallback = imageBatch.resolveAgentImageBatchSpec({});
assert.equal(defaultFallback.batchCount, 1);
assert.equal(defaultFallback.countSource, "default");
assert.equal(defaultFallback.nodeImageGenerationSettings.multiplier, "1x");

let activeCount = 0;
let maxActiveCount = 0;
const started = [];
const completed = [];
const sequentialResults = await batchRunner.runAgentToolCallsSequentially(
  ["node-1", "node-2", "node-3", "node-4"],
  async (nodeId, index) => {
    activeCount += 1;
    maxActiveCount = Math.max(maxActiveCount, activeCount);
    started.push(nodeId);
    await Promise.resolve();
    const result = index === 1 ? "failed" : "succeeded";
    completed.push(`${nodeId}:${result}`);
    activeCount -= 1;
    return { nodeId, result };
  }
);
assert.equal(maxActiveCount, 1, "a batch must never overlap image requests");
assert.deepEqual(started, ["node-1", "node-2", "node-3", "node-4"]);
assert.deepEqual(completed, ["node-1:succeeded", "node-2:failed", "node-3:succeeded", "node-4:succeeded"]);
assert.equal(sequentialResults.length, 4, "a failed item result must not prevent later items from running");
assert.equal(
  batchRunner.resolveAgentToolBatchTerminalStatus({ succeededCount: 4, failedCount: 0, cancelledCount: 0 }),
  "completed"
);
assert.equal(
  batchRunner.resolveAgentToolBatchTerminalStatus({ succeededCount: 3, failedCount: 1, cancelledCount: 0 }),
  "partially_failed"
);
assert.equal(
  batchRunner.resolveAgentToolBatchTerminalStatus({ succeededCount: 1, failedCount: 0, cancelledCount: 3 }),
  "partially_failed"
);
assert.equal(
  batchRunner.resolveAgentToolBatchTerminalStatus({ succeededCount: 0, failedCount: 0, cancelledCount: 4 }),
  "failed"
);

const agentHook = read("src/components/workflow/agent/use-workflow-agent.ts");
const applyPatchesStart = agentHook.indexOf("const applyPatchesToCanvas");
const applyPatchesEnd = agentHook.indexOf("const executeSequentialPlan", applyPatchesStart);
const applyPatchesBlock = agentHook.slice(applyPatchesStart, applyPatchesEnd);
const applyIndex = applyPatchesBlock.indexOf("await commitCanvasState(result.nodes, result.edges");
const runIndex = applyPatchesBlock.indexOf("await runFrontendToolCalls(toolCalls, { nodes: result.nodes, edges: result.edges }");
assert.ok(applyIndex !== -1 && runIndex !== -1 && applyIndex < runIndex, "the complete node/reference patch batch must commit before the first tool request");
assert.ok(agentHook.includes("runAgentToolCallsSequentially("), "native image batches must use the serial runner");
assert.ok(!agentHook.includes("runParallelImageGenerationToolCalls"), "the former parallel image branch must stay removed");

const batchSource = read("src/lib/workflow-agent/agent-image-batch.ts");
assert.ok(!batchSource.includes('"panel"'), "Agent batch count source must not include a panel setting");
assert.ok(batchSource.includes("const batchCount = requestedCount ?? 1;"), "Agent batch count must come from Brain request or default");

const brainPlanner = read("src/lib/workflow-agent/agent-brain-turn-planner.ts");
assert.ok(brainPlanner.includes("count comes only from the user's natural-language intent"), "Brain count source is natural language");
assert.ok(brainPlanner.includes("independent image-generation task and independent canvas image node"), "Brain must plan independent output nodes");

console.log("Workflow Agent image batch and serial refill verification passed.");
