import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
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
const webRuntimeSource = readSource("src/lib/codex-sidecar/codex-runtime.ts");
const settingsTypesSource = readSource("src/lib/codex-sidecar/codex-settings-types.ts");
const sendRouteSource = readSource("src/app/api/codex-sidecar/send/route.ts");
const composerSource = readSource("src/components/workflow/agent/agent-composer.tsx");
const canvasReferenceSource = readSource("src/components/workflow/canvas-operations/use-canvas-agent-image-references.ts");
const agentTypesSource = readSource("src/lib/workflow-agent/agent-types.ts");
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
assertIncludes(settingsTypesSource, '"xhigh", "max", "ultra"', "shared Codex runtime types preserve max and ultra reasoning");
assertIncludes(tauriRuntimeSource, '"xhigh" | "max" | "ultra"', "Tauri Codex runtime accepts max and ultra reasoning");
assertIncludes(tauriRuntimeSource, "parses_gpt_5_6_reasoning_efforts", "Tauri Codex runtime tests GPT-5.6 model metadata");
assertIncludes(
  tauriRuntimeSource,
  "let mut command = Command::new(\"taskkill\");",
  "Codex runtime hides the Windows taskkill helper instead of chaining the spawn directly"
);

assertIncludes(tauriSettingsSource, "pub(crate) fn active_codex_runtime_config", "Codex runtime settings are exposed to Rust runtime");
assertIncludes(tauriSettingsSource, "MINFLOW_CODEX_API_KEY", "Independent API key stays in Rust process env");
assertNotIncludes(runtimeClientSource, "MINFLOW_CODEX_API_KEY", "Frontend runtime client must not know the Codex API key env name");
assertNotIncludes(hookSource, "MINFLOW_CODEX_API_KEY", "Codex hook must not know the Codex API key env name");

assertIncludes(agentTypesSource, "mediaRef?: string", "Agent image attachments can carry desktop mediaRef");
assertIncludes(composerSource, "mediaRef?: string", "Agent composer reference type carries mediaRef");
assertIncludes(composerSource, "mediaRef: reference.mediaRef", "Agent composer preserves mediaRef on submitted attachments");
assertIncludes(canvasReferenceSource, "getWorkflowArtifactMediaRef", "canvas Agent references read artifact mediaRef");
assertIncludes(canvasReferenceSource, "getAgentImageReferenceMediaRef", "canvas Agent references resolve mediaRef for generated images");
assertIncludes(canvasReferenceSource, "hasReadableReference = Boolean(mediaRef || imageUrl || hasReadableFallbackAsset)", "canvas Agent references treat mediaRef as readable");
assertIncludes(canvasReferenceSource, "mediaRef,", "canvas Agent reference attachments include mediaRef");

assertIncludes(runtimeClientSource, "mediaRef?: string", "desktop runtime client payload type carries mediaRef");
assertIncludes(hookSource, "mediaRef?: string", "Codex hook reference payload type carries mediaRef");
assertIncludes(hookSource, "const mediaRef = attachment.mediaRef?.trim() ?? \"\"", "Codex hook reads attachment mediaRef");
assertIncludes(hookSource, "if (!imageUrl && !artifactId && !mediaRef) return null", "Codex hook accepts mediaRef-only references");
assertIncludes(hookSource, "mediaRefReferenceImages", "Codex hook diagnostics count mediaRef references");
assertIncludes(hookSource, "function errorMessageFromUnknown", "Codex hook preserves string errors thrown by Tauri commands");
assertIncludes(hookSource, "typeof error === \"string\"", "Codex hook shows Tauri string errors instead of generic send failure");

