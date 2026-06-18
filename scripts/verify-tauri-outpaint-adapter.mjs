import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readText(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }
  return readFileSync(filePath, "utf8");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label}: missing ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label}: unexpected ${needle}`);
}

const packageJson = JSON.parse(readText("package.json"));
const outpaintClient = readText("src/components/workflow/expand/outpaint-api-client.ts");
const outpaintExecutor = readText("src/components/workflow/expand/outpaint-command-executor.ts");
const outpaintRunner = readText("src/components/workflow/canvas-operations/use-image-outpaint-runner.ts");
const workflowCanvas = readText("src/components/workflow/WorkflowCanvas.tsx");
const imageExecutor = readText("src/components/workflow/generation/image-generation-command-executor.ts");
const aiImageClient = readText("src/components/workflow/ai-runtime/ai-image-client.ts");
const tauriAiImage = readText("src-tauri/src/ai_image.rs");

assert(
  packageJson.scripts?.["verify:tauri-outpaint"] === "node scripts/verify-tauri-outpaint-adapter.mjs",
  "package.json must expose verify:tauri-outpaint"
);

assertIncludes(outpaintExecutor, "requestOutpaintForWorkflow", "outpaint executor uses facade");
assertNotIncludes(outpaintExecutor, 'fetch("/api/ai/outpaint"', "outpaint executor must not directly call the Next outpaint route");
assertIncludes(outpaintExecutor, "providerId?: string", "outpaint request carries provider id");
assertIncludes(outpaintExecutor, "modelConfigId?: string", "outpaint request carries model config id");
assertIncludes(outpaintExecutor, "providerId: input.providerId", "outpaint execution forwards provider id");
assertIncludes(outpaintExecutor, "modelConfigId: input.modelConfigId", "outpaint execution forwards model config id");

assertIncludes(outpaintClient, 'fetch("/api/ai/outpaint"', "outpaint client keeps Web fallback");
assertIncludes(outpaintClient, "canUseDesktopAiImageBridge", "outpaint client checks desktop runtime");
assertIncludes(outpaintClient, "requestAiImageForWorkflow", "outpaint client uses desktop image bridge");
assertIncludes(outpaintClient, "createDesktopOutpaintGeometry", "outpaint client builds desktop geometry");
assertIncludes(outpaintClient, "OUTPAINT_PROVIDER_SIZE_GRANULARITY_PX", "outpaint client aligns provider dimensions");
assertIncludes(outpaintClient, "maskDataUrl", "outpaint client creates a provider mask");
assertIncludes(outpaintClient, "pixelLockSourceImageUrl: targetImageDataUrl", "outpaint client pixel-locks the source area");
assertIncludes(outpaintClient, "lockUnmaskedPixels: true", "outpaint client requests pixel-locked composite");
assertIncludes(outpaintClient, "editSize", "outpaint client requests exact edit size");
assertIncludes(outpaintClient, "sourceRectInOutput", "outpaint client returns source placement metadata");
assertIncludes(outpaintClient, "sourcePixelLocked: true", "outpaint client records source pixel lock metadata");
assertIncludes(outpaintClient, "outpaintStrategy: \"single_global_outpaint\"", "outpaint client preserves outpaint strategy metadata");

assertIncludes(outpaintRunner, "getImageModelId", "outpaint runner receives image model resolver");
assertIncludes(outpaintRunner, "getImageModelConfigId", "outpaint runner receives image model config resolver");
assertIncludes(outpaintRunner, "providerId ? imageParams.model : getImageModelId(input.model)", "outpaint runner respects provider model ids");
assertIncludes(outpaintRunner, "providerId,", "outpaint runner forwards provider id");
assertIncludes(outpaintRunner, "modelConfigId: requestModelConfigId", "outpaint runner forwards model config id");
assertIncludes(workflowCanvas, "getImageModelId,", "WorkflowCanvas wires image model resolver to outpaint runner");
assertIncludes(workflowCanvas, "getImageModelConfigId,", "WorkflowCanvas wires image model config resolver to outpaint runner");
assertNotIncludes(workflowCanvas, "outpaint-api-client", "WorkflowCanvas must not import the desktop outpaint client directly");
assertNotIncludes(workflowCanvas, "@tauri-apps/api", "WorkflowCanvas must not import Tauri APIs directly");

assertIncludes(imageExecutor, "editSize?: string", "shared image bridge request supports exact edit size");
assertIncludes(aiImageClient, "\"run_desktop_ai_image\"", "desktop AI image facade invokes the Tauri image bridge");
assertIncludes(tauriAiImage, "edit_size", "Rust image bridge accepts exact edit size");
assertIncludes(tauriAiImage, "normalize_custom_edit_size", "Rust image bridge validates exact edit size");
assertIncludes(tauriAiImage, "MAX_REFERENCE_IMAGE_URL_CHARS: usize = 18 * 1024 * 1024", "Rust image bridge allows larger 2K reference canvases");
assertIncludes(tauriAiImage, "custom_edit_size_overrides_edit_endpoint_size", "Rust runtime tests cover custom edit size");

console.log("Tauri outpaint adapter verification passed.");
