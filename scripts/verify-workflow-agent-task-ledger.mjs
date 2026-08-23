import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const repoRoot = process.cwd();
const nodeRequire = createRequire(import.meta.url);
const moduleCache = new Map();

function loadTsRuntime(relativePath) {
  const normalizedPath = relativePath.replaceAll("\\", "/");
  if (moduleCache.has(normalizedPath)) return moduleCache.get(normalizedPath).exports;
  const filePath = path.join(repoRoot, normalizedPath);
  assert.ok(existsSync(filePath), `Missing required file: ${normalizedPath}`);
  const output = ts.transpileModule(readFileSync(filePath, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  moduleCache.set(normalizedPath, cjsModule);
  const localRequire = (specifier) => {
    if (specifier.startsWith(".")) {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(normalizedPath), specifier));
      return loadTsRuntime(resolved.endsWith(".ts") ? resolved : `${resolved}.ts`);
    }
    return nodeRequire(specifier);
  };
  vm.runInNewContext(output, {
    module: cjsModule,
    exports: cjsModule.exports,
    require: localRequire,
    Date,
  }, { filename: normalizedPath });
  return cjsModule.exports;
}

const context = loadTsRuntime("src/lib/workflow-agent/agent-task-context.ts");
const ledger = loadTsRuntime("src/lib/workflow-agent/agent-task-ledger.ts");

const brainProposal = {
  version: 1,
  decision: "propose",
  planId: "plan-001",
  pendingPlan: {
    type: "generate_images",
    candidatePrompt: "把画面提亮并增加主体层次。",
    orderedReferenceNodeIds: ["ref-1"],
    lineageMode: "refine_latest",
  },
  contextUsage: {
    useMessageImages: false,
    useSelectedImage: false,
    usePreviousGeneratedImage: true,
    usePendingPlan: false,
    orderedReferenceNodeIds: ["ref-1"],
    targetNodeId: "result-1",
    lineageMode: "refine_latest",
    reason: "用户要求在上一张图基础上提亮。",
  },
  createdAt: "2026-08-23T01:00:00.000Z",
};
const decision = ledger.createAgentContextDecisionFromBrainTurn({
  turnId: "turn-002",
  brainTurn: brainProposal,
  activeTaskId: "task-001",
  createdAt: "2026-08-23T01:00:00.000Z",
});
assert.equal(decision.taskRelation, "refine_latest");
assert.equal(decision.taskKind, "refine_latest");
assert.equal(decision.nextStage, "awaiting_confirmation");
assert.deepEqual(Array.from(decision.orderedReferenceCandidateIds), ["ref-1"]);

const directReferenceDecision = ledger.createAgentContextDecisionFromBrainTurn({
  turnId: "turn-004",
  brainTurn: {
    ...brainProposal,
    contextUsage: {
      ...brainProposal.contextUsage,
      usePendingPlan: false,
      usePreviousGeneratedImage: false,
      lineageMode: "explicit_references",
      orderedReferenceNodeIds: ["ref-a", "ref-b"],
      targetNodeId: undefined,
    },
  },
  createdAt: "2026-08-23T01:00:30.000Z",
});
assert.equal(directReferenceDecision.taskRelation, "new_task");

const envelope = context.createAgentTurnEnvelope({
  turnId: "turn-002",
  userMessage: "让上一张图更亮一点。",
  activeTaskId: "task-001",
  createdAt: "2026-08-23T01:00:00.000Z",
});
const previous = context.agentActiveTaskContextSchema.parse({
  version: 1,
  taskId: "task-001",
  kind: "text_to_image",
  status: "completed",
  stage: "completed",
  originalUserGoal: "生成一张科技感城市夜景。",
  sourceTurnId: "turn-001",
  originalReferenceNodeIds: ["ref-1"],
  latestGeneratedNodeIds: ["result-1"],
  acceptedGeneratedNodeIds: [],
  rejectedGeneratedNodeIds: [],
  updatedAt: "2026-08-23T00:59:00.000Z",
});
const proposedCheckpoint = ledger.applyAgentContextDecision({
  previous,
  envelope,
  decision,
  originalReferenceNodeIds: ["ref-1"],
  pendingPlanId: "plan-001",
  now: "2026-08-23T01:00:01.000Z",
});
assert.equal(proposedCheckpoint.activeTask?.taskId, "task-001");
assert.equal(proposedCheckpoint.activeTask?.stage, "awaiting_confirmation");
assert.deepEqual(Array.from(proposedCheckpoint.activeTask?.latestGeneratedNodeIds ?? []), ["result-1"]);

