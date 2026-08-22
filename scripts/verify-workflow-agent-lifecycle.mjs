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
    Date,
    window: undefined,
  }, { filename: relativePath });
  return cjsModule.exports;
}

const batchRunner = loadTsRuntime("src/components/workflow/agent/agent-tool-call-batch-runner.ts");
const historyStorage = loadTsRuntime("src/lib/workflow-agent/agent-run-history-storage.ts");

let cancelled = false;
const apiStarted = [];
const visited = [];
const lifecycleResults = await batchRunner.runAgentToolCallsSequentially(
  ["node-1", "node-2", "node-3", "node-4"],
  async (nodeId, index) => {
    visited.push(nodeId);
    if (cancelled) return { nodeId, status: "cancelled" };
    apiStarted.push(nodeId);
    if (index === 0) cancelled = true;
    return { nodeId, status: "completed" };
  }
);
assert.deepEqual(visited, ["node-1", "node-2", "node-3", "node-4"]);
assert.deepEqual(apiStarted, ["node-1"], "stopping a batch must not start later API requests");
assert.deepEqual(
  Array.from(lifecycleResults, (item) => item.status),
  ["completed", "cancelled", "cancelled", "cancelled"]
);

const interruptedHistory = historyStorage.sanitizeAgentRunHistoryItem({
  runId: "run-interrupted",
  userMessage: "生成四张",
  status: "running",
  createdAt: "2026-08-02T00:00:00.000Z",
});
assert.equal(interruptedHistory.status, "failed");
assert.match(interruptedHistory.failedReasonSummary, /中断/);
const pendingConfirmationHistory = historyStorage.sanitizeAgentRunHistoryItem({
  runId: "run-pending-confirmation",
  userMessage: "按优化方案生成",
  status: "requires_confirmation",
  createdAt: "2026-08-02T00:00:01.000Z",
});
assert.equal(pendingConfirmationHistory.status, "requires_confirmation");
assert.equal(pendingConfirmationHistory.failedReasonSummary, undefined);

const hook = read("src/components/workflow/agent/use-workflow-agent.ts");
const assistantPanel = read("src/components/workflow/AssistantPanel.tsx");
const workflowCanvas = read("src/components/workflow/WorkflowCanvas.tsx");
const messageList = read("src/components/workflow/agent/agent-message-list.tsx");
const nativeChatStore = read("src/lib/canvas-project-agent-chat-store.ts");
const codexChatStore = read("src/lib/codex-sidecar/codex-chat-store.ts");
const canvasPersistence = read("src/components/workflow/canvas-persistence/use-canvas-persistence.ts");

assert.ok(hook.includes("activeNativeAgentTurnRef"), "native Agent must track a cancellable turn");
assert.ok(hook.includes("activeNativeImageBatchRef"), "native Agent must track the active image batch");
assert.ok(hook.includes("config.cancelImageGeneration?.(activeBatch.activeNodeId)"), "stop must abort the current image request");
assert.ok(hook.includes("throwIfNativeAgentTurnCancelled(activeTurn)"), "a stopped Brain response must not reach canvas execution");
assert.ok(hook.includes('status: "cancelled"'), "unstarted batch nodes must become cancelled");
assert.ok(hook.includes('status: toolOutcome.status'), "run snapshots must preserve partial batch outcomes");
assert.ok(assistantPanel.includes("agent.interrupt"), "the existing native Agent stop button must be connected");
assert.ok(workflowCanvas.includes("cancelImageGeneration: cancelAgentImageGeneration"), "canvas runtime abort must be wired into the Agent hook");
assert.ok(messageList.includes("已停止生成"), "cancelled image placeholders need a user-visible state");
assert.ok(nativeChatStore.includes('candidate.status === "cancelled"'), "native Agent chat persistence must retain cancelled placeholders");
assert.ok(codexChatStore.includes('item.status === "cancelled"'), "shared Codex chat persistence must accept the expanded attachment status");
assert.ok(canvasPersistence.includes("clearInterruptedImageGeneration"), "project reload must normalize interrupted image nodes");

console.log("Workflow Agent stop, terminal lifecycle, and restart recovery verification passed.");
