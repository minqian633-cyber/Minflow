import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }
  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

const specPath = "docs/workflow-agent-gpt-first-mvp.md";
const casesPath = "scripts/workflow-agent-gpt-first-mvp-cases.json";
const spec = read(specPath);
const suite = JSON.parse(read(casesPath));

const requiredSpecSections = [
  "## 1. 决策",
  "## 3. MVP 范围",
  "## 5. 目标运行链路",
  "## 6. 职责边界",
  "## 7. Brain 协议草案",
  "## 8. 上下文优先级",
  "## 9. 分析、提案与确认",
  "## 10. 数量与设置协议",
  "## 11. 引用、节点和 API 顺序",
  "## 13. 运行状态机",
  "## 14. 串行、失败与停止",
  "## 15. 谱系与重新生成",
  "## 16. 持久化与恢复",
  "## 18. Web / Tauri",
  "## 20. 分阶段落地",
  "## 21. 验收矩阵",
  "## 23. Go / No-Go",
];

for (const section of requiredSpecSections) {
  assertIncludes(spec, section, "MVP spec");
}

assert.equal(suite.schemaVersion, 1, "MVP case schema version must be 1");
assert.equal(suite.suite, "workflow-agent-gpt-first-image-generation-mvp", "unexpected suite name");
assert.equal(suite.defaults.maxBatchCount, 8, "MVP maximum batch count must be 8");
assert.equal(suite.defaults.imageApiConcurrency, 1, "image API concurrency must be 1");
assert.equal(suite.defaults.perNodeMultiplier, "1x", "every image node must request one image");
assert.equal(suite.defaults.autoRetry, false, "MVP must not auto retry image failures");
assert.equal(
  suite.defaults.endTurnOnlyAfterAllItemsTerminal,
  true,
  "Agent turn must remain active until every batch item is terminal"
);

assert.ok(Array.isArray(suite.cases), "MVP cases must be an array");
assert.ok(suite.cases.length >= 25, "MVP suite must contain at least 25 acceptance cases");

const caseIds = new Set();
const categories = new Set();
for (const testCase of suite.cases) {
  assert.equal(typeof testCase.id, "string", "every case needs an id");
  assert.ok(testCase.id.length > 0, "case id must not be empty");
  assert.ok(!caseIds.has(testCase.id), `duplicate MVP case id: ${testCase.id}`);
  caseIds.add(testCase.id);
  assert.equal(typeof testCase.category, "string", `${testCase.id} needs a category`);
  categories.add(testCase.category);
  assert.ok(testCase.expect && typeof testCase.expect === "object", `${testCase.id} needs expected behavior`);
}

const requiredCaseIds = [
  "chat-natural-answer",
  "prompt-writing-only",
  "fresh-generation-panel-four",
  "explicit-count-overrides-panel",
  "fresh-generation-ignores-ambient-selection",
  "ordered-three-references",
  "missing-required-reference",
  "analyze-not-advanced",
  "confirm-pending-plan",
  "direct-optimize-and-generate",
  "refine-latest-result",
  "reject-reference-result",
  "reject-text-result",
  "ambiguous-multiple-outputs",
  "nodes-before-first-api",
  "sequential-api",
  "continue-after-item-failure",
  "all-items-fail-no-retry",
  "stop-active-batch",
  "turn-ends-after-all-terminal",
  "restore-pending-plan",
  "restore-completed-lineage",
  "restart-inflight-as-interrupted",
  "invalid-brain-json",
  "hallucinated-node-id",
  "tool-failure-normal-chat",
  "settings-map-to-every-node",
  "web-tauri-parity",
  "codex-agent-unchanged",
];

for (const id of requiredCaseIds) {
  assert.ok(caseIds.has(id), `missing required MVP case: ${id}`);
}

const requiredCategories = [
  "conversation",
  "generation",
  "context",
  "references",
  "proposal",
  "lineage",
  "clarification",
  "execution-order",
  "failure",
  "cancellation",
  "lifecycle",
  "persistence",
  "safety",
  "degradation",
  "settings",
  "platform",
  "compatibility",
];

for (const category of requiredCategories) {
  assert.ok(categories.has(category), `missing required MVP category: ${category}`);
}

const orchestrator = read("src/lib/workflow-agent/agent-orchestrator.ts");
const workflowAgentHook = read("src/components/workflow/agent/use-workflow-agent.ts");
const agentToolCallBatchRunner = read("src/components/workflow/agent/agent-tool-call-batch-runner.ts");
const patchApplier = read("src/components/workflow/agent/apply-agent-patches.ts");
const imageExecutor = read("src/components/workflow/generation/image-generation-command-executor.ts");
const runHistory = read("src/lib/workflow-agent/agent-run-history-storage.ts");
const referenceHook = read(
  "src/components/workflow/canvas-operations/use-canvas-agent-image-references.ts"
);
const webRoute = read("src/app/api/workflow-agent/run/route.ts");
const desktopRunClient = read("src-tauri-ui/src/workflow-agent-run-client.desktop.ts");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");

// Phase 0 records the real legacy baseline. Later phases may replace these anchors
// with executable behavior checks, but the acceptance cases above remain stable.
assertIncludes(orchestrator, "planSemanticTurn", "legacy semantic planning baseline");
assertIncludes(orchestrator, "planVisualAgentTurn", "legacy visual planning baseline");
assertIncludes(orchestrator, "decideVisualTaskRoute", "legacy gateway baseline");
assertIncludes(workflowAgentHook, "runAgentToolCallsSequentially", "serial Agent image batch execution");
assertIncludes(agentToolCallBatchRunner, "for (const [index, toolCall]", "serial batch runner loop");
assert.ok(
  !workflowAgentHook.includes("runParallelImageGenerationToolCalls"),
  "Agent image batches must not retain the legacy parallel branch"
);
assertIncludes(patchApplier, "ensureReferenceForEdge", "reference synchronization capability");
assertIncludes(imageExecutor, "getImageGenerationCommandCountForRequest", "legacy multiplier count baseline");
assertIncludes(runHistory, "wasInterrupted", "interrupted run recovery baseline");
assertIncludes(referenceHook, "buildAgentImageReference", "ordered image reference capability");
assertIncludes(webRoute, "runWorkflowAgentOrchestrator", "Web shared orchestrator adapter");
assertIncludes(desktopRunClient, "runWorkflowAgentOrchestrator", "Tauri shared orchestrator adapter");
assert.ok(
  !workflowCanvas.includes("workflow-agent-gpt-first"),
  "GPT-first feature implementation must not be placed in WorkflowCanvas.tsx"
);

console.log(
  `Workflow Agent GPT-first MVP Phase 0 verification passed: ${suite.cases.length} cases across ${categories.size} categories.`
);
