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
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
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
assertBefore(
  messageListSource,
  "const planRows = rows.filter",
  "const toolCount = rows.filter",
  "plan rows are separated before tool counting"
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
assertBefore(
  runtimeSource,
  'if (method === "item/plan/delta")',
  'if (method === "item/started")',
  "runtime consumes plan deltas before item start handling"
);

console.log("Codex process display verification passed.");
