import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Guards the desktop detail-page screen bridge while the long-image stitch route remains a separate phase.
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
assertIncludes(detailClientSource, "fetch(\"/api/generate-screen\"", "detail page client Web route fallback");
assertNotIncludes(detailClientSource, "import { invoke", "detail page client should not use top-level Tauri imports");

assertIncludes(detailRunnerSource, "requestDetailPageScreenGeneration", "detail page runner facade call");
assertIncludes(detailRunnerSource, "providerId: imageParams.providerId", "detail page runner forwards selected provider");
assertNotIncludes(detailRunnerSource, "fetch(\"/api/generate-screen\"", "detail page runner must not call Next generate-screen route directly");
assertIncludes(
  detailRunnerSource,
  "fetch(\"/api/workflow/long-image-stitch\"",
  "long-image stitch route remains for the next dedicated phase"
);

assertIncludes(tauriMainSource, "mod detail_page;", "Tauri detail page module registration");
assertIncludes(tauriMainSource, "detail_page::generate_desktop_detail_page_screen", "Tauri detail page command registration");
assertIncludes(tauriDetailPageSource, "include_str!(\"../../tishici/", "Tauri detail page prompt templates are embedded");
assertIncludes(tauriDetailPageSource, "run_desktop_ai_image", "Tauri detail page reuses desktop AI image runtime");
assertIncludes(tauriDetailPageSource, "provider_id: input.provider_id", "Tauri detail page forwards selected provider");
assertIncludes(tauriDetailPageSource, "Hard product lock", "Tauri detail page preserves product-lock guidance");
assertIncludes(tauriDetailPageSource, "MAX_DETAIL_REFERENCE_IMAGES", "Tauri detail page reference guard");

assertIncludes(generateScreenRouteSource, "resolveApiSettingsRuntimeConfig", "Web generate-screen route remains intact");
assertNotIncludes(workflowCanvasSource, "generate_desktop_detail_page_screen", "WorkflowCanvas must not call Tauri detail page commands");

console.log("Tauri detail page screen adapter verification passed.");
