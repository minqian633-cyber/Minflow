import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Guards the desktop detail-page generation bridge while Web routes remain as browser fallbacks.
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
const detailClientSource = readSource("src/components/workflow/detail-page-runtime-client.ts");
const detailHelpersSource = readSource("src/components/workflow/canvas-operations/detail-page-generation-helpers.ts");
const detailRunnerSource = readSource("src/components/workflow/canvas-operations/use-detail-page-generation-runner.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const tauriMainSource = readSource("src-tauri/src/main.rs");
const tauriDetailPageSource = readSource("src-tauri/src/detail_page.rs");
const generateScreenRouteSource = readSource("src/app/api/generate-screen/route.ts");

assert(
  packageJson.scripts["verify:tauri-detail-page-screen"] === "node scripts/verify-tauri-detail-page-screen-adapter.mjs",
  "verify:tauri-detail-page-screen script is missing."
);

assertIncludes(detailClientSource, "import(\"@tauri-apps/api/core\")", "detail page client dynamic Tauri import");
assertIncludes(detailClientSource, "\"generate_desktop_detail_page_screen\"", "detail page client Tauri command");
assertIncludes(detailClientSource, "\"stitch_desktop_long_image\"", "detail page stitch Tauri command");
assertIncludes(detailClientSource, "fetch(\"/api/generate-screen\"", "detail page client Web route fallback");
assertIncludes(detailClientSource, "fetch(\"/api/workflow/long-image-stitch\"", "detail page stitch Web route fallback");
assertIncludes(detailClientSource, "convertFileSrc", "detail page client converts desktop stitch file paths");
assertIncludes(detailClientSource, "asset://localhost/", "detail page stitch recognizes Tauri asset protocol inputs");
assertIncludes(detailClientSource, "asset.localhost", "detail page stitch recognizes Windows Tauri asset host inputs");
assertIncludes(detailClientSource, "request.imageUrls.map(resolveDesktopLongImageUrl)", "detail page stitch inlines desktop-local image inputs");
assertIncludes(detailClientSource, "reader.readAsDataURL", "detail page stitch converts desktop-local images to data URLs");
assertNotIncludes(detailClientSource, "import { invoke", "detail page client should not use top-level Tauri imports");

assertIncludes(detailHelpersSource, "asset://localhost/", "detail page stitch collects Tauri asset protocol node images");

assertIncludes(detailRunnerSource, "requestDetailPageScreenGeneration", "detail page runner facade call");
assertIncludes(detailRunnerSource, "requestLongImageStitch", "detail page stitch facade call");
assertIncludes(detailRunnerSource, "providerId: imageParams.providerId", "detail page runner forwards selected provider");
assertNotIncludes(detailRunnerSource, "fetch(\"/api/generate-screen\"", "detail page runner must not call Next generate-screen route directly");
assertNotIncludes(
  detailRunnerSource,
  "fetch(\"/api/workflow/long-image-stitch\"",
  "detail page runner must not call Next long-image stitch route directly"
);

assertIncludes(tauriMainSource, "mod detail_page;", "Tauri detail page module registration");
assertIncludes(tauriMainSource, "detail_page::generate_desktop_detail_page_screen", "Tauri detail page command registration");
assertIncludes(tauriMainSource, "detail_page::stitch_desktop_long_image", "Tauri long-image stitch command registration");
assertIncludes(tauriDetailPageSource, "include_str!(\"../../tishici/", "Tauri detail page prompt templates are embedded");
assertIncludes(tauriDetailPageSource, "run_desktop_ai_image_blocking", "Tauri detail page reuses desktop AI image runtime");
assertIncludes(
  tauriDetailPageSource,
  "pub async fn generate_desktop_detail_page_screen",
  "Tauri detail page command implementation"
);
assertIncludes(tauriDetailPageSource, "spawn_blocking", "Tauri detail page commands must not block the Tauri UI thread");
assertIncludes(tauriDetailPageSource, "provider_id: input.provider_id", "Tauri detail page forwards selected provider");
assertIncludes(tauriDetailPageSource, "store_desktop_asset_media_blocking", "Tauri detail stitch stores output in desktop assets");
assertIncludes(tauriDetailPageSource, "MAX_STITCH_OUTPUT_PIXELS", "Tauri detail stitch output guard");
assertIncludes(tauriDetailPageSource, "Hard product lock", "Tauri detail page preserves product-lock guidance");
assertIncludes(tauriDetailPageSource, "MAX_DETAIL_REFERENCE_IMAGES", "Tauri detail page reference guard");

assertIncludes(generateScreenRouteSource, "resolveApiSettingsRuntimeConfig", "Web generate-screen route remains intact");
assertNotIncludes(workflowCanvasSource, "generate_desktop_detail_page_screen", "WorkflowCanvas must not call Tauri detail page commands");

console.log("Tauri detail page screen adapter verification passed.");
