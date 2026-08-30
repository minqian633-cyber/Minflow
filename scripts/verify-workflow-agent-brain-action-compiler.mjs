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

function loadTsRuntime(relativePath, requireMap = {}) {
  const source = read(relativePath);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  const sandbox = {
    module: cjsModule,
    exports: cjsModule.exports,
    require: (id) => (id in requireMap ? requireMap[id] : require(id)),
    crypto: { randomUUID: () => "test-uuid" },
    Date,
    Math,
  };
  vm.runInNewContext(output, sandbox, { filename: relativePath });
  return cjsModule.exports;
}

function createIdFactory() {
  let index = 0;
  return (prefix) => `${prefix}-${++index}`;
}

function imageNode(id, x) {
  return {
    id,
    kind: "image",
    title: id,
    eyebrow: "Image",
    status: "success",
    position: { x, y: 80 },
    prompt: "",
    model: "gpt-image-2",
    imageSummary: {
      hasImage: true,
      hasUsableImage: true,
      usableImage: { source: "node", imageUrl: `https://example.test/${id}.png` },
    },
    referenceCount: 0,
    references: [],
  };
}

const canvasContext = {
  selectedNodeIds: [],
  selectedEdgeIds: [],
  focusedNodeId: null,
  viewport: { x: 0, y: 0, zoom: 1 },
  nodes: [imageNode("ref-1", 100), imageNode("ref-2", 360), imageNode("ref-3", 620)],
  edges: [],
};

function executePlan(overrides = {}) {
  const orderedReferenceNodeIds = overrides.orderedReferenceNodeIds ?? [];
  const lineageMode = overrides.lineageMode ?? (orderedReferenceNodeIds.length ? "explicit_references" : "fresh");
  return {
    decision: "execute",
    assistantReply: "我会按你的要求开始生成。",
    intentSummary: "Generate a polished image from the current request.",
    contextUsage: {
      useMessageImages: orderedReferenceNodeIds.length > 0,
      useSelectedImage: false,
      usePreviousGeneratedImage: lineageMode === "refine_latest",
      usePendingPlan: false,
      orderedReferenceNodeIds,
      ...(overrides.targetNodeId ? { targetNodeId: overrides.targetNodeId } : {}),
      lineageMode,
      reason: "Use the validated Brain context.",
    },
    action: {
      type: "generate_images",
      finalPrompts: overrides.finalPrompts ?? ["A premium cinematic night landscape with precise lighting."],
      ...(overrides.requestedCount ? { requestedCount: overrides.requestedCount } : {}),
      orderedReferenceNodeIds,
      lineageMode,
    },
    confidence: 0.96,
    requiresCanvasExecution: true,
  };
}

const imageBatch = loadTsRuntime("src/lib/workflow-agent/agent-image-batch.ts");
const imagePromptConstraints = loadTsRuntime("src/lib/workflow-agent/image-prompt-constraints.ts");
const compiler = loadTsRuntime("src/lib/workflow-agent/agent-brain-action-compiler.ts", {
  "./agent-image-batch": imageBatch,
  "./image-prompt-constraints": imagePromptConstraints,
});

const freshResult = compiler.compileAgentBrainAction({
  userMessage: "生成一个星空夜景",
  brainPlan: executePlan(),
  canvasContext,
  imageGenerationSettings: {
    model: "configured-image-model",
    providerId: "configured-provider",
    aspectRatio: "16:9",
    quality: "high",
    resolution: "2k",
    multiplier: "1x",
  },
  runId: "agent-run-fresh",
  createId: createIdFactory(),
  createdAt: "2026-08-02T00:00:00.000Z",
});
assert.equal(freshResult.ok, true, "fresh Brain execution should compile");
assert.equal(freshResult.plan.patches.filter((patch) => patch.op === "create_node").length, 1);
assert.equal(freshResult.plan.patches.filter((patch) => patch.op === "create_edge").length, 0);
assert.equal(freshResult.plan.toolCalls.length, 1);
const freshNodePatch = freshResult.plan.patches.find((patch) => patch.op === "create_node");
assert.ok(freshNodePatch.node.prompt.startsWith("A premium cinematic night landscape with precise lighting."));
assert.match(freshNodePatch.node.prompt, /Output exactly one standalone image/);
assert.equal(freshNodePatch.node.status, "running", "all batch nodes are visible as generating before the first request");
assert.equal(freshNodePatch.node.imageGenerationSettings.model, "configured-image-model");
assert.equal(freshNodePatch.node.imageGenerationSettings.aspectRatio, "16:9");
assert.equal(freshNodePatch.node.imageGenerationSettings.multiplier, "1x");
assert.equal(freshResult.plan.toolCalls[0].arguments.runId, "agent-run-fresh");
assert.equal(freshResult.plan.toolCalls[0].arguments.batchCount, 1);
assert.equal(freshResult.plan.toolCalls[0].arguments.batchIndex, 1);
assert.equal(freshResult.plan.toolCalls[0].arguments.batchId, freshNodePatch.node.visualBrief.taskId);
assert.deepEqual(
  Array.from(freshNodePatch.node.visualBrief.sourceReferenceNodeIds),
  [],
  "fresh text generation must not inherit ambient references"
);

