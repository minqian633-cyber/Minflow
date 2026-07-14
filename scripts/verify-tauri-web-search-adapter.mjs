import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) throw new Error(`Missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const runtime = readSource("src/lib/workflow-agent/web-search-runtime.ts");
const planner = readSource("src/lib/workflow-agent/web-assisted-chat-planner.ts");
const provider = readSource("src/lib/workflow-agent/web-search-provider.ts");
const desktopClient = readSource("src-tauri-ui/src/workflow-agent-run-client.desktop.ts");
const rustReason = readSource("src-tauri/src/ai_reason.rs");
const rustWebSearch = readSource("src-tauri/src/web_search.rs");
const tauriMain = readSource("src-tauri/src/main.rs");

assert(
  packageJson.scripts?.["verify:tauri-web-search"] === "node scripts/verify-tauri-web-search-adapter.mjs",
  "package.json must expose verify:tauri-web-search"
);
assert(
  packageJson.scripts?.["verify:tauri-web-search-runtime"] ===
    "cargo test --manifest-path src-tauri/Cargo.toml web_search::tests -- --test-threads=1",
  "package.json must expose verify:tauri-web-search-runtime"
);

assertIncludes(runtime, "activeWebSearchRunner", "web search runtime injection state");
assertIncludes(runtime, "withWorkflowAgentWebSearchRunner", "web search runtime scoped injection");
assertIncludes(runtime, 'import(/* @vite-ignore */ "./web-search-provider")', "Web provider lazy fallback");
assertIncludes(planner, "runWorkflowAgentWebSearch", "web-assisted planner runtime facade");
assertNotIncludes(planner, "web-search-provider", "planner direct Web provider dependency");
assertIncludes(provider, "resolveApiSettingsRuntimeConfig", "Web provider runtime settings resolution");
assertIncludes(provider, 'fetch(`${baseUrl}/v1/responses`', "Web responses endpoint");

assertIncludes(desktopClient, "runDesktopWorkflowAgentWebSearch", "desktop web search runner");
assertIncludes(desktopClient, '"run_desktop_web_search"', "desktop Rust command invocation");
assertIncludes(desktopClient, "withWorkflowAgentWebSearchRunner", "desktop scoped web search injection");
assertNotIncludes(desktopClient, 'fetch("/api/', "desktop run client must not call Next APIs");

assertIncludes(rustReason, "resolve_default_chat_runtime_config", "shared desktop chat runtime config");
assertIncludes(rustWebSearch, "pub async fn run_desktop_web_search", "Rust web search command");
assertIncludes(rustWebSearch, '"/v1/responses"', "Rust responses endpoint");
assertIncludes(rustWebSearch, '"web_search_preview"', "Rust web search tool payload");
assertIncludes(rustWebSearch, "provider_not_configured", "Rust missing settings fallback");
assertIncludes(rustWebSearch, "provider_circuit_open", "Rust circuit breaker fallback");
assertIncludes(rustWebSearch, "spawn_blocking", "Rust command keeps network work off the UI thread");
assertIncludes(tauriMain, "mod web_search;", "Tauri web search module registration");
assertIncludes(tauriMain, "web_search::run_desktop_web_search", "Tauri web search command registration");

const resultStart = rustWebSearch.indexOf("pub struct DesktopWebSearchResult");
const resultEnd = rustWebSearch.indexOf("struct ProviderHealth", resultStart);
assert(resultStart >= 0 && resultEnd > resultStart, "Rust public result shape should be present");
assertNotIncludes(rustWebSearch.slice(resultStart, resultEnd), "api_key", "Rust public web search result");

console.log("Tauri web search adapter verification passed.");
