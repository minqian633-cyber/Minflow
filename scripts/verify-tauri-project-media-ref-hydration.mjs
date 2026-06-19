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
if (packageJson.scripts?.["verify:tauri-project-media-ref"] !== "node scripts/verify-tauri-project-media-ref-hydration.mjs") {
  throw new Error("package.json must expose verify:tauri-project-media-ref");
}

const desktopAssetStorage = readText("src/components/workflow/desktop-asset-storage.ts");
assertIncludes(desktopAssetStorage, "resolveDesktopMediaRefUrls", "desktop asset storage resolver export");
assertIncludes(desktopAssetStorage, '"resolve_desktop_media_refs"', "desktop asset storage Rust resolver command");
assertIncludes(desktopAssetStorage, "convertFileSrc", "desktop asset storage WebView URL conversion");
assertIncludes(desktopAssetStorage, '"read_desktop_media_ref"', "desktop asset storage fallback media reader command");
assertIncludes(desktopAssetStorage, "canLoadImageUrl", "desktop asset storage verifies converted media URLs");
assertIncludes(desktopAssetStorage, "canUseDesktopAssetStorage()", "desktop asset storage runtime guard");
assertNotIncludes(desktopAssetStorage, "import { invoke", "desktop asset storage must not use top-level Tauri imports");

const workflowData = readText("src/components/workflow/workflow-data.ts");
assertIncludes(workflowData, "getWorkflowArtifactMediaRef", "workflow data mediaRef reader");
assertIncludes(workflowData, "isWorkflowAssetMediaDisplayUrl", "workflow data Tauri display URL detector");
assertIncludes(workflowData, "shouldStripWorkflowAssetUrlForStorage", "workflow data storage URL sanitizer");
assertIncludes(workflowData, "collectWorkflowArtifactMediaRefs", "workflow data cross-node mediaRef collection");
assertIncludes(workflowData, 'merged.storage = "asset-media"', "workflow data preserves asset-media metadata");
assertIncludes(workflowData, "sanitizeWorkflowDocumentSnapshot", "workflow data sanitizes persisted history snapshots");
assertIncludes(workflowData, "artifactMediaRefs", "workflow data passes mediaRef map through sanitizers");

const hydration = readText("src/components/workflow/canvas-persistence/workflow-document-hydration.ts");
assertIncludes(hydration, "resolveDesktopMediaRefUrls", "hydration uses desktop mediaRef resolver");
assertIncludes(hydration, "trackObjectUrl", "hydration tracks desktop mediaRef fallback object URLs");
assertIncludes(hydration, "preferBlobUrl: true", "hydration avoids asset protocol 403s for restored desktop mediaRefs");
assertIncludes(hydration, "collectWorkflowArtifactsById", "hydration builds artifact lookup");
assertIncludes(hydration, "loadDesktopAsset", "hydration prefers desktop mediaRef assets");
assertIncludes(hydration, "shouldHydrateStoredImageUrl", "hydration detects missing or stripped URLs");
assertIncludes(hydration, "catch", "hydration resolver failures must degrade");
assertIncludes(hydration, "loadWorkflowAssetObjectUrl", "hydration keeps IndexedDB fallback");

const projectStorage = readText("src/components/workflow/project-storage.ts");
assertIncludes(projectStorage, "collectLocalBackupArtifactMediaRefs", "local backup collects mediaRefs");
assertIncludes(projectStorage, "getWorkflowArtifactMediaRef", "local backup reads artifact mediaRefs");
assertIncludes(projectStorage, "shouldStripWorkflowAssetUrlForStorage", "local backup strips volatile display URLs");
assertIncludes(projectStorage, "stripVolatileHistoryForLocalStorage", "local backup keeps history stripped");

const workflowCanvas = readText("src/components/workflow/WorkflowCanvas.tsx");
assertNotIncludes(workflowCanvas, "desktop-asset-storage", "WorkflowCanvas must not import desktop asset storage directly");
assertNotIncludes(workflowCanvas, "resolve_desktop_media_refs", "WorkflowCanvas must not call Tauri media resolver directly");

const rustAssets = readText("src-tauri/src/assets.rs");
assertIncludes(rustAssets, "resolve_desktop_media_refs", "Rust mediaRef resolver command");
assertIncludes(rustAssets, "ALLOWED_MEDIA_REF_PREFIXES", "Rust mediaRef prefix allowlist");
assertIncludes(rustAssets, "media_ref_path", "Rust mediaRef path resolver");

console.log("Tauri project mediaRef hydration verification passed.");
