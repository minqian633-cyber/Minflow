import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }
  return readFileSync(filePath, "utf8");
}

function loadTsModule(relativePath) {
  const source = read(relativePath);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  const sandbox = {
    module: cjsModule,
    exports: cjsModule.exports,
    require,
    console,
  };
  vm.runInNewContext(output, sandbox, { filename: relativePath });
  return cjsModule.exports;
}

function assertIncludes(source, needle, message) {
  assert(source.includes(needle), message);
}

function assertNotIncludes(source, needle, message) {
  assert(!source.includes(needle), message);
}

function assertCropRectInsideFrame(rect, frame, message) {
  assert(rect.x >= 0, `${message}: x should be inside frame`);
  assert(rect.y >= 0, `${message}: y should be inside frame`);
  assert(rect.width > 0, `${message}: width should be positive`);
  assert(rect.height > 0, `${message}: height should be positive`);
  assert(rect.x + rect.width <= frame.width, `${message}: right edge should be inside frame`);
  assert(rect.y + rect.height <= frame.height, `${message}: bottom edge should be inside frame`);
}

const geometry = loadTsModule("src/components/workflow/crop/crop-geometry.ts");
const workflowCanvasSource = read("src/components/workflow/WorkflowCanvas.tsx");
const cropRunnerSource = read("src/components/workflow/canvas-operations/use-image-crop-runner.ts");
const workflowNodeSource = read("src/components/workflow/WorkflowNode.tsx");
const cropOverlaySource = read("src/components/workflow/crop/ImageCropOverlay.tsx");
const cropExportSource = read("src/components/workflow/crop/crop-export.ts");
const cropExecutorSource = read("src/components/workflow/crop/crop-command-executor.ts");
const redrawContextSource = read("src/components/workflow/redraw/redraw-context.tsx");

const presetValues = geometry.CROP_ASPECT_PRESETS.map((preset) => preset.value);
assert.equal(
  JSON.stringify(presetValues),
  JSON.stringify(["original", "1:1", "4:3", "3:4", "16:9", "9:16", "custom"]),
  "crop presets should match the expected UI order"
);

const originalRatio = geometry.getCropPresetRatio("original", { width: 1536, height: 2752 }, { width: 179, height: 320 });
assert(Math.abs(originalRatio - 1536 / 2752) < 0.001, "original preset should use the natural image ratio");

const frame = { width: 240, height: 360 };
const squareRect = geometry.createCenteredCropRect(frame, { width: 1536, height: 2752 }, "1:1");
assert.equal(squareRect.width, squareRect.height, "1:1 preset should create a square crop");
assertCropRectInsideFrame(squareRect, frame, "1:1 crop");

const wideRect = geometry.createCenteredCropRect(frame, { width: 1536, height: 2752 }, "16:9");
assert(Math.abs(wideRect.width / wideRect.height - 16 / 9) < 0.02, "16:9 preset should keep a wide ratio");
assertCropRectInsideFrame(wideRect, frame, "16:9 crop");

const tallRect = geometry.createCenteredCropRect(frame, { width: 1536, height: 2752 }, "9:16");
assert(Math.abs(tallRect.width / tallRect.height - 9 / 16) < 0.02, "9:16 preset should keep a tall ratio");
assertCropRectInsideFrame(tallRect, frame, "9:16 crop");

const movedRect = geometry.moveCropRect(frame, { x: 30, y: 40, width: 100, height: 120 }, { x: 999, y: 999 });
assert.equal(movedRect.x + movedRect.width, frame.width, "move should clamp the right edge");
assert.equal(movedRect.y + movedRect.height, frame.height, "move should clamp the bottom edge");

const resizedRect = geometry.resizeCropRectFromHandle(frame, { x: 30, y: 40, width: 100, height: 120 }, "top-left", { x: 999, y: 999 });
assert(resizedRect.width >= geometry.CROP_MIN_SIZE, "resize should keep the minimum width");
assert(resizedRect.height >= geometry.CROP_MIN_SIZE, "resize should keep the minimum height");
assertCropRectInsideFrame(resizedRect, frame, "resized crop");

const naturalPixelRect = geometry.mapFrameCropRectToNaturalPixels(
  { x: 30, y: 60, width: 150, height: 240 },
  { width: 300, height: 600 },
  { width: 1500, height: 3000 },
  "cover"
);
assert.equal(
  JSON.stringify(naturalPixelRect),
  JSON.stringify({ x: 150, y: 300, width: 750, height: 1200 }),
  "display crop coordinates should map to natural image pixels"
);

