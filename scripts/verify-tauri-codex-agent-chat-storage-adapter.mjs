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
const chatClientSource = readSource("src/components/workflow/agent/codex-sidecar-chat-client.ts");
const tauriProjectsSource = readSource("src-tauri/src/projects.rs");
const tauriMainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-codex-agent-chat-storage"],
  "node scripts/verify-tauri-codex-agent-chat-storage-adapter.mjs",
  "package.json must expose verify:tauri-codex-agent-chat-storage"
);

assertIncludes(
  sidecarAgentSource,
  'import { readCodexSidecarChat, writeCodexSidecarChat } from "./codex-sidecar-chat-client";',
  "Codex sidecar hook imports chat storage facade"
);
assertIncludes(sidecarAgentSource, "await readCodexSidecarChat(effectiveProjectId)", "Codex sidecar hook reads chat through facade");
assertIncludes(sidecarAgentSource, "await writeCodexSidecarChat(effectiveProjectId", "Codex sidecar hook writes chat through facade");
assertNotIncludes(
  sidecarAgentSource,
  "/codex-agent-chat",
  "Codex sidecar hook must not call codex-agent-chat route directly"
);
assertNotIncludes(sidecarAgentSource, "@tauri-apps/api", "Codex sidecar hook must not import Tauri APIs directly");

assertIncludes(chatClientSource, "import(\"@tauri-apps/api/core\")", "Codex chat client dynamically imports Tauri");
assertNotIncludes(
  chatClientSource,
  "import { invoke } from \"@tauri-apps/api/core\"",
  "Codex chat client must not top-level import Tauri invoke"
);
assertIncludes(chatClientSource, "\"read_desktop_project_codex_agent_chat\"", "Codex chat client reads via Tauri command");
assertIncludes(chatClientSource, "\"write_desktop_project_codex_agent_chat\"", "Codex chat client writes via Tauri command");
assertIncludes(
  chatClientSource,
  "fetchCodexChatJson(`/api/canvas-projects/${encodeProjectId(projectId)}/codex-agent-chat`",
  "Codex chat client preserves Web route fallback"
);

assertIncludes(tauriProjectsSource, "codex_agent_chat_file_path", "Tauri project storage has Codex chat file path");
assertIncludes(tauriProjectsSource, ".codex-agent-chat.json", "Tauri Codex chat uses Web-compatible sidecar name");
assertIncludes(
  tauriProjectsSource,
  'name.ends_with(".agent-chat.json")',
  "Tauri project list skips Codex chat sidecars"
);
assertIncludes(
  tauriProjectsSource,
  'name.ends_with(".codex-agent-chat.json")',
  "Tauri project list skips Codex chat sidecars"
);
assertIncludes(tauriProjectsSource, "normalize_codex_agent_chat", "Tauri Codex chat normalizes stored payload");
assertIncludes(tauriProjectsSource, '"version": 1', "Tauri Codex chat keeps Web-compatible version");
assertIncludes(tauriProjectsSource, "read_desktop_project_codex_agent_chat", "Tauri Codex chat read command implemented");
assertIncludes(tauriProjectsSource, "write_desktop_project_codex_agent_chat", "Tauri Codex chat write command implemented");
assertIncludes(tauriProjectsSource, "delete_desktop_project_codex_agent_chat", "Tauri Codex chat delete command implemented");
assertIncludes(tauriMainSource, "projects::read_desktop_project_codex_agent_chat", "Tauri Codex chat read command registered");
assertIncludes(tauriMainSource, "projects::write_desktop_project_codex_agent_chat", "Tauri Codex chat write command registered");
assertIncludes(tauriMainSource, "projects::delete_desktop_project_codex_agent_chat", "Tauri Codex chat delete command registered");

console.log("Tauri Codex agent chat storage adapter verification passed.");
