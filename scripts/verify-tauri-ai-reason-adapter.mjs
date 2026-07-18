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
const aiReasonClient = readSource("src/components/workflow/ai-runtime/ai-reason-client.ts");
const visualReverseRunner = readSource("src/components/workflow/canvas-operations/use-visual-reverse-runner.ts");
const workflowCanvas = readSource("src/components/workflow/WorkflowCanvas.tsx");
const tauriMain = readSource("src-tauri/src/main.rs");
const tauriAiReason = readSource("src-tauri/src/ai_reason.rs");

assert(
  packageJson.scripts?.["verify:tauri-ai-reason"] === "node scripts/verify-tauri-ai-reason-adapter.mjs",
  "package.json must expose verify:tauri-ai-reason"
);
assert(
  packageJson.scripts?.["verify:tauri-ai-reason-runtime"] ===
    "cargo test --manifest-path src-tauri/Cargo.toml ai_reason::tests -- --test-threads=1",
  "package.json must expose verify:tauri-ai-reason-runtime"
);

assertIncludes(aiReasonClient, "\"__TAURI_INTERNALS__\" in window", "desktop AI reason runtime guard");
assertIncludes(aiReasonClient, "import(\"@tauri-apps/api/core\")", "desktop AI reason dynamic Tauri import");
assertNotIncludes(aiReasonClient, "import { invoke", "desktop AI reason should not use top-level Tauri imports");
assertIncludes(aiReasonClient, "\"run_desktop_ai_reason\"", "desktop AI reason command invocation");
assertIncludes(aiReasonClient, "fetch(\"/api/ai/reason\"", "web AI reason fallback");
assertIncludes(aiReasonClient, "task?: string;", "shared AI reason task field");

assertIncludes(visualReverseRunner, "runAiReasonForWorkflow", "visual reverse uses AI reason facade");
assertIncludes(visualReverseRunner, "const { ok, payload }", "visual reverse reads facade response state");
assertNotIncludes(visualReverseRunner, "fetch(\"/api/ai/reason\"", "visual reverse should not call Next reason route directly");
assertNotIncludes(workflowCanvas, "ai-reason-client", "WorkflowCanvas must not import the AI reason facade directly");
assertNotIncludes(workflowCanvas, "@tauri-apps/api", "WorkflowCanvas must not import Tauri APIs directly");

assertIncludes(tauriMain, "mod ai_reason;", "Tauri main registers AI reason module");
assertIncludes(tauriMain, "ai_reason::run_desktop_ai_reason", "Tauri main registers AI reason command");
assertIncludes(tauriAiReason, "pub async fn run_desktop_ai_reason", "Rust AI reason command implementation");
assertIncludes(tauriAiReason, "pub task: Option<String>", "Rust AI reason task input");
assertIncludes(tauriAiReason, "multi_angle_prompt", "Rust multi-angle task marker");
assertIncludes(tauriAiReason, "validate_multi_angle_prompt_input", "Rust multi-angle request validation");
assertIncludes(tauriAiReason, "run_desktop_ai_reason_blocking", "Rust AI reason keeps a blocking inner runtime");
assertIncludes(tauriAiReason, "spawn_blocking", "Rust AI reason command must not block the Tauri UI thread");
assertIncludes(tauriAiReason, "resolve_settings_runtime_config", "Rust AI reason resolves saved settings");
assertIncludes(tauriAiReason, "providerCredentials", "Rust AI reason reads provider credentials server-side");
assertIncludes(tauriAiReason, "reqwest::header::AUTHORIZATION", "Rust AI reason sends auth header server-side");
assertNotIncludes(tauriAiReason, "SAVED_CREDENTIAL_VALUE", "Rust AI reason must read saved private settings, not public placeholders");

console.log("Tauri AI reason adapter verification passed.");
