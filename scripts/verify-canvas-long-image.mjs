import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const repoRoot = process.cwd();
const require = createRequire(import.meta.url);

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) throw new Error(`Missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function loadTsModule(relativePath) {
  const output = ts.transpileModule(read(relativePath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const cjsModule = { exports: {} };
  vm.runInNewContext(output, { module: cjsModule, exports: cjsModule.exports, require, console }, { filename: relativePath });
  return cjsModule.exports;
}

function assertRatio(size, sourceWidth, sourceHeight, message) {
  assert(Math.abs(size.width / size.height - sourceWidth / sourceHeight) < 0.001, message);
}

function assertSize(actual, expected, message) {
  assert.equal(JSON.stringify(actual), JSON.stringify(expected), message);
}

const frameSizing = loadTsModule("src/components/workflow/canvas-core/canvas-image-frame-size.ts");
const workflowNodeSource = read("src/components/workflow/WorkflowNode.tsx");
const snapInputSource = read("src/components/workflow/canvas-core/canvas-node-snap-input.ts");

assertSize(frameSizing.getImageFrameSize(900, 1600), { width: 180, height: 320 }, "9:16 image sizing should stay unchanged");
assertSize(frameSizing.getImageFrameSize(1000, 2000), { width: 160, height: 320 }, "regular tall images should preserve their full ratio");

for (const [height, expected] of [
  [10_000, { width: 260, height: 3467 }],
  [20_000, { width: 260, height: 6933 }],
  [30_000, { width: 260, height: 10_400 }],
]) {
  const size = frameSizing.getImageFrameSize(750, height);
  assertSize(size, expected, `750x${height} should use the expected long-image frame`);
  assertRatio(size, 750, height, `750x${height} should preserve the complete source ratio`);
}

const heightLimited = frameSizing.getImageFrameSize(750, 60_000);
assertSize(heightLimited, { width: 150, height: 12_000 }, "very long images should fit the display-height guard without cropping");
assert.equal(frameSizing.shouldContainTallImage(750, 10_000), true, "long images should render with contain mode");
assert.equal(frameSizing.shouldContainTallImage(900, 1600), false, "9:16 images should keep the normal cover mode");
assert.equal(frameSizing.isLongImageAspect(750, 10_000), true, "long images should use their readable full source");
assert.equal(frameSizing.isLongImageAspect(1000, 2000), false, "regular tall images should keep the lightweight preview source");

const enlarged = frameSizing.constrainImageFrameWidth(500, frameSizing.getImageFrameRatio(750, 10_000));
assertSize(enlarged, { width: 500, height: 6667 }, "long-image resize should preserve its ratio");
assert(enlarged.height <= frameSizing.LONG_IMAGE_MAX_DISPLAY_HEIGHT, "resized long images should respect the display-height guard");

assert(workflowNodeSource.includes('fit === "contain" ? "object-contain object-top"'), "WorkflowNode should render long images without cover cropping");
assert(workflowNodeSource.includes("shouldContainSourceImage"), "WorkflowNode should detect full-height image rendering");
assert(workflowNodeSource.includes('data.kind === "image" && isLongSourceImage ? sourceImageUrl'), "long image nodes should not upscale a tiny thumbnail");
assert(
  workflowNodeSource.includes('className="nowheel h-full w-full overflow-y-auto overflow-x-hidden'),
  "long-image stitch previews should remain scrollable without blocking node dragging"
);
assert(
  !workflowNodeSource.includes('className="nodrag nowheel h-full w-full overflow-y-auto overflow-x-hidden'),
  "long-image stitch previews should not disable node dragging across the image body"
);
assert(snapInputSource.includes('from "./canvas-image-frame-size"'), "canvas snapping should share the image-frame sizing rules");
assert(!snapInputSource.includes("const IMAGE_FRAME_MIN_RATIO"), "canvas snapping should not duplicate image ratio constants");

console.log("Canvas long-image verification passed.");
