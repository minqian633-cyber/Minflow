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

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const aiImageClient = readSource("src/components/workflow/ai-runtime/ai-image-client.ts");
const imageExecutor = readSource("src/components/workflow/generation/image-generation-command-executor.ts");
const redrawExecutor = readSource("src/components/workflow/redraw/redraw-command-executor.ts");
const workflowCanvas = readSource("src/components/workflow/WorkflowCanvas.tsx");
const tauriMain = readSource("src-tauri/src/main.rs");
const tauriAiImage = readSource("src-tauri/src/ai_image.rs");
const tauriImageComposite = readSource("src-tauri/src/image_composite.rs");

assert(
  packageJson.scripts?.["verify:tauri-ai-image"] === "node scripts/verify-tauri-ai-image-adapter.mjs",
  "package.json must expose verify:tauri-ai-image"
);
assert(
  packageJson.scripts?.["verify:tauri-ai-image-runtime"] ===
    "cargo test --manifest-path src-tauri/Cargo.toml ai_image::tests -- --test-threads=1",
  "package.json must expose verify:tauri-ai-image-runtime"
);

assertIncludes(aiImageClient, "\"__TAURI_INTERNALS__\" in window", "desktop AI image runtime guard");
assertIncludes(aiImageClient, "import(\"@tauri-apps/api/core\")", "desktop AI image dynamic Tauri import");
assertNotIncludes(aiImageClient, "import { invoke", "desktop AI image should not use top-level Tauri imports");
assertIncludes(aiImageClient, "\"run_desktop_ai_image\"", "desktop AI image command invocation");
assertIncludes(aiImageClient, "createDesktopImageRequestId", "desktop AI image request id creation");
assertIncludes(aiImageClient, "\"cancel_desktop_ai_image\"", "desktop AI image cancellation command invocation");
assertIncludes(aiImageClient, "requestId", "desktop AI image request id transport");
assertIncludes(aiImageClient, "IMAGE_GENERATION_CANCELLED", "desktop AI image bridge should map aborts to the workflow cancellation sentinel");
assertIncludes(aiImageClient, "Promise.race", "desktop AI image bridge should not keep the workflow waiting after abort");
assertIncludes(aiImageClient, "addEventListener(\"abort\"", "desktop AI image bridge should listen for workflow aborts");
assertIncludes(aiImageClient, "removeEventListener(\"abort\"", "desktop AI image bridge should clean up abort listeners");
assertIncludes(aiImageClient, "fetch(\"/api/ai/image\"", "web AI image fallback");

assertIncludes(imageExecutor, "requestAiImageForWorkflow", "image generation executor uses AI image facade");
assertNotIncludes(imageExecutor, "fetch(\"/api/ai/image\"", "image generation executor should not call Next image route directly");
assertIncludes(redrawExecutor, "requestAiImageForWorkflow", "redraw executor uses AI image facade");
assertNotIncludes(redrawExecutor, "fetch(\"/api/ai/image\"", "redraw executor should not call Next image route directly");
assertNotIncludes(workflowCanvas, "ai-image-client", "WorkflowCanvas must not import the AI image facade directly");
assertNotIncludes(workflowCanvas, "@tauri-apps/api", "WorkflowCanvas must not import Tauri APIs directly");

