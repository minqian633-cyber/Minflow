import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const viteTauriConfig = readSource("vite.tauri.config.ts");
const webRunClient = readSource("src/components/workflow/agent/workflow-agent-run-client.ts");
const desktopRunClient = readSource("src-tauri-ui/src/workflow-agent-run-client.desktop.ts");
const webRunRoute = readSource("src/app/api/workflow-agent/run/route.ts");
const webAssistedChatPlanner = readSource("src/lib/workflow-agent/web-assisted-chat-planner.ts");
const webSearchRuntime = readSource("src/lib/workflow-agent/web-search-runtime.ts");
const workflowAgentHook = readSource("src/components/workflow/agent/use-workflow-agent.ts");

assert(
  packageJson.scripts?.["verify:tauri-workflow-agent-run"] ===
    "node scripts/verify-tauri-workflow-agent-run-adapter.mjs",
  "package.json must expose verify:tauri-workflow-agent-run"
);

assertIncludes(workflowAgentHook, "requestWorkflowAgentRun", "Agent hook uses run client facade");
assertIncludes(
  workflowAgentHook,
  "@/components/workflow/agent/workflow-agent-run-client",
  "Agent hook uses an aliasable run client import"
);
assertIncludes(
  viteTauriConfig,
  'find: "@/components/workflow/agent/workflow-agent-run-client"',
  "Tauri Vite run client alias"
);
assertIncludes(viteTauriConfig, "workflow-agent-run-client.desktop.ts", "Tauri Vite desktop run client");
assertNotIncludes(viteTauriConfig, "minflow-tauri-workflow-agent-run-client", "Tauri run client should use a normal alias");

assertIncludes(webRunClient, 'fetch("/api/workflow-agent/run"', "Web run client keeps Next route");
assertNotIncludes(webRunClient, "runWorkflowAgentOrchestrator", "Web run client must not bundle Agent orchestrator");

assertIncludes(desktopRunClient, "runWorkflowAgentOrchestrator", "Desktop run client uses shared Agent orchestrator");
for (const [source, label, requestName] of [
  [desktopRunClient, "Desktop run client", "request"],
  [webRunRoute, "Web run route", "input"],
]) {
  assertIncludes(source, "reasoningRunner: (reasoningInput) =>", `${label} injects a request-scoped reasoning runner`);
  assertNotIncludes(source, "withWorkflowAgentReasoningRunner", `${label} must not mutate the global reasoning runner`);
  for (const [reasoningField, optionField] of [
    ["model", "plannerModel"],
    ["modelConfigId", "plannerModelConfigId"],
    ["providerId", "plannerProviderId"],
  ]) {
    assertIncludes(
      source,
      `${reasoningField}: reasoningInput.${reasoningField} ?? ${requestName}.options?.${optionField}`,
      `${label} preserves this request's ${reasoningField}`
    );
  }
}
assertIncludes(desktopRunClient, "withWorkflowAgentWebSearchRunner", "Desktop run client injects web search runner");
assertIncludes(desktopRunClient, "runAiReasonForWorkflow", "Desktop run client uses Tauri AI reason facade");
assertIncludes(desktopRunClient, '"run_desktop_web_search"', "Desktop run client uses Tauri web search command");
assertIncludes(desktopRunClient, "serializeWorkflowAgentRunResponse", "Desktop run client serializes Agent response");
assertNotIncludes(desktopRunClient, 'fetch("/api/workflow-agent/run"', "Desktop run client must not call Next route");
assertIncludes(desktopRunClient, 'import("@tauri-apps/api/core")', "Desktop web search uses a dynamic Tauri import");
assertNotIncludes(desktopRunClient, 'import { invoke } from "@tauri-apps/api/core"', "Desktop run client should not use a top-level Tauri import");

assertIncludes(
  webSearchRuntime,
  'import(/* @vite-ignore */ "./web-search-provider")',
  "Web search provider is loaded only when web search is executed"
);
assertIncludes(webAssistedChatPlanner, "runWorkflowAgentWebSearch", "Web-assisted planner uses the runtime facade");
assertNotIncludes(
  webAssistedChatPlanner,
  "web-search-provider",
  "Web-assisted planner must not depend directly on the Web provider"
);

console.log("Tauri Workflow Agent run adapter verification passed.");
