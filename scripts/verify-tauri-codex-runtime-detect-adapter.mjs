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
const sidecarAgentSource = readSource("src/components/workflow/agent/use-codex-sidecar-agent.ts");
const runtimeClientSource = readSource("src/components/workflow/agent/codex-sidecar-runtime-client.ts");
const tauriRuntimeSource = readSource("src-tauri/src/codex_runtime.rs");
const tauriMainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-codex-runtime-detect"],
  "node scripts/verify-tauri-codex-runtime-detect-adapter.mjs",
  "package.json must expose verify:tauri-codex-runtime-detect"
);

assertIncludes(sidecarAgentSource, "detectCodexSidecarRuntime", "Codex hook imports runtime detect facade");
assertIncludes(sidecarAgentSource, '"./codex-sidecar-runtime-client"', "Codex hook imports runtime client facade");
assertIncludes(sidecarAgentSource, "await detectCodexSidecarRuntime()", "Codex hook detects through runtime facade");
assertNotIncludes(sidecarAgentSource, '"/api/codex-sidecar/detect"', "Codex hook must not fetch detect route directly");
assertNotIncludes(sidecarAgentSource, "@tauri-apps/api", "Codex hook must not import Tauri APIs directly");

assertIncludes(runtimeClientSource, "import(\"@tauri-apps/api/core\")", "Codex runtime client dynamically imports Tauri");
assertIncludes(runtimeClientSource, '"detect_desktop_codex_sidecar"', "Codex runtime client invokes Tauri detect command");
assertIncludes(runtimeClientSource, 'fetchJson<CodexDetectPayload>("/api/codex-sidecar/detect"', "Codex runtime client preserves Web fallback");
assertNotIncludes(
  runtimeClientSource,
  "import { invoke } from \"@tauri-apps/api/core\"",
  "Codex runtime client must not top-level import Tauri invoke"
);

assertIncludes(tauriRuntimeSource, "pub fn detect_desktop_codex_sidecar", "Tauri runtime detect command implemented");
assertIncludes(tauriRuntimeSource, "where.exe", "Tauri runtime detect searches Windows PATH");
assertIncludes(tauriRuntimeSource, '"--version"', "Tauri runtime detect checks Codex version");
assertIncludes(tauriRuntimeSource, "WINDOWS_CODEX_EXECUTABLE_EXTENSIONS", "Tauri runtime detect normalizes Windows command shims");
assertIncludes(tauriMainSource, "mod codex_runtime;", "Tauri runtime module registered");
assertIncludes(tauriMainSource, "codex_runtime::detect_desktop_codex_sidecar", "Tauri runtime detect command registered");

console.log("Tauri Codex runtime detect adapter verification passed.");
