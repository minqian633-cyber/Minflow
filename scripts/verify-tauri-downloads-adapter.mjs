import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Guards the desktop download bridge so Tauri builds do not call missing Next.js download routes.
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

function assertBefore(source, first, second, label) {
  const firstIndex = source.indexOf(first);
  const secondIndex = source.indexOf(second);
  assert(firstIndex >= 0, `${label} first marker is missing: ${first}`);
  assert(secondIndex >= 0, `${label} second marker is missing: ${second}`);
  assert(firstIndex < secondIndex, `${label} should put ${first} before ${second}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const desktopAssetStorageSource = readSource("src/components/workflow/desktop-asset-storage.ts");
const nodeImageActionsSource = readSource("src/components/workflow/canvas-operations/use-node-image-actions.ts");
const workflowModalsSource = readSource("src/components/workflow/WorkflowModals.tsx");
const assetHistoryActionsSource = readSource("src/components/workflow/canvas-panels/use-asset-history-actions.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const tauriMainSource = readSource("src-tauri/src/main.rs");
const tauriAssetsSource = readSource("src-tauri/src/assets.rs");

assert(
  packageJson.scripts["verify:tauri-downloads"] === "node scripts/verify-tauri-downloads-adapter.mjs",
  "verify:tauri-downloads script is missing."
);

assertIncludes(desktopAssetStorageSource, "saveDesktopMediaToDownloads", "desktop download byte/mediaRef helper");
assertIncludes(desktopAssetStorageSource, "saveDesktopImageToDownloads", "desktop image download helper");
assertIncludes(desktopAssetStorageSource, "\"save_desktop_media_to_downloads\"", "desktop download Tauri command invoke");
assertIncludes(desktopAssetStorageSource, "Array.from(new Uint8Array", "desktop download sends Blob bytes");
assertNotIncludes(desktopAssetStorageSource, "import { invoke", "desktop download helper should not use top-level Tauri imports");

assertIncludes(nodeImageActionsSource, "saveDesktopMediaToDownloads", "node image download desktop helper");
assertBefore(
  nodeImageActionsSource,
  "if (canUseDesktopAssetStorage())",
  "fetch(\"/api/workflow/node-image-download\"",
  "node image download desktop branch"
);

assertIncludes(workflowModalsSource, "saveDesktopImageToDownloads", "asset/history preview desktop helper");
assertBefore(
  workflowModalsSource,
  "mediaRef: asset.mediaRef",
  "fetch(`/api/assets/${encodeURIComponent(asset.id)}/download`",
  "asset preview download desktop branch"
);
assertBefore(
  workflowModalsSource,
  "mediaRef: item.mediaRef",
  "fetch(`/api/history/${encodeURIComponent(item.id)}/download`",
  "history preview download desktop branch"
);

assertIncludes(assetHistoryActionsSource, "saveDesktopImageToDownloads", "history batch download desktop helper");
assertBefore(
  assetHistoryActionsSource,
  "if (canUseDesktopAssetStorage())",
  "document.createElement(\"a\")",
  "history batch download desktop branch"
);

assertIncludes(tauriMainSource, "assets::save_desktop_media_to_downloads", "Tauri download command registration");
assertIncludes(tauriAssetsSource, "SaveDesktopMediaToDownloadsInput", "Tauri download command input");
assertIncludes(tauriAssetsSource, "DesktopDownloadResult", "Tauri download command result");
assertIncludes(tauriAssetsSource, "save_desktop_media_to_downloads", "Tauri download command");
assertIncludes(tauriAssetsSource, "DOWNLOADS_DIR_NAME", "Tauri download directory guard");
assertIncludes(tauriAssetsSource, "normalize_download_image_mime_type", "Tauri download image guard");

assertIncludes(nodeImageActionsSource, "fetch(\"/api/workflow/node-image-download\"", "web node image download route remains");
assertIncludes(workflowModalsSource, "fetch(`/api/assets/${encodeURIComponent(asset.id)}/download`", "web asset download route remains");
assertIncludes(workflowModalsSource, "fetch(`/api/history/${encodeURIComponent(item.id)}/download`", "web history download route remains");
assertNotIncludes(workflowCanvasSource, "saveDesktopMediaToDownloads", "WorkflowCanvas must not own desktop download calls");
assertNotIncludes(workflowCanvasSource, "save_desktop_media_to_downloads", "WorkflowCanvas must not call Tauri download commands");

console.log("Tauri downloads adapter verification passed.");
