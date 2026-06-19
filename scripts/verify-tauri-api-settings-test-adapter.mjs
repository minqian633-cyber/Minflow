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
const rustSource = readSource("src-tauri/src/api_settings_test.rs");
const mainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-api-settings-test"],
  "node scripts/verify-tauri-api-settings-test-adapter.mjs",
  "package.json must expose verify:tauri-api-settings-test"
);
assert.equal(
  packageJson.scripts?.["verify:tauri-api-settings-test-runtime"],
  "cargo test --manifest-path src-tauri/Cargo.toml api_settings_test::tests -- --test-threads=1",
  "package.json must expose verify:tauri-api-settings-test-runtime"
);

assertIncludes(clientSource, "\"test_desktop_api_settings_connection\"", "desktop client invokes model connection test command");
assertIncludes(clientSource, "fetch(\"/api/api-settings/test\"", "web model connection test route remains");
assertNotIncludes(clientSource, "桌面版连接测试还在 P2 迁移中", "desktop model connection test should no longer be a P2 placeholder");

assertIncludes(mainSource, "mod api_settings_test;", "Tauri model connection test module registration");
assertIncludes(mainSource, "api_settings_test::test_desktop_api_settings_connection", "Tauri model connection test command registration");

assertIncludes(
  rustSource,
  "pub async fn test_desktop_api_settings_connection",
  "Rust model connection test command implementation"
);
assertIncludes(
  rustSource,
  "test_desktop_api_settings_connection_blocking",
  "Rust model connection test keeps a blocking inner runtime"
);
assertIncludes(rustSource, "spawn_blocking", "Rust model connection test must not block the Tauri UI thread");
assertIncludes(rustSource, "/v1/chat/completions", "Rust chat test endpoint");
assertIncludes(rustSource, "/v1/models", "Rust image test endpoint");
assertIncludes(rustSource, "max_tokens", "Rust chat test keeps minimal token budget");
assertIncludes(rustSource, "Video 模型连接测试暂未实现。", "Rust video test preserves unsupported behavior");
assertIncludes(rustSource, "chat-secret", "Rust chat test verifies saved-key request path");
assertIncludes(rustSource, "image-secret", "Rust image test verifies saved-key request path");
assertNotIncludes(rustSource, "println!", "Rust model connection test must not log secrets");

console.log("Tauri API settings model connection adapter verification passed.");
