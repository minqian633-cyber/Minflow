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
if (packageJson.scripts?.["verify:tauri-crop-assets"] !== "node scripts/verify-tauri-crop-result-assets.mjs") {
  throw new Error("package.json must expose verify:tauri-crop-assets");
}

const cropExecutor = readText("src/components/workflow/crop/crop-command-executor.ts");
assertIncludes(cropExecutor, "canUseDesktopAssetStorage", "crop executor desktop runtime guard");
assertIncludes(cropExecutor, "storeDesktopAssetMedia", "crop executor desktop media store");
assertIncludes(cropExecutor, "preferBlobUrl: true", "crop executor avoids asset protocol 403s for canvas display");
assertIncludes(cropExecutor, "storeCropImageResult", "crop executor storage bridge");
assertIncludes(cropExecutor, "storage: \"asset-media\"", "crop executor returns asset-media storage");
assertIncludes(cropExecutor, "mediaRef: storedMedia.mediaRef", "crop executor returns mediaRef");
assertIncludes(cropExecutor, "thumbnailRef: storedMedia.mediaRef", "crop executor returns thumbnailRef");
assertIncludes(cropExecutor, "previewRef: storedMedia.mediaRef", "crop executor returns previewRef");
assertIncludes(cropExecutor, "storage: \"indexeddb\"", "crop executor keeps IndexedDB fallback");
assertIncludes(cropExecutor, "storeWorkflowImageBlob", "crop executor keeps old IndexedDB store");
assertIncludes(cropExecutor, "displayUrl: storedCrop.displayUrl", "crop executor passes display URL");
assertIncludes(cropExecutor, "mediaRef: storedCrop.mediaRef", "crop executor passes mediaRef");
assertIncludes(cropExecutor, "storage: storedCrop.storage", "crop executor passes storage kind");

const cropOperation = readText("src/components/workflow/crop/crop-operation.ts");
assertIncludes(cropOperation, "buildCropResultStorageMetadata", "crop operation storage metadata helper");
assertIncludes(cropOperation, "buildCropHistoryMediaFields", "crop operation history media helper");
assertIncludes(cropOperation, "storage: \"asset-media\"", "crop operation writes asset-media metadata");
assertIncludes(cropOperation, "mediaRef: input.mediaRef", "crop operation writes artifact mediaRef");
assertIncludes(cropOperation, "...buildCropHistoryMediaFields(input)", "crop operation writes history media fields");
assertIncludes(cropOperation, "sourceImageArtifactId: input.cropAssetId", "crop operation keeps actual artifact id");

const cropRunner = readText("src/components/workflow/canvas-operations/use-image-crop-runner.ts");
assertIncludes(cropRunner, "executeCropCommand", "crop runner still delegates to crop executor");
assertNotIncludes(cropRunner, "storeDesktopAssetMedia", "crop runner must not own desktop media storage");
assertNotIncludes(cropRunner, "canUseDesktopAssetStorage", "crop runner must not branch on Tauri runtime");

const workflowCanvas = readText("src/components/workflow/WorkflowCanvas.tsx");
assertNotIncludes(workflowCanvas, "storeDesktopAssetMedia", "WorkflowCanvas must not call desktop media storage directly");
assertNotIncludes(workflowCanvas, "canUseDesktopAssetStorage", "WorkflowCanvas must not branch on desktop asset storage");

console.log("Tauri crop result asset verification passed.");
