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

const packageJson = JSON.parse(readSource("package.json"));
const clientSource = readSource("src/components/workflow/api-settings/api-settings-client.ts");
const rustSource = readSource("src-tauri/src/api_provider_models.rs");
const mainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-provider-verify"],
  "node scripts/verify-tauri-provider-verify-adapter.mjs",
  "package.json must expose verify:tauri-provider-verify"
);
assert.equal(
  packageJson.scripts?.["verify:tauri-provider-verify-runtime"],
  "cargo test --manifest-path src-tauri/Cargo.toml api_provider_models::tests -- --test-threads=1",
  "package.json must expose verify:tauri-provider-verify-runtime"
);

assertIncludes(clientSource, "\"test_desktop_provider_connection\"", "desktop client invokes provider connection test command");
assertIncludes(clientSource, "\"probe_desktop_provider_protocol\"", "desktop client invokes provider protocol probe command");
assertIncludes(clientSource, "/api/api-settings/providers/${input.path}", "web provider verification route fallback remains");
assertNotIncludes(clientSource, "桌面版平台验证还在 P2 迁移中", "desktop provider verification should no longer be a P2 placeholder");

assertIncludes(mainSource, "api_provider_models::test_desktop_provider_connection", "Tauri provider connection test command registered");
assertIncludes(mainSource, "api_provider_models::probe_desktop_provider_protocol", "Tauri provider protocol probe command registered");

assertIncludes(rustSource, "DesktopProviderVerifyResult", "Rust provider verification result type");
assertIncludes(rustSource, "test_desktop_provider_connection", "Rust provider connection test command");
assertIncludes(rustSource, "probe_desktop_provider_protocol", "Rust provider protocol probe command");
assertIncludes(rustSource, "healthcheck_probe_do_not_submit", "Rust APIMart protocol probe endpoint");
assertIncludes(rustSource, "verify_result_from_models", "Rust connection test reuses model fetch result");
assertIncludes(rustSource, "connection-secret", "Rust connection test verifies saved-key resolution");
assertIncludes(rustSource, "apimart-secret", "Rust APIMart test verifies saved-key resolution");

console.log("Tauri provider verification adapter verification passed.");
