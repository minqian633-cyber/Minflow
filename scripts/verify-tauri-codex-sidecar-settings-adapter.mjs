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
const settingsClientSource = readSource("src/components/workflow/agent/codex-sidecar-settings-client.ts");
const tauriSettingsSource = readSource("src-tauri/src/codex_settings.rs");
const tauriMainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-codex-sidecar-settings"],
  "node scripts/verify-tauri-codex-sidecar-settings-adapter.mjs",
  "package.json must expose verify:tauri-codex-sidecar-settings"
);

assertIncludes(
  sidecarAgentSource,
  'readCodexSidecarSettings,',
  "Codex sidecar hook imports settings read facade"
);
assertIncludes(
  sidecarAgentSource,
  'writeCodexSidecarSettings,',
  "Codex sidecar hook imports settings write facade"
);
assertIncludes(
  sidecarAgentSource,
  'testCodexSidecarIndependentConnection,',
  "Codex sidecar hook imports settings test facade"
);
assertIncludes(sidecarAgentSource, "await readCodexSidecarSettings()", "Codex sidecar hook reads settings through facade");
assertIncludes(sidecarAgentSource, "await writeCodexSidecarSettings(input)", "Codex sidecar hook writes settings through facade");
assertIncludes(
  sidecarAgentSource,
  "await testCodexSidecarIndependentConnection(input)",
  "Codex sidecar hook tests independent settings through facade"
);
assertNotIncludes(sidecarAgentSource, '"/api/codex-sidecar/settings"', "Codex hook must not fetch settings route directly");
assertNotIncludes(sidecarAgentSource, '"/api/codex-sidecar/settings/test"', "Codex hook must not fetch settings test route directly");
assertNotIncludes(sidecarAgentSource, "@tauri-apps/api", "Codex hook must not import Tauri APIs directly");

assertIncludes(settingsClientSource, "import(\"@tauri-apps/api/core\")", "Codex settings client dynamically imports Tauri");
assertNotIncludes(
  settingsClientSource,
  "import { invoke } from \"@tauri-apps/api/core\"",
  "Codex settings client must not top-level import Tauri invoke"
);
assertIncludes(settingsClientSource, '"read_desktop_codex_sidecar_settings"', "Codex settings client reads via Tauri");
assertIncludes(settingsClientSource, '"write_desktop_codex_sidecar_settings"', "Codex settings client writes via Tauri");
assertIncludes(
  settingsClientSource,
  '"test_desktop_codex_sidecar_independent_connection"',
  "Codex settings client tests via Tauri"
);
assertIncludes(settingsClientSource, 'fetchJson<SettingsPayload>("/api/codex-sidecar/settings"', "Codex settings client preserves Web fallback");
assertIncludes(
  settingsClientSource,
  'fetchJson<ConnectionTestPayload>("/api/codex-sidecar/settings/test"',
  "Codex settings client preserves Web test fallback"
);

assertIncludes(tauriSettingsSource, 'const SETTINGS_FILE_NAME: &str = "codex-sidecar-settings.json";', "Tauri Codex settings file name");
assertIncludes(tauriSettingsSource, "pub struct CodexIndependentPublicSettings", "Tauri Codex settings has public independent payload");
assertIncludes(tauriSettingsSource, "pub has_api_key: bool", "Tauri Codex settings exposes key presence only");
assertIncludes(tauriSettingsSource, "pub masked_api_key: String", "Tauri Codex settings exposes masked key only");
assertNotIncludes(tauriSettingsSource, "pub api_key: String,", "Tauri Codex public settings must not expose raw API key");
assertIncludes(tauriSettingsSource, "mask_api_key(&settings.independent.api_key)", "Tauri Codex settings masks API key");
assertIncludes(tauriSettingsSource, "test_desktop_codex_sidecar_independent_connection", "Tauri Codex connection test implemented");
assertIncludes(tauriSettingsSource, ".post(build_endpoint(&settings.base_url, \"/responses\"))", "Tauri Codex test uses Responses endpoint");
assertIncludes(tauriMainSource, "mod codex_settings;", "Tauri Codex settings module registered");
assertIncludes(tauriMainSource, "codex_settings::read_desktop_codex_sidecar_settings", "Tauri Codex read command registered");
assertIncludes(tauriMainSource, "codex_settings::write_desktop_codex_sidecar_settings", "Tauri Codex write command registered");
assertIncludes(
  tauriMainSource,
  "codex_settings::test_desktop_codex_sidecar_independent_connection",
  "Tauri Codex test command registered"
);

console.log("Tauri Codex sidecar settings adapter verification passed.");
