import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createRequire } from "node:module";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);

function loadTsRuntime(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  assert.ok(existsSync(filePath), `Missing required file: ${relativePath}`);
  const output = ts.transpileModule(readFileSync(filePath, "utf8"), {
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
    Date,
  }, { filename: relativePath });
  return cjsModule.exports;
}

const context = loadTsRuntime("src/lib/workflow-agent/agent-task-context.ts");

const envelope = context.createAgentTurnEnvelope({
  turnId: "turn-001",
  userMessage: "把刚才的描述改成生图提示词，然后生成一张。",
  activeTaskId: "task-001",
  explicitAttachmentIds: [],
  selectedNodeIds: ["ambient-tech-node"],
  createdAt: "2026-08-23T00:00:00.000Z",
});
assert.equal(envelope.version, 1);
assert.equal(envelope.activeTaskId, "task-001");
assert.deepEqual(envelope.selectedNodeIds, ["ambient-tech-node"]);
assert.equal(context.parseAgentTurnEnvelope(envelope)?.turnId, "turn-001");

const task = {
  version: 1,
  taskId: "task-001",
  kind: "text_to_image",
  status: "active",
  stage: "proposed",
  originalUserGoal: "古代帝王坐在龙椅上，看着台阶下的千军万马。",
  goalSummary: "古代帝王俯视千军万马的宏大场景",
  semanticTarget: "帝王、龙椅、台阶、千军万马",
  sourceTurnId: "turn-000",
  originalReferenceNodeIds: [],
  latestGeneratedNodeIds: [],
  acceptedGeneratedNodeIds: [],
  rejectedGeneratedNodeIds: [],
  updatedAt: "2026-08-23T00:00:00.000Z",
};
assert.deepEqual(context.parseAgentActiveTaskContext(task), task);

const candidates = [
  {
    candidateId: "task:task-001",
    source: "active_task_baseline",
    authority: "task",
    taskId: "task-001",
    summary: "古代帝王俯视千军万马的宏大场景",
    readable: true,
    status: "available",
  },
  {
    candidateId: "node:ambient-tech-node",
    source: "selected_canvas_image",
    authority: "ambient",
    nodeId: "ambient-tech-node",
    label: "画布上选中的科技图片",
    readable: true,
    status: "completed",
    reason: "选中状态只能作为环境候选，除非用户明确引用。",
  },
];

const decision = {
  version: 1,
  turnId: "turn-001",
  taskRelation: "continue_active_task",
  activeTaskId: "task-001",
  primaryCandidateId: "task:task-001",
  orderedReferenceCandidateIds: [],
  useActiveTask: true,
  useMessageImages: false,
  useSelectedImage: false,
  usePreviousGeneratedImage: false,
  useHistoricalTask: false,
  lineageMode: "fresh",
  reason: "用户继续上一轮文字任务，没有引用画布上的环境图片。",
  confidence: 0.97,
  createdAt: "2026-08-23T00:00:01.000Z",
};
const validDecisionValidation = context.validateAgentContextDecision(decision, candidates);
assert.equal(validDecisionValidation.ok, true);
assert.deepEqual(Array.from(validDecisionValidation.unknownCandidateIds), []);
const invalidDecisionValidation = context.validateAgentContextDecision(
  { ...decision, primaryCandidateId: "node:not-in-candidates" },
  candidates
);
assert.equal(invalidDecisionValidation.ok, false);
assert.deepEqual(Array.from(invalidDecisionValidation.unknownCandidateIds), ["node:not-in-candidates"]);

const checkpoint = {
  version: 1,
  lastTurnId: "turn-001",
  activeTask: task,
  lastContextDecision: decision,
  updatedAt: "2026-08-23T00:00:01.000Z",
};
assert.equal(context.parseAgentTaskCheckpoint(checkpoint)?.activeTask?.taskId, "task-001");

assert.equal(
  context.parseAgentActiveTaskContext({ ...task, originalUserGoal: "" }),
  undefined,
  "invalid task baselines must be discarded instead of poisoning restored context"
);
assert.equal(
  context.parseAgentTaskCheckpoint({ ...checkpoint, lastTurnId: "" }),
  undefined,
  "invalid checkpoints must safely fall back to the legacy conversation path"
);

console.log("Workflow Agent task context protocol verification passed.");
