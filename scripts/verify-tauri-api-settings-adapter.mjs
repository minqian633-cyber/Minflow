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
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

function assertNotIncludes(source, needle, label) {
  if (source.includes(needle)) {
    throw new Error(`${label} should not include: ${needle}`);
  }
}

const packageJson = JSON.parse(readSource("package.json"));
const apiSettingsClientSource = readSource("src/components/workflow/api-settings/api-settings-client.ts");
const apiSettingsWorkspaceSource = readSource("src/components/workflow/api-settings/ApiSettingsWorkspace.tsx");
const apiSettingsModelOptionsSource = readSource("src/components/workflow/api-settings/use-api-settings-model-options.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const tauriApiSettingsSource = readSource("src-tauri/src/api_settings.rs");
const tauriMainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-api-settings"],
  "node scripts/verify-tauri-api-settings-adapter.mjs",
  "package.json must expose verify:tauri-api-settings"
);

assertIncludes(apiSettingsClientSource, "\"__TAURI_INTERNALS__\" in window", "desktop API settings runtime guard");
assertIncludes(apiSettingsClientSource, "import(\"@tauri-apps/api/core\")", "desktop API settings dynamic Tauri import");
assertNotIncludes(apiSettingsClientSource, "import { invoke } from \"@tauri-apps/api/core\"", "desktop API settings top-level Tauri import");
assertIncludes(apiSettingsClientSource, "\"read_desktop_api_settings\"", "desktop API settings read command");
assertIncludes(apiSettingsClientSource, "\"write_desktop_api_settings\"", "desktop API settings write command");
assertIncludes(apiSettingsClientSource, "\"test_desktop_api_settings_connection\"", "desktop model connection test command");
assertIncludes(apiSettingsClientSource, "\"fetch_desktop_provider_models\"", "desktop provider model fetch command");
assertIncludes(apiSettingsClientSource, "\"test_desktop_provider_connection\"", "desktop provider connection test command");
assertIncludes(apiSettingsClientSource, "\"probe_desktop_provider_protocol\"", "desktop provider protocol probe command");
assertIncludes(apiSettingsClientSource, "fetch(\"/api/api-settings\"", "web API settings fetch fallback");
assertIncludes(apiSettingsClientSource, "fetch(\"/api/api-settings/test\"", "web API settings test fallback");
assertNotIncludes(apiSettingsClientSource, "还在 P2 迁移中", "desktop API settings placeholders should be migrated");

assertIncludes(apiSettingsWorkspaceSource, "readApiSettingsForWorkspace", "workspace reads through API settings facade");
assertIncludes(apiSettingsWorkspaceSource, "writeApiSettingsForWorkspace", "workspace writes through API settings facade");
assertIncludes(apiSettingsWorkspaceSource, "testApiSettingsConnectionForWorkspace", "workspace tests through API settings facade");
assertIncludes(apiSettingsWorkspaceSource, "verifyProviderForWorkspace", "workspace provider verify uses facade");
assertIncludes(apiSettingsWorkspaceSource, "fetchProviderModelsForWorkspace", "workspace model fetch uses facade");
assertNotIncludes(apiSettingsWorkspaceSource, "fetch(\"/api/api-settings\"", "workspace should not directly fetch API settings");
assertNotIncludes(apiSettingsWorkspaceSource, "fetch(\"/api/api-settings/test\"", "workspace should not directly fetch API settings test");

assertIncludes(apiSettingsModelOptionsSource, "readApiSettingsForWorkspace", "canvas model options read through API settings facade");
assertNotIncludes(apiSettingsModelOptionsSource, "fetch(\"/api/api-settings\"", "canvas model options should not directly fetch API settings");
assertNotIncludes(workflowCanvasSource, "@tauri-apps/api", "WorkflowCanvas must not import Tauri API directly");
assertNotIncludes(workflowCanvasSource, "api-settings-client", "WorkflowCanvas must not import API settings desktop facade directly");

assertIncludes(tauriApiSettingsSource, "SAVED_CREDENTIAL_VALUE", "Tauri API settings saved credential placeholder");
assertIncludes(tauriApiSettingsSource, "create_public_settings", "Tauri API settings public redaction");
assertIncludes(tauriApiSettingsSource, "credential_value_for_write", "Tauri API settings saved placeholder merge");
assertIncludes(tauriApiSettingsSource, "normalize_settings_for_write", "Tauri API settings normalization");
assertIncludes(tauriApiSettingsSource, "read_desktop_api_settings", "Tauri API settings read command implementation");
assertIncludes(tauriApiSettingsSource, "write_desktop_api_settings", "Tauri API settings write command implementation");
assertIncludes(tauriMainSource, "api_settings::read_desktop_api_settings", "Tauri API settings read command registered");
assertIncludes(tauriMainSource, "api_settings::write_desktop_api_settings", "Tauri API settings write command registered");
assertIncludes(tauriMainSource, "api_settings_test::test_desktop_api_settings_connection", "Tauri model connection test command registered");
assertIncludes(tauriMainSource, "api_provider_models::fetch_desktop_provider_models", "Tauri provider model fetch command registered");
assertIncludes(tauriMainSource, "api_provider_models::test_desktop_provider_connection", "Tauri provider connection test command registered");
assertIncludes(tauriMainSource, "api_provider_models::probe_desktop_provider_protocol", "Tauri provider protocol probe command registered");

console.log("Tauri API settings adapter verification passed.");