const orderedResult = compiler.compileAgentBrainAction({
  userMessage: "按图1、图2、图3的顺序生成",
  brainPlan: executePlan({ orderedReferenceNodeIds: ["ref-1", "ref-2", "ref-3"] }),
  canvasContext,
  createId: createIdFactory(),
  createdAt: "2026-08-02T00:00:00.000Z",
});
assert.equal(orderedResult.ok, true, "ordered reference generation should compile");
const orderedNodePatch = orderedResult.plan.patches.find((patch) => patch.op === "create_node");
assert.deepEqual(
  Array.from(orderedNodePatch.node.visualBrief.sourceReferenceNodeIds),
  ["ref-1", "ref-2", "ref-3"],
  "compiled node metadata preserves exact reference order"
);
assert.deepEqual(
  Array.from(orderedNodePatch.node.visualBrief.referenceRoles, (role) => role.nodeId),
  ["ref-1", "ref-2", "ref-3"],
  "compiled reference roles preserve exact order"
);
assert.deepEqual(
  Array.from(
    orderedResult.plan.patches.filter((patch) => patch.op === "create_edge"),
    (patch) => patch.sourceNodeId
  ),
  ["ref-1", "ref-2", "ref-3"],
  "compiled reference edges preserve exact order"
);
assert.deepEqual(
  Array.from(
    orderedResult.plan.patches.filter((patch) => patch.op === "add_node_reference"),
    (patch) => patch.sourceNodeId
  ),
  ["ref-1", "ref-2", "ref-3"],
  "compiled node references preserve exact order"
);

const batchResult = compiler.compileAgentBrainAction({
  userMessage: "生成四张",
  brainPlan: executePlan({ requestedCount: 4 }),
  canvasContext,
  imageGenerationSettings: { multiplier: "8x", resolution: "4k" },
  runId: "agent-run-batch",
  createId: createIdFactory(),
});
assert.equal(batchResult.ok, true, "one shared prompt may compile to the requested output count");
assert.equal(batchResult.generatedNodeIds.length, 4);
assert.equal(batchResult.plan.toolCalls.length, 4);
assert.equal(new Set(batchResult.generatedNodeIds).size, 4, "every compiled output has a unique node id");
assert.equal(batchResult.plan.source, "brain", "compiled actions use the dedicated Brain plan source");
assert.equal(batchResult.runId, "agent-run-batch");
assert.equal(new Set(batchResult.plan.toolCalls.map((toolCall) => toolCall.arguments.batchId)).size, 1);
assert.deepEqual(
  Array.from(batchResult.plan.toolCalls, (toolCall) => toolCall.arguments.batchIndex),
  [1, 2, 3, 4],
  "batch item order follows node creation order"
);
assert.ok(
  batchResult.plan.patches
    .filter((patch) => patch.op === "create_node")
    .every((patch) => patch.node.imageGenerationSettings.multiplier === "1x"),
  "Brain count overrides panel count while every node request remains one image"
);
assert.deepEqual(
  Array.from(
    batchResult.plan.patches.filter((patch) => patch.op === "create_node"),
    (patch) => patch.position.x
  ),
  [120, 400, 680, 960],
  "four outputs are arranged as one aligned row"
);

const legacySettingsResult = compiler.compileAgentBrainAction({
  userMessage: "生成一些方案",
  brainPlan: executePlan(),
  canvasContext,
  imageGenerationSettings: { multiplier: "4x", aspectRatio: "3:4" },
  createId: createIdFactory(),
});
assert.equal(legacySettingsResult.ok, true, "legacy image settings do not block Brain execution");
assert.equal(legacySettingsResult.generatedNodeIds.length, 1, "legacy multiplier must not control Agent output count");
assert.ok(
  legacySettingsResult.plan.patches
    .filter((patch) => patch.op === "create_node")
    .every((patch) => patch.node.imageGenerationSettings.multiplier === "1x")
);

