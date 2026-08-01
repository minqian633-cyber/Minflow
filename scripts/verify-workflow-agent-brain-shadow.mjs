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

function assertIncludes(source, needle, label) {
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert.ok(!source.includes(needle), `${label} should not include: ${needle}`);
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
  };
  vm.runInNewContext(output, sandbox, { filename: relativePath });
  return cjsModule.exports;
}

const schemas = loadTsRuntime("src/lib/workflow-agent/agent-brain-turn-schemas.ts");

const validExecutePlan = {
  decision: "execute",
  assistantReply: "我会按两张参考图的顺序生成两版。",
  intentSummary: "Generate two ordered-reference variants.",
  contextUsage: {
    useMessageImages: true,
    useSelectedImage: false,
    usePreviousGeneratedImage: false,
    usePendingPlan: false,
    orderedReferenceNodeIds: ["node-a", "node-b"],
    lineageMode: "explicit_references",
    reason: "The user explicitly referenced two images in order.",
  },
  action: {
    type: "generate_images",
    finalPrompts: ["Prompt A", "Prompt B"],
    requestedCount: 2,
    orderedReferenceNodeIds: ["node-a", "node-b"],
    lineageMode: "explicit_references",
  },
  confidence: 0.95,
  requiresCanvasExecution: true,
};

const validParsed = schemas.parseAgentBrainTurnPlan(validExecutePlan);
assert.equal(validParsed.failureReason, undefined, "valid Brain plan should parse");
assert.equal(validParsed.plan.decision, "execute", "valid Brain plan preserves decision");

const invalidProposal = schemas.parseAgentBrainTurnPlan({
  ...validExecutePlan,
  decision: "propose",
  action: undefined,
  requiresCanvasExecution: false,
});
assert.ok(invalidProposal.failureReason, "proposal without pendingPlan must fail safe");
assert.equal(invalidProposal.plan.decision, "reply", "invalid proposal falls back to reply");

const invalidFreshReference = schemas.parseAgentBrainTurnPlan({
  ...validExecutePlan,
  contextUsage: { ...validExecutePlan.contextUsage, lineageMode: "fresh" },
  action: { ...validExecutePlan.action, lineageMode: "fresh" },
});
assert.ok(invalidFreshReference.failureReason, "fresh lineage with references must fail safe");

let capturedReasoningInput;
let reasoningContent = JSON.stringify(validExecutePlan);
const planner = loadTsRuntime("src/lib/workflow-agent/agent-brain-turn-planner.ts", {
  "./agent-brain-turn-schemas": schemas,
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async (input) => {
      capturedReasoningInput = input;
      return { content: reasoningContent };
    },
  },
  "./image-question-planner": {
    collectImageQuestionImages: ({ referenceImages }) =>
      referenceImages.map((image) => ({ ...image, imageId: `node:${image.nodeId}`, source: "message_chip", imageUrlKind: "http" })),
    prepareImageQuestionImagesForReasoning: async ({ images }) => ({
      images: images.map((image) => ({ ...image, providerImageUrl: image.imageUrl, transportOutputKind: "remote_url" })),
      diagnostics: {},
    }),
  },
});

const visualTaskContextPack = {
  userMessage: "按图1和图2生成两张。",
  messageImages: [
    {
      imageId: "message-a",
      nodeId: "node-a",
      label: "图1",
      imageUrl: "https://example.test/a.png",
      source: "message_chip",
      isUserAttached: true,
    },
    {
      imageId: "message-b",
      nodeId: "node-b",
      label: "图2",
      imageUrl: "https://example.test/b.png",
      source: "message_chip",
      isUserAttached: true,
    },
  ],
  selectedImages: [
    {
      imageId: "selected-c",
      nodeId: "node-c",
      label: "ambient",
      imageUrl: "https://example.test/c.png",
      source: "selected_node",
    },
  ],
  currentImageCandidates: [],
  recentVisualBriefTasks: [],
  capabilities: {
    canUseMaskEdit: false,
    canUseInPlaceEdit: false,
    overwritesExistingImage: false,
    executionMode: "controlled_regenerate_new_node",
  },
};

const plannerResult = await planner.planAgentBrainTurn({
  userMessage: "按图1和图2生成两张。",
  visualTaskContextPack,
});
assert.equal(plannerResult.failureReason, undefined, "planner accepts a valid Brain response");

