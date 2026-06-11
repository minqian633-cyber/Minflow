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

console.log("Codex process display verification passed.");
