import assert from "node:assert/strict";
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

function assertIncludes(source, needle, label) {
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert.ok(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const hookSource = readSource("src/components/workflow/agent/use-codex-sidecar-agent.ts");
const runtimeClientSource = readSource("src/components/workflow/agent/codex-sidecar-runtime-client.ts");
const tauriRuntimeSource = readSource("src-tauri/src/codex_runtime.rs");
const tauriSettingsSource = readSource("src-tauri/src/codex_settings.rs");
const tauriMainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-codex-runtime-session"],
  "node scripts/verify-tauri-codex-runtime-session-adapter.mjs",
  "package.json must expose verify:tauri-codex-runtime-session"
);

for (const fnName of [
  "listCodexSidecarModels",
  "startCodexSidecarSession",
  "readCodexSidecarEvents",
  "sendCodexSidecarMessage",
  "interruptCodexSidecar",
  "stopCodexSidecarSession",
]) {
  assertIncludes(hookSource, fnName, `Codex hook uses ${fnName} facade`);
}

for (const route of [
  '"/api/codex-sidecar/models',
  '"/api/codex-sidecar/session',
  '"/api/codex-sidecar/events',
  '"/api/codex-sidecar/send',
  '"/api/codex-sidecar/interrupt',
]) {
  assertNotIncludes(hookSource, route, "Codex hook must not fetch Codex sidecar routes directly");
}
assertNotIncludes(hookSource, "@tauri-apps/api", "Codex hook must not import Tauri APIs directly");

for (const commandName of [
  "start_desktop_codex_sidecar_session",
  "list_desktop_codex_sidecar_models",
  "read_desktop_codex_sidecar_events",
  "send_desktop_codex_sidecar_message",
  "interrupt_desktop_codex_sidecar",
  "stop_desktop_codex_sidecar_session",
]) {
  assertIncludes(runtimeClientSource, `"${commandName}"`, `Runtime client invokes ${commandName}`);
  assertIncludes(tauriMainSource, `codex_runtime::${commandName}`, `Tauri main registers ${commandName}`);
}

for (const route of [
  "/api/codex-sidecar/models",
  "/api/codex-sidecar/session",
  "/api/codex-sidecar/events",
  "/api/codex-sidecar/send",
  "/api/codex-sidecar/interrupt",
]) {
  assertIncludes(runtimeClientSource, route, `Runtime client preserves Web fallback for ${route}`);
}

for (const needle of [
  "app-server",
  "WINDOWS_CREATE_NO_WINDOW",
  "command.creation_flags(WINDOWS_CREATE_NO_WINDOW);",
  "fn hide_child_window(command: &mut Command)",
  "OnceLock<Mutex<HashMap<String, Arc<CodexSidecarSession>>>>",
  "fn call(&self, method: &str, params: Value, timeout_ms: u64)",
  "fn handle_notification(&self, method: &str, params: Option<&Value>)",
  "turn/start",
  "turn/interrupt",
  "model/list",
  "thread/start",
  "thread/resume",
  "MINFLOW_FINAL_IMAGE",
  "MINFLOW_API_IMAGE_REQUEST",
]) {
  assertIncludes(tauriRuntimeSource, needle, `Tauri Codex runtime includes ${needle}`);
}
assertIncludes(
  tauriRuntimeSource,
  "command.stderr(Stdio::piped());\n        hide_child_window(&mut command);",
  "Codex app-server process is spawned without showing a Windows console"
);
assertIncludes(
  tauriRuntimeSource,
  "let mut command = Command::new(\"taskkill\");",
  "Codex runtime hides the Windows taskkill helper instead of chaining the spawn directly"
);

assertIncludes(tauriSettingsSource, "pub(crate) fn active_codex_runtime_config", "Codex runtime settings are exposed to Rust runtime");
assertIncludes(tauriSettingsSource, "MINFLOW_CODEX_API_KEY", "Independent API key stays in Rust process env");
assertNotIncludes(runtimeClientSource, "MINFLOW_CODEX_API_KEY", "Frontend runtime client must not know the Codex API key env name");
assertNotIncludes(hookSource, "MINFLOW_CODEX_API_KEY", "Codex hook must not know the Codex API key env name");

console.log("Tauri Codex runtime session adapter verification passed.");