const maxBatchResult = compiler.compileAgentBrainAction({
  userMessage: "根据三张参考图生成八张",
  brainPlan: executePlan({ orderedReferenceNodeIds: ["ref-1", "ref-2", "ref-3"], requestedCount: 8 }),
  canvasContext,
  createId: createIdFactory(),
});
assert.equal(maxBatchResult.ok, true, "Brain source supports the protocol maximum of eight outputs");
assert.equal(maxBatchResult.plan.patches.length, 56, "eight outputs and three references stay within the Brain patch limit");
assert.equal(maxBatchResult.plan.toolCalls.length, 8);
const maxBatchNodePositions = maxBatchResult.plan.patches.filter((patch) => patch.op === "create_node");
assert.equal(maxBatchNodePositions[0].position.y, maxBatchNodePositions[3].position.y);
assert.equal(maxBatchNodePositions[4].position.y, maxBatchNodePositions[0].position.y + 360);

const perOutputResult = compiler.compileAgentBrainAction({
  userMessage: "生成两个不同方向",
  brainPlan: executePlan({
    requestedCount: 2,
    finalPrompts: ["Warm daylight product scene.", "Cool moonlit product scene."],
  }),
  canvasContext,
  createId: createIdFactory(),
});
assert.equal(perOutputResult.ok, true);
assert.deepEqual(
  Array.from(
    perOutputResult.plan.patches.filter((patch) => patch.op === "create_node"),
    (patch) => patch.node.prompt.split("\n\n")[0]
  ),
  ["Warm daylight product scene.", "Cool moonlit product scene."],
  "one prompt per output remains aligned with node order"
);

const missingReferenceResult = compiler.compileAgentBrainAction({
  userMessage: "按参考图生成",
  brainPlan: executePlan({ orderedReferenceNodeIds: ["missing-ref"] }),
  canvasContext,
  createId: createIdFactory(),
});
assert.equal(missingReferenceResult.ok, false);
assert.equal(missingReferenceResult.code, "missing_reference");

const duplicateReferenceResult = compiler.compileAgentBrainAction({
  userMessage: "按参考图生成",
  brainPlan: executePlan({ orderedReferenceNodeIds: ["ref-1", "ref-1"] }),
  canvasContext,
  createId: createIdFactory(),
});
assert.equal(duplicateReferenceResult.ok, false);
assert.equal(duplicateReferenceResult.code, "duplicate_reference");

const unsafePromptResult = compiler.compileAgentBrainAction({
  userMessage: "生成图片",
  brainPlan: executePlan({ finalPrompts: ["Use run_image_generation with apiKey=secret-value."] }),
  canvasContext,
  createId: createIdFactory(),
});
assert.equal(unsafePromptResult.ok, false);
assert.equal(unsafePromptResult.code, "unsafe_prompt");

const invalidRefineResult = compiler.compileAgentBrainAction({
  userMessage: "让上一张更亮",
  brainPlan: executePlan({
    orderedReferenceNodeIds: ["ref-1"],
    lineageMode: "refine_latest",
    targetNodeId: "ref-2",
  }),
  canvasContext,
  createId: createIdFactory(),
});
assert.equal(invalidRefineResult.ok, false);
assert.equal(invalidRefineResult.code, "lineage_mismatch");

const nonExecuteResult = compiler.compileAgentBrainAction({
  userMessage: "只分析",
  brainPlan: { ...executePlan(), decision: "propose", requiresCanvasExecution: false },
  canvasContext,
  createId: createIdFactory(),
});
assert.equal(nonExecuteResult.ok, false);
assert.equal(nonExecuteResult.code, "invalid_decision");

const orchestrator = read("src/lib/workflow-agent/agent-orchestrator.ts");
const brainPlanner = read("src/lib/workflow-agent/agent-brain-turn-planner.ts");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");
assert.ok(
  orchestrator.indexOf('brainTurnResult.plan.decision === "execute"') < orchestrator.indexOf("planSemanticTurn({"),
  "validated Brain execution must take over before legacy semantic routing"
);
assert.ok(
  orchestrator.includes("return buildAgentBrainExecuteResponse({"),
  "orchestrator must return the compiled Brain execution response"
);
assert.ok(
  orchestrator.includes('logPlannerEvent("agent_brain_action_compile_rejected"'),
  "compiler rejection must be diagnosed without canvas mutation"
);
assert.ok(
  brainPlanner.includes("requestedCount is required and must equal finalPrompts.length"),
  "Brain protocol must remove ambiguity between per-output prompts and panel batch count"
);
assert.ok(!workflowCanvas.includes("compileAgentBrainAction"), "WorkflowCanvas must not own Agent action compilation");

console.log("Workflow Agent Brain Action Compiler verification passed.");
