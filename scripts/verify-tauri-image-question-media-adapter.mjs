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
const desktopMedia = readSource("src/lib/workflow-agent/desktop-image-question-media.ts");
const imageQuestionPlanner = readSource("src/lib/workflow-agent/image-question-planner.ts");
const rustAssets = readSource("src-tauri/src/assets.rs");
const tauriMain = readSource("src-tauri/src/main.rs");

assert(
  packageJson.scripts?.["verify:tauri-image-question-media"] ===
    "node scripts/verify-tauri-image-question-media-adapter.mjs",
  "package.json must expose verify:tauri-image-question-media"
);

assertIncludes(desktopMedia, "canUseDesktopImageQuestionMedia", "desktop image question runtime guard");
assertIncludes(desktopMedia, "read_desktop_media_ref", "desktop image question read command");
assertIncludes(desktopMedia, "Uint8Array", "desktop image question byte normalization");
assertNotIncludes(desktopMedia, 'fetch("/api/asset-media', "desktop media reader must not call Next asset media API");
assertNotIncludes(desktopMedia, 'fetch("/api/history-media', "desktop media reader must not call Next history media API");

assertIncludes(imageQuestionPlanner, "loadDesktopImageQuestionMedia", "image question planner loads desktop media bridge");
assertIncludes(imageQuestionPlanner, "mediaRefFromImageQuestionPathname", "image question planner maps API path to mediaRef");
assertIncludes(imageQuestionPlanner, "readDesktopImageQuestionMedia(pathname, image.imageUrlKind)", "image question planner reads desktop media first");
assertIncludes(imageQuestionPlanner, '"/api/asset-media"', "image question planner maps asset media URLs");
assertIncludes(imageQuestionPlanner, '"/api/history-media"', "image question planner maps history media URLs");

assertIncludes(rustAssets, "MAX_DESKTOP_MEDIA_REF_READ_BYTES", "Rust media ref read byte limit");
assertIncludes(rustAssets, "pub struct ReadDesktopMediaRefInput", "Rust media ref read input");
assertIncludes(rustAssets, "pub struct DesktopMediaRefFile", "Rust media ref read output");
assertIncludes(rustAssets, "pub fn read_desktop_media_ref", "Rust media ref read command");
assertIncludes(rustAssets, "image_mime_for_path", "Rust media ref read only supports image MIME");
assertIncludes(tauriMain, "assets::read_desktop_media_ref", "Tauri main registers media ref read command");

console.log("Tauri image question media adapter verification passed.");
