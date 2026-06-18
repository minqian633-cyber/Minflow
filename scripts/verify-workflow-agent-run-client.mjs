import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert.ok(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const workflowAgentHookSource = readSource("src/components/workflow/agent/use-workflow-agent.ts");
const workflowAgentRunClientSource = readSource("src/components/workflow/agent/workflow-agent-run-client.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");

assert.equal(
  packageJson.scripts?.["verify:workflow-agent-run-client"],
  "node scripts/verify-workflow-agent-run-client.mjs",
  "package.json must expose verify:workflow-agent-run-client"
);

assertIncludes(workflowAgentHookSource, "requestWorkflowAgentRun", "Agent hook uses run client facade");
assertNotIncludes(
  workflowAgentHookSource,
  'fetch("/api/workflow-agent/run"',
  "Agent hook should not directly fetch the workflow-agent route"
);
assertIncludes(
  workflowAgentRunClientSource,
  'fetch("/api/workflow-agent/run"',
  "Web run client preserves the Next workflow-agent route"
);
assertIncludes(workflowAgentRunClientSource, "WorkflowAgentRunClientInput", "run client exposes typed input");
assertNotIncludes(workflowCanvasSource, "workflow-agent-run-client", "WorkflowCanvas should not own Agent run transport");

console.log("Workflow Agent run client verification passed.");
