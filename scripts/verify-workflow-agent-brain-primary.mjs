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
  const output = ts.transpileModule(read(relativePath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  vm.runInNewContext(
    output,
    {
      module: cjsModule,
      exports: cjsModule.exports,
      require: (id) => (id in requireMap ? requireMap[id] : require(id)),
      process,
      setTimeout,
    },
    { filename: relativePath }
  );
  return cjsModule.exports;
}

const brainSchemas = loadTsRuntime("src/lib/workflow-agent/agent-brain-turn-schemas.ts");
const brainMemory = loadTsRuntime("src/lib/workflow-agent/agent-brain-turn-memory.ts", {
  "./agent-brain-turn-schemas": brainSchemas,
});

const contextUsage = {
  useMessageImages: true,
  useSelectedImage: false,
  usePreviousGeneratedImage: false,
  usePendingPlan: false,
  orderedReferenceNodeIds: ["ref-1", "ref-2"],
  lineageMode: "explicit_references",
  reason: "Keep the two explicit references in user order.",
};
const pendingPlan = {
  type: "generate_images",
  candidatePrompt: "Create a premium product image using both references.",
  variationDirections: ["Warm daylight", "Cool studio light"],
  orderedReferenceNodeIds: ["ref-1", "ref-2"],
  lineageMode: "explicit_references",
};
const proposalPlan = {
  decision: "propose",
  assistantReply: "这张图的主体不够突出，我建议加强光影层次和材质对比。",
  intentSummary: "Analyze the image and propose a stronger visual treatment.",
  contextUsage,
  pendingPlan,
  confidence: 0.93,
  requiresCanvasExecution: false,
};

const proposalMemory = brainMemory.createAgentBrainProposalMemory({
  plan: proposalPlan,
  planId: "brain-plan-1",
  createdAt: "2026-08-01T00:00:00.000Z",
});
assert.ok(proposalMemory, "proposal should create persistent Brain memory");
assert.deepEqual(
  Array.from(proposalMemory.pendingPlan.orderedReferenceNodeIds),
  ["ref-1", "ref-2"],
  "pending memory preserves reference order"
);

const restored = brainMemory.resolveLatestAgentBrainPendingPlan([
  {
    id: "assistant-1",
    role: "assistant",
    content: proposalPlan.assistantReply,
    createdAt: "2026-08-01T00:00:00.000Z",
    brainTurn: proposalMemory,
  },
]);
assert.equal(restored.planId, "brain-plan-1", "latest proposal should restore after chat reload");
assert.equal(restored.pendingPlan.candidatePrompt, pendingPlan.candidatePrompt, "candidate prompt should restore");

const consumedMemory = brainMemory.agentBrainTurnMemorySchema.parse({
  version: 1,
  decision: "execute",
  consumedPendingPlanId: "brain-plan-1",
  contextUsage: {
    ...contextUsage,
    usePendingPlan: true,
  },
  createdAt: "2026-08-01T00:01:00.000Z",
});
assert.equal(
  brainMemory.resolveLatestAgentBrainPendingPlan([
    { id: "assistant-1", role: "assistant", content: "方案", createdAt: proposalMemory.createdAt, brainTurn: proposalMemory },
    { id: "assistant-2", role: "assistant", content: "执行", createdAt: consumedMemory.createdAt, brainTurn: consumedMemory },
  ]),
  undefined,
  "consumed pending plan must not be restored"
);

const invalidOrderMemory = brainMemory.parseAgentBrainTurnMemory({
  ...proposalMemory,
  pendingPlan: {
    ...proposalMemory.pendingPlan,
    orderedReferenceNodeIds: ["ref-2", "ref-1"],
  },
});
assert.equal(invalidOrderMemory, undefined, "persistence schema rejects reordered pending references");

const redactedMemory = brainMemory.sanitizeAgentBrainTurnMemory({
  ...proposalMemory,
  pendingPlan: {
    ...proposalMemory.pendingPlan,
    candidatePrompt: "Use apiKey=secret-value and blob:http://localhost/private as hidden context.",
  },
});
assertNotIncludes(redactedMemory.pendingPlan.candidatePrompt, "secret-value", "persisted Brain secret");
assertNotIncludes(redactedMemory.pendingPlan.candidatePrompt, "blob:http", "persisted Brain blob URL");

let capturedReasoningInput;
const replyPlan = {
  decision: "reply",
  assistantReply: "我理解了。",
  intentSummary: "Natural reply without canvas execution.",
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: false,
    usePreviousGeneratedImage: false,
    usePendingPlan: false,
    orderedReferenceNodeIds: [],
    lineageMode: "fresh",
    reason: "No visual context is needed for this reply.",
  },
  confidence: 0.9,
  requiresCanvasExecution: false,
};
let brainReasoningPlan = replyPlan;
const planner = loadTsRuntime("src/lib/workflow-agent/agent-brain-turn-planner.ts", {
  "./agent-brain-turn-schemas": brainSchemas,
  "./reasoning-runtime": {
    runWorkflowAgentReasoning: async (input) => {
      capturedReasoningInput = input;
      return { content: JSON.stringify(brainReasoningPlan) };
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
const pendingCanvasContext = {
    selectedNodeIds: [],
    selectedEdgeIds: [],
    focusedNodeId: null,
    viewport: { x: 0, y: 0, zoom: 1 },
    edges: [],
    nodes: [
      {
        id: "ref-1",
        kind: "image",
        title: "Reference 1",
        eyebrow: "Image",
        status: "success",
        position: { x: 0, y: 0 },
        prompt: "",
        model: "",
        imageSummary: { hasImage: true, usableImage: { source: "node", imageUrl: "https://example.test/ref-1.png" } },
        referenceCount: 0,
        references: [],
      },
      {
        id: "ref-2",
        kind: "image",
        title: "Reference 2",
        eyebrow: "Image",
        status: "success",
        position: { x: 0, y: 0 },
        prompt: "",
        model: "",
        imageSummary: { hasImage: true, usableImage: { source: "node", imageUrl: "https://example.test/ref-2.png" } },
        referenceCount: 0,
        references: [],
      },
    ],
  };
await planner.planAgentBrainTurn({
  userMessage: "按刚才的方案继续。",
  pendingPlan,
  canvasContext: pendingCanvasContext,
});
const pendingImageUrls = Array.from(capturedReasoningInput.messages[1].content)
  .filter((part) => part.type === "image_url")
  .map((part) => part.image_url.url);
assert.deepEqual(
  pendingImageUrls,
  ["https://example.test/ref-1.png", "https://example.test/ref-2.png"],
  "restored pending references are rehydrated from canvas nodes in order"
);
assertIncludes(capturedReasoningInput.messages[1].content[0].text, '"pendingPlan"', "pending plan Brain context");

brainReasoningPlan = {
  decision: "execute",
  assistantReply: "好，我会按刚才的方案生成。",
  intentSummary: "Execute the latest pending image plan.",
  contextUsage: {
    ...contextUsage,
    usePendingPlan: true,
  },
  action: {
    type: "generate_images",
    finalPrompts: [pendingPlan.candidatePrompt],
    requestedCount: 1,
    orderedReferenceNodeIds: ["ref-1", "ref-2"],
    lineageMode: "explicit_references",
  },
  confidence: 0.96,
  requiresCanvasExecution: true,
};
const confirmationResult = await planner.planAgentBrainTurn({
  userMessage: "可以，就按这个方案生成。",
  pendingPlan,
  canvasContext: pendingCanvasContext,
});
assert.equal(confirmationResult.plan.decision, "execute", "natural confirmation resolves to execute");
assert.equal(
  confirmationResult.plan.action.finalPrompts[0],
  pendingPlan.candidatePrompt,
  "natural confirmation preserves the pending candidate prompt"
);
const executionMemory = brainMemory.createAgentBrainExecutionMemory({
  plan: confirmationResult.plan,
  consumedPendingPlanId: "brain-plan-1",
  createdAt: "2026-08-01T00:02:00.000Z",
});
assert.equal(executionMemory.decision, "execute", "successful Brain execution creates turn memory");
assert.equal(
  executionMemory.consumedPendingPlanId,
  "brain-plan-1",
  "successful Brain execution consumes the restored pending plan"
);

const store = loadTsRuntime("src/lib/canvas-project-agent-chat-store.ts", {
  "./canvas-project-store": {
    assertSafeCanvasProjectId: (value) => value,
    getCanvasProjectStoreDir: () => path.join(repoRoot, ".codex-runlogs", "brain-primary-store-probe"),
  },
  "./workflow-agent/agent-chat-sessions": {
    createEmptyAgentChatSession: () => ({ id: "session", title: "New", createdAt: "2026-08-01T00:00:00.000Z", updatedAt: "2026-08-01T00:00:00.000Z", messages: [] }),
    createAgentChatSessionId: () => "session",
    deriveAgentChatSessionTitle: () => "Session",
  },
  "./workflow-agent/agent-brain-turn-memory": brainMemory,
});
const sanitizedMessages = store.sanitizeCanvasProjectAgentMessages([
  { id: "assistant-1", role: "assistant", content: "方案", createdAt: proposalMemory.createdAt, brainTurn: proposalMemory },
]);
assert.equal(sanitizedMessages[0].brainTurn.planId, "brain-plan-1", "Web chat store persists Brain pending memory");

const orchestrator = read("src/lib/workflow-agent/agent-orchestrator.ts");
const agentTypes = read("src/lib/workflow-agent/agent-types.ts");
const agentSchemas = read("src/lib/workflow-agent/agent-schemas.ts");
const agentHook = read("src/components/workflow/agent/use-workflow-agent.ts");
const chatStore = read("src/lib/canvas-project-agent-chat-store.ts");
const tauriProjects = read("src-tauri/src/projects.rs");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");

assert.ok(
  orchestrator.indexOf("resolveLatestAgentBrainPendingPlan(input.conversation)") <
    orchestrator.indexOf("runAgentBrainTurnPrimary({"),
  "pending plan must be restored before the primary Brain runs"
);
assert.ok(
  orchestrator.indexOf("runAgentBrainTurnPrimary({") < orchestrator.indexOf("planSemanticTurn({"),
  "primary Brain must run before legacy semantic routing"
);
assertIncludes(orchestrator, "compileAgentBrainAction", "execute Action Compiler takeover");
assert.ok(
  orchestrator.indexOf("buildAgentBrainExecuteResponse({") < orchestrator.indexOf("planSemanticTurn({"),
  "validated Brain execution must return before legacy semantic routing"
);
assertIncludes(orchestrator, "buildAgentBrainPrimaryResponse", "non-execution Brain takeover");
assertIncludes(orchestrator, "createAgentBrainExecutionMemory", "successful execution memory");
assertIncludes(orchestrator, "createAgentBrainProposalMemory", "proposal persistence envelope");
assertIncludes(orchestrator, "sanitizeAgentBrainTurnMemory", "shared Web/Tauri proposal memory sanitization");
assertIncludes(agentTypes, "brainTurn?: AgentBrainTurnMemory", "Agent message Brain memory type");
assertIncludes(agentSchemas, "brainTurn: agentBrainTurnMemorySchema.optional()", "Agent request/response Brain memory schema");
assertIncludes(agentHook, "message.brainTurn ? { brainTurn: message.brainTurn }", "frontend conversation Brain memory forwarding");
assertIncludes(chatStore, "sanitizeAgentBrainTurnMemory(candidate.brainTurn)", "Web chat Brain memory sanitizer");
assertIncludes(tauriProjects, "Some((key, sanitize_agent_chat_value(value)))", "Tauri generic Brain memory preservation");
assertNotIncludes(workflowCanvas, "agent-brain-turn-memory", "WorkflowCanvas Brain persistence implementation");

console.log("Workflow Agent primary Brain and pending-plan persistence verification passed.");