const generated = ledger.markAgentTaskOutputCompleted({
  task: proposedCheckpoint.activeTask,
  generatedNodeIds: ["result-2"],
  now: "2026-08-23T01:02:00.000Z",
});
assert.equal(generated.status, "completed");
assert.deepEqual(Array.from(generated.latestGeneratedNodeIds), ["result-2"]);

const rejected = ledger.markAgentTaskOutputRejected({
  task: generated,
  generatedNodeIds: ["result-2"],
  now: "2026-08-23T01:03:00.000Z",
});
assert.equal(rejected.stage, "rejected");
assert.deepEqual(Array.from(rejected.rejectedGeneratedNodeIds), ["result-2"]);
assert.deepEqual(Array.from(rejected.originalReferenceNodeIds), ["ref-1"]);

const regenerationDecision = context.agentContextDecisionSchema.parse({
  version: 1,
  turnId: "turn-002b",
  taskRelation: "regenerate_from_original",
  activeTaskId: "task-001",
  taskKind: "regenerate_from_original",
  nextStage: "waiting_for_generation",
  orderedReferenceCandidateIds: ["ref-1"],
  useActiveTask: false,
  useMessageImages: false,
  useSelectedImage: false,
  usePreviousGeneratedImage: false,
  useHistoricalTask: true,
  lineageMode: "reuse_original_references",
  reason: "上一张结果被完全否定，回到原参考图重新生成。",
  confidence: 0.98,
  createdAt: "2026-08-23T01:03:30.000Z",
});
const regenerationCheckpoint = ledger.applyAgentContextDecision({
  previous: generated,
  envelope: context.createAgentTurnEnvelope({
    turnId: "turn-002b",
    userMessage: "完全不满意，按原参考图重新来一张。",
    activeTaskId: "task-001",
    createdAt: "2026-08-23T01:03:30.000Z",
  }),
  decision: regenerationDecision,
  originalReferenceNodeIds: ["ref-1"],
  now: "2026-08-23T01:03:31.000Z",
});
assert.deepEqual(Array.from(regenerationCheckpoint.activeTask?.latestGeneratedNodeIds ?? []), []);
assert.deepEqual(Array.from(regenerationCheckpoint.activeTask?.rejectedGeneratedNodeIds ?? []), ["result-2"]);

const freshDecision = context.agentContextDecisionSchema.parse({
  version: 1,
  turnId: "turn-003",
  taskRelation: "new_task",
  taskKind: "text_to_image",
  nextStage: "waiting_for_generation",
  orderedReferenceCandidateIds: [],
  useActiveTask: false,
  useMessageImages: false,
  useSelectedImage: false,
  usePreviousGeneratedImage: false,
  useHistoricalTask: false,
  lineageMode: "fresh",
  reason: "纯文字开启一个新任务。",
  confidence: 0.99,
  createdAt: "2026-08-23T01:04:00.000Z",
});
const freshCheckpoint = ledger.applyAgentContextDecision({
  previous: rejected,
  envelope: context.createAgentTurnEnvelope({
    turnId: "turn-003",
    userMessage: "重新生成一张完全不同的星空图。",
    createdAt: "2026-08-23T01:04:00.000Z",
  }),
  decision: freshDecision,
  now: "2026-08-23T01:04:01.000Z",
});
assert.notEqual(freshCheckpoint.activeTask?.taskId, rejected.taskId);
assert.deepEqual(Array.from(freshCheckpoint.activeTask?.originalReferenceNodeIds ?? []), []);

assert.equal(context.parseAgentTaskCheckpoint(freshCheckpoint)?.lastTurnId, "turn-003");
console.log("Workflow Agent task ledger verification passed.");