const userMessage = capturedReasoningInput.messages[1];
assert.ok(Array.isArray(userMessage.content), "Brain user message must support multimodal content");
const imageUrls = Array.from(userMessage.content)
  .filter((part) => part.type === "image_url")
  .map((part) => part.image_url.url);
assert.deepEqual(
  imageUrls,
  ["https://example.test/a.png", "https://example.test/b.png", "https://example.test/c.png"],
  "Brain image inputs preserve explicit reference order before ambient selection"
);
assertIncludes(userMessage.content[0].text, '"orderedExplicitReferenceIds": [', "Brain safe context");
assertIncludes(userMessage.content[0].text, '"node-a"', "Brain allowed reference ids");
assertIncludes(userMessage.content[0].text, '"node-b"', "Brain allowed reference ids");

reasoningContent = JSON.stringify({
  ...validExecutePlan,
  contextUsage: {
    ...validExecutePlan.contextUsage,
    orderedReferenceNodeIds: ["invented-node"],
  },
  action: {
    ...validExecutePlan.action,
    orderedReferenceNodeIds: ["invented-node"],
  },
});
const unknownReferenceResult = await planner.planAgentBrainTurn({
  userMessage: "生成。",
  visualTaskContextPack,
});
assertIncludes(unknownReferenceResult.failureReason, "unknown_reference_id", "unknown reference guard");
assert.equal(unknownReferenceResult.plan.decision, "reply", "unknown reference fails open without canvas execution");

let shadowPlannerCalls = 0;
const shadow = loadTsRuntime("src/lib/workflow-agent/agent-brain-shadow.ts", {
  "./agent-brain-turn-planner": {
    planAgentBrainTurn: async () => {
      shadowPlannerCalls += 1;
      return validParsed;
    },
  },
});

const disabledShadow = await shadow.runAgentBrainTurnShadow({
  enabled: false,
  plannerInput: { userMessage: "生成两张。" },
});
assert.equal(shadowPlannerCalls, 0, "disabled shadow mode must not call the Brain");
assert.equal(disabledShadow.diagnostic.applied, false, "shadow result is never applied");

const enabledShadow = await shadow.runAgentBrainTurnShadow({
  enabled: true,
  plannerInput: { userMessage: "生成两张。" },
});
assert.equal(shadowPlannerCalls, 1, "enabled shadow mode calls the Brain exactly once");
assert.equal(enabledShadow.diagnostic.applied, false, "enabled shadow mode still cannot affect execution");
assert.equal(enabledShadow.diagnostic.decision, "execute", "shadow diagnostic records the Brain decision");
const primaryResult = await shadow.runAgentBrainTurnPrimary({ userMessage: "生成两张。" });
assert.equal(shadowPlannerCalls, 2, "primary Brain calls the planner exactly once per turn");
assert.equal(primaryResult.plan.decision, "execute", "primary Brain returns the validated decision");

const orchestrator = read("src/lib/workflow-agent/agent-orchestrator.ts");
const agentTypes = read("src/lib/workflow-agent/agent-types.ts");
const brainPlannerSource = read("src/lib/workflow-agent/agent-brain-turn-planner.ts");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");
const webRoute = read("src/app/api/workflow-agent/run/route.ts");
const desktopRunClient = read("src-tauri-ui/src/workflow-agent-run-client.desktop.ts");

assertIncludes(orchestrator, 'logPlannerEvent("agent_brain_primary_diagnostic"', "primary Brain diagnostic event");
assert.ok(
  orchestrator.indexOf("runAgentBrainTurnPrimary({") < orchestrator.indexOf("planSemanticTurn({"),
  "unified Brain must decide the turn before the legacy semantic planner"
);
assertNotIncludes(agentTypes, "brainShadowMode", "public Agent request contract");
assertNotIncludes(brainPlannerSource, "AgentImageGenerationSettings", "Brain planner execution settings");
assertNotIncludes(brainPlannerSource, "imageGenerationSettings", "Brain planner execution settings");
assertNotIncludes(workflowCanvas, "agent-brain-turn", "WorkflowCanvas Brain implementation");
assertIncludes(webRoute, "runWorkflowAgentOrchestrator", "Web shared orchestrator adapter");
assertIncludes(desktopRunClient, "runWorkflowAgentOrchestrator", "Tauri shared orchestrator adapter");

console.log("Workflow Agent unified Brain shadow verification passed.");
