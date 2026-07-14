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
const tauriConfig = JSON.parse(readSource("src-tauri/tauri.conf.json"));
const cargoToml = readSource("src-tauri/Cargo.toml");
const canvasImageInputSource = readSource("src/components/workflow/canvas-interactions/canvas-image-input-helpers.ts");
const workflowImageSource = readSource("src/components/workflow/workflow-image-source.ts");
const desktopAssetStorageSource = readSource("src/components/workflow/desktop-asset-storage.ts");
const tauriMainSource = readSource("src-tauri/src/main.rs");
const tauriStorageSource = readSource("src-tauri/src/storage.rs");
const tauriAssetsSource = readSource("src-tauri/src/assets.rs");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");

assert(
  packageJson.scripts["verify:tauri-asset-storage"] === "node scripts/verify-tauri-asset-storage-adapter.mjs",
  "verify:tauri-asset-storage script is missing."
);

assertIncludes(canvasImageInputSource, "canUseDesktopAssetStorage", "canvas image input desktop runtime guard");
assertIncludes(canvasImageInputSource, "storeDesktopWorkflowImageSource", "canvas image input desktop store call");
assertIncludes(canvasImageInputSource, "prepareDesktopWorkflowImageSourceBlob", "canvas image input desktop large image preparation");
assertIncludes(canvasImageInputSource, "DESKTOP_IMAGE_SOURCE_COMPRESSION_TRIGGER_BYTES", "desktop large image compression trigger");
assertIncludes(canvasImageInputSource, "DESKTOP_IMAGE_SOURCE_TARGET_BYTES", "desktop large image compression target");
assertIncludes(canvasImageInputSource, "createImageBitmap", "desktop large image compression should decode in the browser before Tauri IPC");
assertIncludes(canvasImageInputSource, "canvas.toBlob", "desktop large image compression should use canvas encoding before storage");
assertIncludes(canvasImageInputSource, "fetch(\"/api/workflow/stable-image-source\"", "web stable image source API fallback");
assert(
  canvasImageInputSource.indexOf("if (canUseDesktopAssetStorage())") <
    canvasImageInputSource.indexOf("fetch(\"/api/workflow/stable-image-source\""),
  "Desktop image source branch must run before the web API fallback."
);
const desktopImageInputBranchStart = canvasImageInputSource.indexOf("if (canUseDesktopAssetStorage())");
const desktopImageInputBranchEnd = canvasImageInputSource.indexOf("fetch(\"/api/workflow/stable-image-source\"", desktopImageInputBranchStart);
const desktopImageInputBranch = canvasImageInputSource.slice(desktopImageInputBranchStart, desktopImageInputBranchEnd);
assert(
  desktopImageInputBranch.indexOf("prepareDesktopWorkflowImageSourceBlob") <
    desktopImageInputBranch.indexOf("storeDesktopWorkflowImageSource"),
  "Desktop image source should be prepared before calling Tauri storage."
);

assertIncludes(workflowImageSource, "canUseDesktopAssetStorage", "stable image source desktop runtime guard");
assertIncludes(workflowImageSource, "storeDesktopWorkflowImageSource", "stable image source desktop store call");
assertIncludes(workflowImageSource, "fetch(STABLE_IMAGE_SOURCE_UPLOAD_ENDPOINT", "stable image source Web API fallback");
assert(
  workflowImageSource.indexOf("if (canUseDesktopAssetStorage())") <
    workflowImageSource.indexOf("fetch(STABLE_IMAGE_SOURCE_UPLOAD_ENDPOINT"),
  "Desktop stable source branch must run before the Web API fallback."
);

assertIncludes(desktopAssetStorageSource, "import(\"@tauri-apps/api/core\")", "desktop asset storage dynamic Tauri import");
assertIncludes(desktopAssetStorageSource, "convertFileSrc", "desktop asset storage converts file paths");
assertIncludes(desktopAssetStorageSource, "createDesktopDisplayUrl", "desktop asset storage display URL resolver");
assertIncludes(desktopAssetStorageSource, "resolveDesktopAssetDisplayUrl", "desktop asset storage shared display URL export");
assertIncludes(desktopAssetStorageSource, "preferBlobUrl", "desktop asset storage supports warning-free blob-first display URLs");
assertIncludes(desktopAssetStorageSource, "canLoadImageUrl", "desktop asset storage verifies converted image URLs");
assertIncludes(desktopAssetStorageSource, "\"read_desktop_media_ref\"", "desktop asset storage blob fallback command");
assertIncludes(desktopAssetStorageSource, "trackObjectUrl", "desktop asset storage tracks fallback object URLs");
assertIncludes(desktopAssetStorageSource, "\"store_desktop_image_source\"", "desktop asset storage invoke command");
assertIncludes(desktopAssetStorageSource, "Array.from(new Uint8Array", "desktop asset storage sends bytes");
assertIncludes(desktopAssetStorageSource, "storeDesktopAssetMediaFromUrl", "desktop generated result URL storage helper");
assertIncludes(desktopAssetStorageSource, "\"store_desktop_asset_media_from_url\"", "desktop generated result URL command");
assertNotIncludes(
  desktopAssetStorageSource,
  "import { invoke",
  "desktop asset storage should not use top-level Tauri imports"
);

assertIncludes(tauriMainSource, "mod assets;", "Tauri assets module registration");
assertIncludes(tauriMainSource, "assets::store_desktop_image_source", "Tauri asset command registration");
assertIncludes(tauriMainSource, "assets::store_desktop_asset_media_from_url", "Tauri asset URL command registration");
assertIncludes(tauriStorageSource, "ASSETS_DIR_NAME", "Tauri storage asset directory constant");
assertIncludes(tauriAssetsSource, "MAX_DESKTOP_IMAGE_SOURCE_BYTES", "Tauri asset upload size guard");
assertIncludes(tauriAssetsSource, "pub async fn store_desktop_image_source", "Tauri asset store command");
assertIncludes(
  tauriAssetsSource,
  "pub async fn store_desktop_asset_media_from_url",
  "Tauri asset URL store command"
);
assertIncludes(tauriAssetsSource, "store_desktop_asset_media_from_url_blocking", "Tauri asset URL keeps a blocking inner runtime");
assertIncludes(tauriAssetsSource, "spawn_blocking", "Tauri asset commands must not block the Tauri UI thread");
assertIncludes(tauriAssetsSource, "parse_data_image_url", "Tauri asset URL command decodes data URLs");
assertIncludes(tauriAssetsSource, "assets/originals", "Tauri asset mediaRef shape");
assertIncludes(tauriAssetsSource, "fnv1a_64", "Tauri asset stable file name hash");
assertIncludes(tauriAssetsSource, "file_path", "Tauri asset command returns file path for convertFileSrc");

assert(tauriConfig.app.security.assetProtocol?.enable === true, "Tauri asset protocol must be enabled.");
assertIncludes(cargoToml, 'features = ["protocol-asset"]', "Tauri protocol asset Cargo feature");
assert(
  Array.isArray(tauriConfig.app.security.assetProtocol.scope) &&
    tauriConfig.app.security.assetProtocol.scope.some((entry) => entry.includes("MinflowTauriSpike")),
  "Tauri asset protocol scope must include the desktop data root."
);

assertNotIncludes(workflowCanvasSource, "desktop-asset-storage", "WorkflowCanvas must not import desktop asset storage directly");
assertNotIncludes(workflowCanvasSource, "store_desktop_image_source", "WorkflowCanvas must not call Tauri asset commands directly");

console.log("Tauri asset storage adapter verification passed.");
