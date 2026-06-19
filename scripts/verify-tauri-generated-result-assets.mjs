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
if (packageJson.scripts?.["verify:tauri-generated-assets"] !== "node scripts/verify-tauri-generated-result-assets.mjs") {
  throw new Error("package.json must expose verify:tauri-generated-assets");
}

const imageResultAsset = readText("src/components/workflow/image-result-asset.ts");
const desktopAssetStorage = readText("src/components/workflow/desktop-asset-storage.ts");
const tauriMain = readText("src-tauri/src/main.rs");
const tauriAssets = readText("src-tauri/src/assets.rs");
assertIncludes(imageResultAsset, "canUseDesktopAssetStorage", "remote result asset desktop runtime guard");
assertIncludes(imageResultAsset, "storeDesktopAssetMediaFromUrl", "remote result asset desktop URL media store");
assertIncludes(imageResultAsset, "trackObjectUrl: input.trackAssetObjectUrl", "remote result asset tracks desktop fallback object URLs");
assertIncludes(imageResultAsset, "preferBlobUrl: true", "remote result asset avoids asset protocol 403s for canvas display");
assertNotIncludes(imageResultAsset, "storeDesktopAssetMedia(", "remote result asset must not serialize Blob bytes through JS IPC");
assertNotIncludes(imageResultAsset, "Array.from(new Uint8Array", "remote result asset must not expand generated images into JS arrays");
assertNotIncludes(imageResultAsset, "fetch(input.imageUrl)", "remote result asset must let Rust fetch/decode desktop generated images");
assertIncludes(imageResultAsset, "storage: \"asset-media\"", "remote result asset returns asset-media storage");
assertIncludes(imageResultAsset, "mediaRef: storedMedia.mediaRef", "remote result asset returns mediaRef");
assertIncludes(imageResultAsset, "thumbnailRef: storedMedia.mediaRef", "remote result asset returns thumbnailRef");
assertIncludes(imageResultAsset, "previewRef: storedMedia.mediaRef", "remote result asset returns previewRef");
assertIncludes(imageResultAsset, "storage: \"indexeddb\"", "remote result asset keeps IndexedDB fallback");
assertIncludes(imageResultAsset, "storage: \"url\"", "remote result asset keeps URL fallback");
assertIncludes(desktopAssetStorage, "\"store_desktop_asset_media_from_url\"", "desktop asset storage URL command");
assertIncludes(tauriMain, "assets::store_desktop_asset_media_from_url", "Tauri main registers URL media command");
assertIncludes(tauriAssets, "StoreDesktopImageUrlInput", "Tauri assets URL input");
assertIncludes(tauriAssets, "parse_data_image_url", "Tauri assets decodes generated data URLs");
assertIncludes(tauriAssets, "fetch_remote_image_url", "Tauri assets can fetch remote generated image URLs");

const generationExecutor = readText("src/components/workflow/generation/image-generation-command-executor.ts");
const outpaintExecutor = readText("src/components/workflow/expand/outpaint-command-executor.ts");
const redrawExecutor = readText("src/components/workflow/redraw/redraw-command-executor.ts");
for (const [label, source] of [
  ["generation executor", generationExecutor],
  ["outpaint executor", outpaintExecutor],
  ["redraw executor", redrawExecutor],
]) {
  assertIncludes(source, "mediaRef: preparedAsset.mediaRef", `${label} passes mediaRef`);
  assertIncludes(source, "thumbnailRef: preparedAsset.thumbnailRef", `${label} passes thumbnailRef`);
  assertIncludes(source, "previewRef: preparedAsset.previewRef", `${label} passes previewRef`);
  assertIncludes(source, "mimeType: preparedAsset.mimeType", `${label} passes mimeType`);
  assertIncludes(source, "sizeBytes: preparedAsset.sizeBytes", `${label} passes sizeBytes`);
  assertIncludes(source, "storage: preparedAsset.storage", `${label} passes storage kind`);
}

const generationOperation = readText("src/components/workflow/generation/image-generation-operation.ts");
assertIncludes(generationOperation, "buildImageResultStorageMetadata", "generation operation storage metadata helper");
assertIncludes(generationOperation, "buildImageResultHistoryMediaFields", "generation operation history media helper");
assertIncludes(generationOperation, "storage: \"asset-media\"", "generation operation writes asset-media metadata");
assertIncludes(generationOperation, "mediaRef: result.mediaRef", "generation operation writes artifact mediaRef");
assertIncludes(generationOperation, "imageArtifactId: result.imageArtifactId ||", "generation operation normalizes actual artifact ids");
assertIncludes(generationOperation, "...historyMediaFields", "generation operation writes history media fields");
assertIncludes(generationOperation, "sourceImageArtifactId: primaryArtifactId", "generation operation stores actual artifact id");

const outpaintOperation = readText("src/components/workflow/expand/outpaint-operation.ts");
assertIncludes(outpaintOperation, "buildOutpaintResultStorageMetadata", "outpaint operation storage metadata helper");
assertIncludes(outpaintOperation, "buildOutpaintResultHistoryMediaFields", "outpaint operation history media helper");
assertIncludes(outpaintOperation, "storage: \"asset-media\"", "outpaint operation writes asset-media metadata");
assertIncludes(outpaintOperation, "mediaRef: result.mediaRef", "outpaint operation writes artifact mediaRef");
assertIncludes(outpaintOperation, "...buildOutpaintResultHistoryMediaFields(generatedImage)", "outpaint operation writes history media fields");
assertIncludes(outpaintOperation, "sourceImageArtifactId: artifact.id", "outpaint operation stores actual artifact id");

const redrawOperation = readText("src/components/workflow/redraw/redraw-operation.ts");
assertIncludes(redrawOperation, "buildRedrawResultStorageMetadata", "redraw operation storage metadata helper");
assertIncludes(redrawOperation, "buildRedrawResultHistoryMediaFields", "redraw operation history media helper");
assertIncludes(redrawOperation, "storage: \"asset-media\"", "redraw operation writes asset-media metadata");
assertIncludes(redrawOperation, "mediaRef: result.mediaRef", "redraw operation writes artifact mediaRef");
assertIncludes(redrawOperation, "...historyMediaFields", "redraw operation writes history media fields");
assertIncludes(redrawOperation, "sourceImageArtifactId: firstGeneratedResult.artifact.id", "redraw operation stores actual artifact id");

const codexApiHelper = readText("src/components/workflow/canvas-operations/codex-api-image-payload-helpers.ts");
assertIncludes(codexApiHelper, "...(artifact.metadata ?? {})", "Codex API helper preserves generated artifact metadata");
assertIncludes(codexApiHelper, "...entry.patch", "Codex API helper preserves history patch media fields");
assertIncludes(codexApiHelper, "...entry.createPayload", "Codex API helper preserves history create media fields");

const workflowCanvas = readText("src/components/workflow/WorkflowCanvas.tsx");
assertNotIncludes(workflowCanvas, "storeDesktopAssetMedia", "WorkflowCanvas must not call desktop media storage directly");
assertNotIncludes(workflowCanvas, "resolve_desktop_media_refs", "WorkflowCanvas must not call Tauri media resolver directly");

console.log("Tauri generated result asset verification passed.");
