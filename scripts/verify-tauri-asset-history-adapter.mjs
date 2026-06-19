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
if (packageJson.scripts?.["verify:tauri-asset-history"] !== "node scripts/verify-tauri-asset-history-adapter.mjs") {
  throw new Error("package.json must expose verify:tauri-asset-history");
}

const assetHistoryService = readText("src/components/workflow/asset-history-service.ts");
assertIncludes(assetHistoryService, "canUseDesktopAssetHistory", "asset-history-service desktop branch");
assertIncludes(assetHistoryService, "desktopAssetService.listAssets(params)", "asset-history-service asset list branch");
assertIncludes(assetHistoryService, "desktopAssetService.uploadAsset(file, category)", "asset-history-service upload branch");
assertIncludes(assetHistoryService, "desktopHistoryService.listHistory(params)", "asset-history-service history list branch");
assertIncludes(assetHistoryService, "desktopHistoryService.saveToAsset(historyId)", "asset-history-service save history branch");

const serviceStart = assetHistoryService.indexOf("export const assetService");
const firstDesktopBranch = assetHistoryService.indexOf("canUseDesktopAssetHistory()", serviceStart);
const firstApiRequest = assetHistoryService.indexOf("apiRequest<", serviceStart);
if (firstDesktopBranch < 0 || firstApiRequest < 0 || firstDesktopBranch > firstApiRequest) {
  throw new Error("asset-history-service should prefer desktop commands before API fallback");
}

const desktopService = readText("src/components/workflow/desktop-asset-history-service.ts");
assertIncludes(desktopService, "read_desktop_asset_history_store", "desktop asset history read command");
assertIncludes(desktopService, "write_desktop_asset_history_store", "desktop asset history write command");
assertIncludes(desktopService, "resolveDesktopStoredMediaRefUrls", "desktop media ref resolver facade");
assertIncludes(desktopService, "preferBlobUrl: true", "desktop asset/history mediaRef display should prefer blob fallback");
assertIncludes(desktopService, "storeDesktopAssetMedia", "desktop media file storage");
assertIncludes(desktopService, "prepareMediaBackedInput", "desktop media input preparation");
assertIncludes(desktopService, "stripDataUrls", "desktop data url stripping");
assertIncludes(desktopService, "mediaRef", "desktop media refs");
assertNotIncludes(desktopService, "localStorage", "desktop service must not use localStorage");
assertNotIncludes(desktopService, '"/api/assets', "desktop service must not call assets API");
assertNotIncludes(desktopService, '"/api/canvases', "desktop service must not call history API");

const desktopStorage = readText("src/components/workflow/desktop-asset-storage.ts");
assertIncludes(desktopStorage, "store_desktop_asset_media", "desktop storage generic media command");
assertIncludes(desktopStorage, "store_desktop_image_source", "desktop storage stable image command");

const rustAssets = readText("src-tauri/src/assets.rs");
assertIncludes(rustAssets, "store_desktop_asset_media", "rust asset media command");
assertIncludes(rustAssets, "read_desktop_asset_history_store", "rust store read command");
assertIncludes(rustAssets, "write_desktop_asset_history_store", "rust store write command");
assertIncludes(rustAssets, "resolve_desktop_media_refs", "rust media ref resolver command");
assertIncludes(rustAssets, "contains_base64_data", "rust data url guard");
assertIncludes(rustAssets, "assets/originals/", "rust asset ref prefix");
assertIncludes(rustAssets, "asset-history", "rust asset history appdata folder");

const main = readText("src-tauri/src/main.rs");
assertIncludes(main, "assets::store_desktop_asset_media", "main command registration");
assertIncludes(main, "assets::read_desktop_asset_history_store", "main command registration");
assertIncludes(main, "assets::write_desktop_asset_history_store", "main command registration");
assertIncludes(main, "assets::resolve_desktop_media_refs", "main command registration");

const workflowCanvas = readText("src/components/workflow/WorkflowCanvas.tsx");
assertNotIncludes(workflowCanvas, "desktop-asset-history-service", "WorkflowCanvas must not own desktop asset history");
assertNotIncludes(workflowCanvas, "read_desktop_asset_history_store", "WorkflowCanvas must not call desktop commands");

console.log("Tauri asset/history desktop adapter boundaries verified.");