assertIncludes(redrawContextSource, '"redraw" | "expand" | "crop"', "edit context should include crop mode");
assertIncludes(redrawContextSource, "startCrop", "edit context should expose startCrop");
assertIncludes(workflowNodeSource, "startCrop(nodeId)", "crop menu should trigger startCrop");
assertIncludes(workflowNodeSource, "ImageCropOverlay", "workflow node should render the crop overlay");
assertIncludes(workflowNodeSource, "NODE_IMAGE_CROP_SUBMIT_EVENT", "workflow node should submit crop events");
assertIncludes(workflowNodeSource, "const IMAGE_FRAME_MIN_RATIO = 9 / 16", "image node preview should allow exact 9:16 display");
assertNotIncludes(workflowNodeSource, "0.58", "image node preview should not clamp 9:16 images wider than their real ratio");
assertIncludes(workflowNodeSource, "getImageFrameRatio(sourceImageWidth, sourceImageHeight, fallbackRatio)", "image node preview should derive saved display height from the natural image ratio");
assertNotIncludes(workflowNodeSource, "displayWidth / displayHeight", "image node preview should not preserve stale saved display ratios");
const canvasFallbackStart = workflowCanvasSource.indexOf("function getFallbackImageNodeSnapSize(params: WorkflowImageParams)");
const canvasFallbackEnd = workflowCanvasSource.indexOf("function getWorkflowNodeSnapInput(node: WorkflowCanvasNode)", canvasFallbackStart);
assert(canvasFallbackStart > 0 && canvasFallbackEnd > canvasFallbackStart, "canvas fallback sizing helper should be present");
const canvasFallbackSource = workflowCanvasSource.slice(canvasFallbackStart, canvasFallbackEnd);
assertIncludes(workflowCanvasSource, "const IMAGE_FRAME_MIN_RATIO = 9 / 16", "canvas fallback sizing should allow exact 9:16 display");
assertIncludes(canvasFallbackSource, "IMAGE_FRAME_MIN_RATIO", "canvas fallback sizing should use the shared 9:16 minimum ratio");
assertIncludes(canvasFallbackSource, "params.sourceImageWidth / params.sourceImageHeight", "canvas fallback sizing should prefer the natural image ratio");
assertIncludes(canvasFallbackSource, "height: Math.round(displayWidth / ratio)", "canvas fallback sizing should correct stale saved display heights");
assertNotIncludes(canvasFallbackSource, "0.58", "canvas fallback sizing should not clamp 9:16 images wider than their real ratio");

assertIncludes(cropOverlaySource, "mapFrameCropRectToNaturalPixels", "crop overlay should calculate natural pixel crop rect");
assertIncludes(cropOverlaySource, "setAspectPreset(\"custom\")", "manual resize should switch the crop ratio to custom");
assertIncludes(cropOverlaySource, "onExit()", "crop overlay should support exit without submitting");
assertIncludes(cropOverlaySource, "Escape", "crop overlay should close with Escape");

assertIncludes(cropExportSource, "canvas.width = sourceWidth", "crop export canvas width should equal source crop pixels");
assertIncludes(cropExportSource, "canvas.height = sourceHeight", "crop export canvas height should equal source crop pixels");
assertIncludes(
  cropExportSource,
  "context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, sourceWidth, sourceHeight)",
  "crop export should use drawImage source rectangle cropping"
);
assertIncludes(cropExportSource, "canvas.toBlob", "crop export should write a Blob");

assertIncludes(
  workflowCanvasSource,
  "const { runImageCrop } = useImageCropRunner({",
  "workflow canvas should wire the image crop runner hook"
);
const cropStart = cropRunnerSource.indexOf("const runImageCrop = useCallback(");
const cropEnd = cropRunnerSource.indexOf("return { runImageCrop };", cropStart);
assert(cropStart > 0 && cropEnd > cropStart, "image crop runner should have an isolated runImageCrop implementation");
const cropWorkflowSource = cropRunnerSource.slice(cropStart, cropEnd);

assertIncludes(cropWorkflowSource, "await executeCropCommand({", "crop workflow should delegate execution to crop executor");
assertIncludes(cropExecutorSource, "exportImageCropToBlob", "crop executor should export through local canvas");
assertIncludes(cropExecutorSource, "storeWorkflowImageBlob", "crop executor should save through workflow asset storage");
assertIncludes(cropWorkflowSource, "createWorkflowNode(\"image\"", "crop workflow should create a new image node");
assertIncludes(cropWorkflowSource, "addEdge(cropEdge", "crop workflow should connect the source and crop nodes");
assertIncludes(cropWorkflowSource, "ensureReferenceForEdge", "crop workflow should sync node references");
assertIncludes(cropWorkflowSource, "applyCanvasStateChange(\"裁剪图片\"", "crop workflow should enter canvas history");
assertIncludes(cropWorkflowSource, "createHistoryItem", "crop workflow should create a history item");
assertIncludes(cropExecutorSource, 'visualOperation: "crop"', "crop result node should record crop metadata");
assertIncludes(cropWorkflowSource, "sourceImageUrl", "crop workflow should read the existing source image URL");
assertIncludes(cropWorkflowSource, "cropPixelRect", "crop workflow should preserve crop pixel metadata");
assertNotIncludes(cropWorkflowSource, 'fetch("/api/ai/outpaint"', "crop workflow must not call the outpaint API");
assertNotIncludes(cropWorkflowSource, 'fetch("/api/ai/image"', "crop workflow must not call the image AI API");
assertNotIncludes(cropWorkflowSource, "runOutpaintProvider", "crop workflow must not call the outpaint provider");
assertNotIncludes(cropWorkflowSource, "runImageRedraw", "crop workflow must not call redraw execution");

const cropSubmitStart = workflowCanvasSource.indexOf("const handleNodeImageCropSubmit = (event: Event) => {");
const cropSubmitEnd = workflowCanvasSource.indexOf("window.addEventListener(NODE_IMAGE_CROP_EXIT_EVENT", cropSubmitStart);
assert(cropSubmitStart > 0 && cropSubmitEnd > cropSubmitStart, "workflow canvas should have an isolated crop submit handler");
const cropSubmitSource = workflowCanvasSource.slice(cropSubmitStart, cropSubmitEnd);
const cropRunIndex = cropSubmitSource.indexOf("void runImageCrop({");
assert(cropRunIndex > 0, "crop submit should call runImageCrop");
assert(
  !cropSubmitSource.slice(0, cropRunIndex).includes("setActiveCropNodeId"),
  "crop submit should not close the crop overlay before the operation completes"
);
assert(
  cropSubmitSource.slice(cropRunIndex).includes("setActiveCropNodeId"),
  "crop submit should close the crop overlay after successful completion"
);

console.log("canvas crop verification passed");