assertIncludes(tauriRuntimeSource, "pub media_ref: Option<String>", "Tauri Codex runtime accepts mediaRef payloads");
assertIncludes(tauriRuntimeSource, "resolve_reference_media_ref_path", "Tauri Codex runtime resolves mediaRef to a desktop file");
assertIncludes(tauriRuntimeSource, "read_reference_image_path", "Tauri Codex runtime reuses file validation for mediaRef references");
assertIncludes(tauriRuntimeSource, "media_ref: string_field(Some(&attachment), \"mediaRef\").into_empty_option()", "Tauri Codex runtime recovers mediaRef from attachments fallback");
assertIncludes(tauriRuntimeSource, ".and_then(normalize_media_ref)", "Tauri Codex runtime normalizes mediaRef before using it");
assertIncludes(tauriRuntimeSource, "const TARGET_REFERENCE_IMAGE_BYTES: usize = 12 * 1024 * 1024", "Tauri Codex runtime keeps prepared reference images reasonably small");
assertIncludes(tauriRuntimeSource, "const MAX_REFERENCE_IMAGE_BYTES: usize = 64 * 1024 * 1024", "Tauri Codex runtime can still pass large desktop references when compression is not possible");
assertIncludes(tauriRuntimeSource, "const MAX_REFERENCE_IMAGE_SOURCE_BYTES: usize = 128 * 1024 * 1024", "Tauri Codex runtime avoids reading unbounded reference files");
assertIncludes(tauriRuntimeSource, "const RPC_TURN_START_TIMEOUT_MS: u64 = 60_000", "Tauri Codex runtime gives turn/start enough time for large reference sends");
assertIncludes(tauriRuntimeSource, "compress_reference_image_for_codex", "Tauri Codex runtime compresses oversized reference images");
assertIncludes(tauriRuntimeSource, "resize_reference_image_for_codex", "Tauri Codex runtime downscales oversized reference images before sending them to Codex");
assertIncludes(tauriRuntimeSource, "struct PreparedReferenceImages", "Tauri Codex runtime keeps reference preparation errors");
assertIncludes(tauriRuntimeSource, "prepared_refs.errors.join(\"; \")", "Tauri Codex runtime reports reference preparation errors");
assertIncludes(tauriRuntimeSource, "prepares_large_media_ref_reference_image", "Tauri Codex runtime tests large generated mediaRef references");
assertIncludes(tauriRuntimeSource, "compresses_oversized_reference_image_for_codex", "Tauri Codex runtime tests oversized reference compression");

assertIncludes(webRuntimeSource, "mediaRef?: string", "Web fallback Codex runtime type tolerates mediaRef");
assertIncludes(webRuntimeSource, "resolveReferenceMediaRefPath", "Web fallback Codex runtime can resolve mediaRef routes");
assertIncludes(webRuntimeSource, "if (image.mediaRef)", "Web fallback Codex runtime prefers mediaRef references");
assertIncludes(webRuntimeSource, "import sharp from \"sharp\";", "Web fallback Codex runtime can compress oversized reference images");
assertIncludes(webRuntimeSource, "const TARGET_REFERENCE_IMAGE_BYTES = 12 * 1024 * 1024", "Web fallback Codex runtime targets the same prepared reference size as Tauri");
assertIncludes(webRuntimeSource, "const MAX_REFERENCE_IMAGE_BYTES = 64 * 1024 * 1024", "Web fallback Codex runtime keeps the same oversized reference cap as Tauri");
assertIncludes(webRuntimeSource, "const MAX_REFERENCE_IMAGE_SOURCE_BYTES = 128 * 1024 * 1024", "Web fallback Codex runtime avoids reading unbounded reference files");
assertIncludes(webRuntimeSource, "const MAX_REFERENCE_IMAGE_DIMENSION = 2048", "Web fallback Codex runtime downscales oversized references before sending them to Codex");
assertIncludes(webRuntimeSource, "compressReferenceImageForCodex", "Web fallback Codex runtime compresses oversized reference images");
assertIncludes(webRuntimeSource, "prepareReferenceImageBytes", "Web fallback Codex runtime reuses a shared reference image preparation helper");
assertIncludes(webRuntimeSource, "async function parseReferenceImageDataUrl", "Web fallback Codex runtime can prepare data URL references asynchronously");
assertIncludes(webRuntimeSource, "const stats = await stat(sourcePath);", "Web fallback Codex runtime checks source file size before reading");
assertNotIncludes(webRuntimeSource, "const MAX_REFERENCE_IMAGE_BYTES = 8 * 1024 * 1024", "Web fallback Codex runtime must not keep the old 8MB hard skip");
assertIncludes(sendRouteSource, "const mediaRef = textField(record.mediaRef)", "Codex send route accepts mediaRef reference images");
assertIncludes(sendRouteSource, "mediaRef: record.mediaRef", "Codex send route recovers mediaRef from saved attachments");

console.log("Tauri Codex runtime session adapter verification passed.");