assertIncludes(tauriMain, "mod ai_image;", "Tauri main registers AI image module");
assertIncludes(tauriMain, "mod image_composite;", "Tauri main registers image composite module");
assertIncludes(tauriMain, "ai_image::run_desktop_ai_image", "Tauri main registers AI image command");
assertIncludes(tauriMain, "ai_image::cancel_desktop_ai_image", "Tauri main registers AI image cancellation command");
assertIncludes(tauriAiImage, "pub async fn run_desktop_ai_image", "Rust AI image command implementation");
assertIncludes(tauriAiImage, "pub fn cancel_desktop_ai_image", "Rust AI image cancellation command implementation");
assertIncludes(tauriAiImage, "await_cancellable_request", "Rust AI image network requests are cancellable");
assertIncludes(tauriAiImage, "tokio::select!", "Rust AI image races provider I/O with cancellation");
assertNotIncludes(tauriAiImage, "reqwest::blocking", "Rust AI image should not use non-cancellable blocking reqwest");
assertIncludes(tauriAiImage, "resolve_settings_runtime_config", "Rust AI image resolves saved settings");
assertIncludes(tauriAiImage, "providerCredentials", "Rust AI image reads provider credentials server-side");
assertIncludes(tauriAiImage, "reqwest::header::AUTHORIZATION", "Rust AI image sends auth header server-side");
assertIncludes(tauriAiImage, "normalized_reference_image_urls", "Rust AI image normalizes reference image URLs");
assertIncludes(tauriAiImage, "\"/v1/images/edits\"", "Rust AI image supports GPT image edit endpoint");
assertIncludes(tauriAiImage, "multipart::Form", "Rust AI image sends reference images as multipart form data");
assertIncludes(tauriAiImage, "form.part(\"image\", image_part)", "Rust AI image appends reference images with the provider-compatible form field");
assertNotIncludes(tauriAiImage, "form.part(\"image[]\", image_part)", "Rust AI image should not use the provider-incompatible image[] form field");
assertIncludes(tauriAiImage, "mask_data_url", "Rust AI image accepts manual redraw mask payloads");
assertIncludes(tauriAiImage, "\"mask\"", "Rust AI image appends manual redraw masks with the expected form field");
assertIncludes(tauriAiImage, "edit_size", "Rust AI image accepts custom edit size payloads");
assertIncludes(tauriAiImage, "normalize_custom_edit_size", "Rust AI image validates custom edit sizes");
assertIncludes(tauriAiImage, "MAX_CUSTOM_EDIT_DIMENSION", "Rust AI image caps custom edit dimensions");
assertIncludes(tauriAiImage, "create_provider_mask_data_url", "Rust AI image creates provider-safe pixel-lock masks");
assertIncludes(tauriAiImage, "apply_pixel_locked_redraw_composite", "Rust AI image applies pixel-locked redraw composites");
assertIncludes(tauriAiImage, "generate_with_reference_image_protocol", "Rust redraw routes non-mask providers through reference-image protocols");
assertIncludes(tauriAiImage, "build_reference_image_edit_prompt", "Rust redraw uses a clean reference-image edit prompt");
assertIncludes(tauriAiImage, "create_reference_mask_guide_data_url", "Rust redraw creates a visible mask guide for reference-image protocols");
assertIncludes(tauriAiImage, "magenta area is the selected editable area", "Rust redraw explains the visible mask guide semantics");
assertNotIncludes(tauriAiImage, "Desktop redraw currently requires a GPT image edit model.", "Rust redraw should not pre-block non-GPT models");
assertIncludes(tauriAiImage, "redrawCompositeProfileReason", "Rust AI image records redraw composite profile reason");
assertIncludes(tauriAiImage, "\"image_url\"", "Rust AI image supports chat image URL payloads");
assertIncludes(tauriAiImage, "quality_compatibility_requires_high", "Rust AI image detects provider quality compatibility failures");
assertIncludes(tauriAiImage, "should_retry_with_high_quality", "Rust AI image retries GPT image requests with high quality");
assertIncludes(tauriAiImage, "with_high_quality", "Rust AI image builds high-quality retry input");
assertIncludes(tauriAiImage, "image_size_overrides", "Rust AI image reads provider image size overrides");
assertIncludes(tauriAiImage, "fn custom_size_for", "Rust AI image applies provider image size overrides");
assertIncludes(tauriAiImage, "grsai_nano_banana", "Rust AI image recognizes GrsAI image generate provider protocol");
assertIncludes(tauriAiImage, "ImageSizeTable::GrsaiGptImage", "Rust AI image has GrsAI GPT image size table");
assertIncludes(tauriAiImage, "grsai_image_generate_body", "Rust AI image builds GrsAI payloads by model");
assertIncludes(tauriAiImage, "grsai_gpt_image_aspect_ratio", "Rust AI image maps GrsAI GPT image aspectRatio to pixel sizes");
assertIncludes(tauriAiImage, "is_grsai_gpt_image_pixel_size_model", "Rust AI image treats GrsAI pixel-size GPT image models separately");
assertIncludes(tauriAiImage, "generate_with_grsai_nano_banana_endpoint", "Rust AI image uses GrsAI native endpoint");
assertIncludes(tauriAiImage, "\"/v1/api/generate\"", "Rust AI image calls GrsAI generate endpoint");
assertIncludes(tauriAiImage, "grsai_result_path", "Rust AI image polls GrsAI result endpoint");
assertNotIncludes(tauriAiImage, "SAVED_CREDENTIAL_VALUE", "Rust AI image must read saved private settings, not public placeholders");
assertIncludes(tauriImageComposite, "create_provider_inpaint_mask", "Rust image composite module creates provider masks");
assertIncludes(tauriImageComposite, "compose_inpaint_result", "Rust image composite module composes pixel-locked redraw results");
assertIncludes(tauriImageComposite, "transparent_is_editable", "Rust image composite keeps OpenAI mask semantics");
assertIncludes(tauriImageComposite, "\"composeMode\"", "Rust image composite returns pixel-locked composite metadata");
assertIncludes(tauriImageComposite, "lockedOutsideDiffMax", "Rust image composite records locked pixel diff metadata");
assertIncludes(
  imageExecutor,
  "editSize?: string",
  "Image generation request type exposes optional desktop edit size override"
);

console.log("Tauri AI image adapter verification passed.");
