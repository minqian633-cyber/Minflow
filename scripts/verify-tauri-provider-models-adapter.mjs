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
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

function assertNotIncludes(source, needle, label) {
  if (source.includes(needle)) {
    throw new Error(`${label} should not include: ${needle}`);
  }
}

// P2A keeps the browser fallback intact while moving the desktop model-list
// request behind a Rust command so saved API keys never need to re-enter React.
const packageJson = JSON.parse(readSource("package.json"));
const clientSource = readSource("src/components/workflow/api-settings/api-settings-client.ts");
const rustSource = readSource("src-tauri/src/api_provider_models.rs");
const mainSource = readSource("src-tauri/src/main.rs");
const cargoToml = readSource("src-tauri/Cargo.toml");

assert.equal(
  packageJson.scripts?.["verify:tauri-provider-models"],
  "node scripts/verify-tauri-provider-models-adapter.mjs",
  "package.json must expose verify:tauri-provider-models"
);
assert.equal(
  packageJson.scripts?.["verify:tauri-provider-models-runtime"],
  "cargo test --manifest-path src-tauri/Cargo.toml api_provider_models::tests -- --test-threads=1",
  "package.json must expose verify:tauri-provider-models-runtime"
);

assertIncludes(clientSource, "\"fetch_desktop_provider_models\"", "desktop client invokes provider model command");
assertIncludes(clientSource, "fetch(\"/api/api-settings/providers/fetch-models\"", "web fetch-models route fallback");
assertNotIncludes(clientSource, "桌面版模型拉取还在 P2 迁移中", "desktop model fetch should no longer be a P2 placeholder");

assertIncludes(mainSource, "mod api_provider_models;", "Tauri provider model module registration");
assertIncludes(mainSource, "api_provider_models::fetch_desktop_provider_models", "Tauri provider model command registration");
assertIncludes(cargoToml, "reqwest", "Tauri provider model command needs Rust HTTP client");

assertIncludes(rustSource, "SAVED_CREDENTIAL_VALUE", "Rust provider model command preserves saved credential placeholder");
assertIncludes(rustSource, "resolve_provider_credential", "Rust provider model command resolves credentials server-side");
assertIncludes(rustSource, "pub async fn fetch_desktop_provider_models", "Rust provider model command implementation");
assertIncludes(rustSource, "fetch_desktop_provider_models_blocking", "Rust provider model keeps a blocking inner runtime");
assertIncludes(rustSource, "spawn_blocking", "Rust provider model command must not block the Tauri UI thread");
assertIncludes(rustSource, "models_url", "Rust provider model command builds protocol-specific model URLs");
assertIncludes(rustSource, "classify_upstream_model", "Rust provider model command classifies model categories");
assertIncludes(rustSource, "VOLCENGINE_DEFAULT_VIDEO_MODELS", "Rust provider model command keeps Volcengine fallback");
assertIncludes(rustSource, "JIMENG_DEFAULT_IMAGE_MODELS", "Rust provider model command keeps Jimeng image defaults");
assertIncludes(rustSource, "server-secret", "Rust provider model runtime test verifies saved-key resolution");

console.log("Tauri provider model adapter verification passed.");
