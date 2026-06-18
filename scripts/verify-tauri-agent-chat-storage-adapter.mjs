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
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert.ok(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const projectStorageSource = readSource("src/components/workflow/project-storage.ts");
const desktopProjectStorageSource = readSource("src/components/workflow/desktop-project-storage.ts");
const workflowAgentSource = readSource("src/components/workflow/agent/use-workflow-agent.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const tauriProjectsSource = readSource("src-tauri/src/projects.rs");
const tauriMainSource = readSource("src-tauri/src/main.rs");

assert.equal(
  packageJson.scripts?.["verify:tauri-agent-chat-storage"],
  "node scripts/verify-tauri-agent-chat-storage-adapter.mjs",
  "package.json must expose verify:tauri-agent-chat-storage"
);

assertIncludes(projectStorageSource, "readDesktopProjectAgentChat", "project storage reads desktop agent chat");
assertIncludes(projectStorageSource, "writeDesktopProjectAgentChat", "project storage writes desktop agent chat");
assertIncludes(
  projectStorageSource,
  "await deleteDesktopCanvasProject(projectId);",
  "desktop project delete should route through the Tauri project command"
);
assertIncludes(
  projectStorageSource,
  "const agentChat = await readDesktopProjectAgentChat(projectId);",
  "agent chat read uses desktop adapter before Web fetch"
);
assertIncludes(
  projectStorageSource,
  "const savedAgentChat = await writeDesktopProjectAgentChat(projectId, agentChat);",
  "agent chat save uses desktop adapter before Web fetch"
);
assertIncludes(
  projectStorageSource,
  "fetch(`/api/canvas-projects/${encodeProjectId(projectId)}/agent-chat`",
  "Web agent chat route fallback remains available"
);

assertIncludes(
  desktopProjectStorageSource,
  "import(\"@tauri-apps/api/core\")",
  "desktop project storage dynamically imports Tauri invoke"
);
assertNotIncludes(
  desktopProjectStorageSource,
  "import { invoke } from \"@tauri-apps/api/core\"",
  "desktop project storage must not top-level import Tauri invoke"
);
assertIncludes(
  desktopProjectStorageSource,
  "\"read_desktop_project_agent_chat\"",
  "desktop adapter read command"
);
assertIncludes(
  desktopProjectStorageSource,
  "\"write_desktop_project_agent_chat\"",
  "desktop adapter write command"
);
assertIncludes(
  desktopProjectStorageSource,
  "\"delete_desktop_project_agent_chat\"",
  "desktop adapter delete command"
);

assertIncludes(workflowAgentSource, "readProjectAgentChatFromServer", "Agent reads chat through storage facade");
assertIncludes(workflowAgentSource, "saveProjectAgentChatToServer", "Agent saves chat through storage facade");
assertNotIncludes(workflowAgentSource, "@tauri-apps/api", "Agent hook must not import Tauri APIs directly");
assertNotIncludes(workflowCanvasSource, "desktop-project-storage", "WorkflowCanvas must not import desktop storage directly");

assertIncludes(tauriProjectsSource, "agent_chat_file_path", "Tauri project storage has agent chat file path");
assertIncludes(tauriProjectsSource, ".agent-chat.json", "Tauri agent chat uses Web-compatible sidecar name");
assertIncludes(
  tauriProjectsSource,
  "name.ends_with(\".agent-chat.json\")",
  "Tauri project list skips agent chat sidecars"
);
assertIncludes(tauriProjectsSource, "sanitize_agent_chat_value", "Tauri agent chat sanitizes inline payloads");
assertIncludes(tauriProjectsSource, "read_desktop_project_agent_chat", "Tauri agent chat read command implemented");
assertIncludes(tauriProjectsSource, "write_desktop_project_agent_chat", "Tauri agent chat write command implemented");
assertIncludes(tauriProjectsSource, "delete_desktop_project_agent_chat", "Tauri agent chat delete command implemented");
assertIncludes(tauriMainSource, "projects::read_desktop_project_agent_chat", "Tauri read command registered");
assertIncludes(tauriMainSource, "projects::write_desktop_project_agent_chat", "Tauri write command registered");
assertIncludes(tauriMainSource, "projects::delete_desktop_project_agent_chat", "Tauri delete command registered");

console.log("Tauri agent chat storage adapter verification passed.");
