import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
}

function assertIncludes(source, needle, label) {
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

function assertNotIncludes(source, needle, label) {
  if (source.includes(needle)) {
    throw new Error(`${label} should not include: ${needle}`);
  }
}

function assertBefore(source, beforeNeedle, afterNeedle, label) {
  const beforeIndex = source.indexOf(beforeNeedle);
  const afterIndex = source.indexOf(afterNeedle);
  if (beforeIndex === -1 || afterIndex === -1 || beforeIndex >= afterIndex) {
    throw new Error(`${label} order is invalid.`);
  }
}

const messageListSource = read("src/components/workflow/agent/agent-message-list.tsx");
const runtimeSource = read("src/lib/codex-sidecar/codex-runtime.ts");
const sidecarAgentSource = read("src/components/workflow/agent/use-codex-sidecar-agent.ts");
const eventSource = read("src/lib/codex-sidecar/codex-events.ts");
const agentTypesSource = read("src/lib/workflow-agent/agent-types.ts");
const chatStoreSource = read("src/lib/codex-sidecar/codex-chat-store.ts");
const recoverySource = read("src/lib/codex-sidecar/codex-chat-recovery.ts");

assertIncludes(messageListSource, "function extractReferencePaths", "reference path list extractor");
assertIncludes(messageListSource, "if (!value) return [];", "reference path extractor always returns an array");
assertIncludes(
  messageListSource,
  "normalized.match(/references\\/[^\\s'\",)]+/gi) ?? [];",
  "reference path extractor captures every reference path"
);
assertIncludes(messageListSource, "return extractReferencePaths(block.text);", "reference note rows keep all reference paths");
assertIncludes(
  messageListSource,
  'return extractReferencePaths(block.detail || block.result || "");',
  "reference tool rows keep all reference paths"
);
assertIncludes(messageListSource, "referencePaths.forEach((referencePath) =>", "process rows count multiple reference paths");
assertIncludes(messageListSource, "id: `reference-images-${sequence}`", "reference rows use stable unique ids");
assertIncludes(messageListSource, "type MessageActionNotice", "message actions have visible feedback state");
assertIncludes(messageListSource, "function AgentMessageList", "message list component is present");
assertIncludes(
  messageListSource,
  "const activeProcessMessage =",
  "ambient waiting status resolves the current active process message"
);
assertIncludes(
  messageListSource,
  "latestMessage !== null && latestMessage.role !== \"user\" && messageHasActiveProcess(latestMessage)",
  "ambient waiting status requires a non-null current assistant process message"
);
assertIncludes(messageListSource, "const showMessageActionNotice =", "message action buttons share a feedback handler");
assertIncludes(messageListSource, "已本地标记为有帮助", "thumbs-up feedback is clearly local-only");
assertIncludes(messageListSource, "已本地标记为需要改进", "thumbs-down feedback is clearly local-only");
assertIncludes(messageListSource, "border border-zinc-200 bg-white", "message action notice adapts to light mode");
assertIncludes(messageListSource, "dark:bg-zinc-950/95", "message action notice keeps dark-mode styling");
assertIncludes(
  messageListSource,
  'onClick={() => showMessageActionNotice(message.id, "adjust")}',
  "adjust message action is not an inert button"
);
assertIncludes(
  messageListSource,
  'onClick={() => showMessageActionNotice(message.id, "up")}',
  "thumbs-up message action is not an inert button"
);
assertIncludes(
  messageListSource,
  'onClick={() => showMessageActionNotice(message.id, "down")}',
  "thumbs-down message action is not an inert button"
);
assertIncludes(messageListSource, 'steps?: Array<{ step: string; status: string }>', "process row plan steps");
assertIncludes(messageListSource, "function normalizePlanStepStatus", "plan step status normalizer");
assertIncludes(messageListSource, "function formatPlanStepStatus", "plan step status formatter");
assertIncludes(messageListSource, "function countCompletedPlanSteps", "completed plan step counter");
assertIncludes(messageListSource, "steps: block.steps", "plan rows retain plan steps");
assertIncludes(messageListSource, "const planRows = rows.filter", "process summary separates plan rows");
assertIncludes(messageListSource, '`计划 ${countCompletedPlanSteps(planSteps)}/${planSteps.length}`', "process summary includes plan progress");
assertIncludes(messageListSource, "row.steps?.length", "process row renders plan step list");
assertIncludes(messageListSource, "formatPlanStepStatus(step.status)", "plan step rows show normalized status");
assertIncludes(messageListSource, "step.step", "plan step rows show step text");
assertIncludes(messageListSource, "result?: string | null", "process row can carry full tool result");
assertIncludes(messageListSource, "function cleanToolResult", "tool result cleaner");
assertIncludes(messageListSource, "const result = cleanToolResult(block.name, block.result);", "tool rows retain full result separately");
assertIncludes(messageListSource, "row.result", "process row renders expandable tool result");
assertIncludes(
  messageListSource,
  "mf-agent-process mb-2 max-w-[95%] text-xs text-zinc-400",
  "process summary container uses dark panel text styling"
);
assertIncludes(
  messageListSource,
  "border border-white/10 bg-white/[0.045] px-2 py-1 text-[11px] leading-none text-zinc-400",
  "process summary pill uses dark panel chip styling"
);
assertNotIncludes(
  messageListSource,
  "border-zinc-200 bg-white/70 px-2 py-1 text-[11px] leading-none text-zinc-600",
  "process summary pill should not use light-mode chip styling in the dark agent panel"
);
assertIncludes(
  messageListSource,
  'block.status === "cancelled"',
  "tool rows preserve cancelled status"
);
assertBefore(
  messageListSource,
  "const planRows = rows.filter",
  "const toolCount = rows.filter",
  "plan rows are separated before tool counting"
);

assertIncludes(agentTypesSource, 'status: "running" | "done" | "error" | "cancelled";', "process tool blocks can represent errors and cancellations");
assertIncludes(
  chatStoreSource,
  'record.status === "cancelled"',
  "chat store preserves cancelled tool status"
);
assertIncludes(recoverySource, "recoverInterruptedCodexMessages", "persisted orphaned Codex messages have a recovery path");
assertIncludes(recoverySource, 'status: "cancelled" as const', "recovery closes unfinished image/tool activity as cancelled");
assertIncludes(recoverySource, "completedAt: recoveredAt", "recovery freezes the process completion timestamp");
assertIncludes(sidecarAgentSource, "readCodexSidecarEvents(effectiveProjectId, -1)", "chat recovery checks the live sidecar before closing persisted activity");
assertIncludes(sidecarAgentSource, 'runtimeSnapshot.session?.status === "running"', "active sidecar turns survive a page reload");
assertIncludes(
  eventSource,
  '{ kind: "toolStop"; toolUseId: string; status?: "done" | "error" }',
  "tool stop events carry failed status"
);
assertIncludes(
  eventSource,
  '{ kind: "toolResult"; toolUseId: string; content: string; status?: "done" | "error" }',
  "tool result events carry failed status"
);

assertIncludes(
  runtimeSource,
  'if (method === "item/reasoning/summaryTextDelta" || method === "item/reasoning/textDelta")',
  "runtime maps only reasoning deltas to thinking"
);
assertIncludes(runtimeSource, 'if (method === "item/plan/delta")', "runtime handles plan deltas separately");
assertIncludes(runtimeSource, 'if (type === "reasoning") {\n        this.emit({ kind: "thinkingStart" });', "runtime starts thinking only for reasoning items");
assertIncludes(runtimeSource, '} else if (type === "plan") {\n        return;', "runtime does not start thinking for plan items");
assertIncludes(runtimeSource, 'if (type === "reasoning") {\n      this.emit({ kind: "thinkingStop" });', "runtime stops thinking only for reasoning items");
assertIncludes(runtimeSource, 'if (type === "plan") {\n      return;', "runtime ignores plan item completion for thinking lifecycle");
assertIncludes(runtimeSource, 'if (method === "turn/plan/updated")', "runtime keeps structured plan update events");
assertIncludes(runtimeSource, 'this.emit({ kind: "permissionRequest", requestId: id, summary: method });', "runtime emits permission request events");
assertIncludes(runtimeSource, 'if (method === "thread/tokenUsage/updated")', "runtime maps token usage updates");
assertIncludes(runtimeSource, 'level: method === "error" ? "error" : "warn"', "runtime keeps error notices as errors");
assertIncludes(runtimeSource, 'const imageErrorMessage = nestedString(item, ["error", "message"]);', "runtime detects image tool errors");
assertIncludes(runtimeSource, 'const errorMessage = nestedString(item, ["error", "message"]);', "runtime detects generic tool errors");
assertIncludes(runtimeSource, 'this.emit({ kind: "toolStop", toolUseId: id, status });', "runtime emits generic tool completion status");
assertIncludes(runtimeSource, 'this.emit({ kind: "toolResult", toolUseId: id, content, status });', "runtime emits generic tool result status");
assertBefore(
  runtimeSource,
  'if (method === "item/plan/delta")',
  'if (method === "item/started")',
  "runtime consumes plan deltas before item start handling"
);

assertIncludes(sidecarAgentSource, "function upsertAssistantProcessNote", "agent can update repeated process notes");
assertIncludes(sidecarAgentSource, "function formatCodexUsageNote", "agent formats token usage notes");
assertIncludes(sidecarAgentSource, "function formatCodexRateLimitNote", "agent formats rate-limit notes");
assertIncludes(sidecarAgentSource, 'type CodexTerminalToolStatus = "done" | "error" | "cancelled";', "agent has terminal tool status type");
assertIncludes(sidecarAgentSource, 'status: CodexTerminalToolStatus = "done"', "agent can mark terminal tool blocks");
assertIncludes(sidecarAgentSource, 'envelope.event.status ?? "done"', "agent consumes tool event status");
assertIncludes(sidecarAgentSource, "function settleAssistantTerminalProcess", "agent settles terminal process states");
assertIncludes(sidecarAgentSource, 'terminalToolStatus: CodexTerminalToolStatus = "done"', "agent can settle running tools with terminal status");
assertIncludes(sidecarAgentSource, '"codex_turn_terminal_note"', "terminal turn errors are coalesced into process notes");
assertIncludes(sidecarAgentSource, 'const terminalToolStatus = envelope.event.status === "completed" ? "done" : "error";', "failed turn completion marks running tools failed");
assertIncludes(sidecarAgentSource, 'settleAssistantTerminalProcess(next.messages, targetMessageId, "error", envelope.event.message)', "runtime error events mark running tools failed");
assertIncludes(sidecarAgentSource, 'const terminalToolStatus = envelope.event.ok ? "done" : "error";', "failed session completion marks running tools failed");
assertIncludes(sidecarAgentSource, 'markAssistantToolDone(messagesWithFailedPlaceholders, toolUseId, message, targetMessageId, "cancelled")', "cancelled API image requests mark process tools cancelled");
assertIncludes(sidecarAgentSource, 'settleAssistantTerminalProcess(current.messages, targetMessageId, "cancelled", "Codex 已停止当前轮次。")', "manual interrupt marks running tools cancelled");
assertIncludes(messageListSource, 'row.status === "cancelled" ? "warn"', "cancelled tool rows render with warning tone");
assertIncludes(messageListSource, '已取消 ${cancelledCount} 个工具', "process summary counts cancelled tools");
assertIncludes(sidecarAgentSource, 'case "permissionRequest":', "agent handles permission request events");
assertIncludes(sidecarAgentSource, 'case "usage":', "agent handles usage events");
assertIncludes(sidecarAgentSource, 'case "rateLimits":', "agent handles rate-limit events");
assertIncludes(sidecarAgentSource, '"codex_permission_note"', "permission process note is coalesced");
assertIncludes(sidecarAgentSource, '"codex_usage_note"', "usage process note is coalesced");
assertIncludes(sidecarAgentSource, '"codex_rate_limit_note"', "rate-limit process note is coalesced");

console.log("Codex process display verification passed.");
