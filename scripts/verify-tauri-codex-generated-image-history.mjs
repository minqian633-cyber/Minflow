import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

function readText(path) {
  return readFileSync(join(root, path), "utf-8");
}

function assertIncludes(text, needle, label) {
  if (!text.includes(needle)) {
    throw new Error(`${label}: missing ${needle}`);
  }
}

function assertNotIncludes(text, needle, label) {
  if (text.includes(needle)) {
    throw new Error(`${label}: unexpected ${needle}`);
  }
}

const packageJson = JSON.parse(readText("package.json"));
if (
  packageJson.scripts?.["verify:tauri-codex-history"] !==
  "node scripts/verify-tauri-codex-generated-image-history.mjs"
) {
  throw new Error("package.json must expose verify:tauri-codex-history");
}

const payloadHelper = readText("src/components/workflow/canvas-operations/codex-generated-image-payload-helpers.ts");
assertIncludes(payloadHelper, "historyMedia: CodexGeneratedImageHistoryMediaFields", "Codex payload exposes history media fields");
assertIncludes(payloadHelper, "buildCodexGeneratedImageHistoryMediaFields", "Codex payload owns history media mapping");
assertIncludes(payloadHelper, "historySourceUrl: string", "Codex payload keeps old fallback source URL");
assertIncludes(payloadHelper, "const mediaRef = input.stableImage?.mediaRef", "Codex payload checks stable mediaRef");
assertIncludes(payloadHelper, "url: input.historySourceUrl", "Codex payload keeps data URL fallback");
assertIncludes(payloadHelper, "url: mediaRef", "Codex payload writes mediaRef as history URL");
assertIncludes(payloadHelper, "thumbnailRef", "Codex payload writes thumbnailRef");
assertIncludes(payloadHelper, "previewRef: mediaRef", "Codex payload writes previewRef fallback");
assertIncludes(payloadHelper, "mimeType: input.stableImage.mimeType", "Codex payload carries mimeType");
assertIncludes(payloadHelper, "sizeBytes: input.stableImage.sizeBytes", "Codex payload carries sizeBytes");

const insertActions = readText("src/components/workflow/canvas-operations/use-codex-generated-image-insert-actions.ts");
assertIncludes(insertActions, 'fetch("/api/codex-sidecar/image"', "Codex sidecar image fetch remains in place");
assertIncludes(insertActions, "historyMedia", "Codex insert action consumes history media fields");
assertIncludes(insertActions, "historySourceUrl: loadedImage.dataUrl", "Codex insert action passes old fallback data URL");
assertIncludes(insertActions, "...historyMedia", "Codex history create uses mapped media fields");
assertIncludes(insertActions, "uploadWorkflowStableImageSource", "Codex insert action keeps stable image upload");
assertNotIncludes(insertActions, "url: loadedImage.dataUrl", "Codex history must not directly store data URL");
assertNotIncludes(insertActions, "thumbnailUrl: loadedImage.dataUrl", "Codex history must not directly store thumbnail data URL");
assertNotIncludes(insertActions, "previewUrl: loadedImage.dataUrl", "Codex history must not directly store preview data URL");
assertNotIncludes(insertActions, "storeDesktopAssetMedia", "Codex insert action must not own desktop media storage");
assertNotIncludes(insertActions, "canUseDesktopAssetStorage", "Codex insert action must not branch on desktop runtime");

const workflowCanvas = readText("src/components/workflow/WorkflowCanvas.tsx");
assertNotIncludes(workflowCanvas, "buildCodexGeneratedImageHistoryMediaFields", "WorkflowCanvas must not own Codex history media mapping");
assertNotIncludes(workflowCanvas, "storeDesktopAssetMedia", "WorkflowCanvas must not call desktop media storage directly");

console.log("Tauri Codex generated image history verification passed.");
