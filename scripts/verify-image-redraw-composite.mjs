import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import sharp from "sharp";
import ts from "typescript";

const repoRoot = process.cwd();
const sourcePath = path.join(repoRoot, "src/lib/ai/image-composite.ts");
const routePath = path.join(repoRoot, "src/app/api/ai/image/route.ts");
const workflowCanvasPath = path.join(repoRoot, "src/components/workflow/WorkflowCanvas.tsx");
const verifyTempDir = path.join(repoRoot, ".codex-runlogs/verify");
const compiledPath = path.join(verifyTempDir, "image-composite.cjs");
const require = createRequire(import.meta.url);

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function compileCompositeModule() {
  if (!existsSync(sourcePath)) {
    throw new Error("Missing image-composite.ts");
  }

  mkdirSync(verifyTempDir, { recursive: true });
  const source = readFileSync(sourcePath, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
    fileName: sourcePath,
  }).outputText;
  writeFileSync(compiledPath, output, "utf8");
  delete require.cache[compiledPath];
  return require(compiledPath);
}

function rgbaBuffer(width, height, color) {
  const buffer = Buffer.alloc(width * height * 4);
  for (let index = 0; index < buffer.length; index += 4) {
    buffer[index] = color[0];
    buffer[index + 1] = color[1];
    buffer[index + 2] = color[2];
    buffer[index + 3] = color[3];
  }
  return buffer;
}

async function pngFromRgba(width, height, color) {
  return sharp(rgbaBuffer(width, height, color), {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();
}

async function pngFromRaw(width, height, buffer) {
  return sharp(buffer, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();
}

async function readPixel(buffer, x, y) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const index = (y * info.width + x) * 4;
  return [data[index], data[index + 1], data[index + 2], data[index + 3]];
}

function samePixel(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

async function testTransparentMaskHardComposite(composeInpaintResult) {
  const original = await pngFromRgba(4, 4, [255, 0, 0, 255]);
  const edited = await pngFromRgba(4, 4, [0, 0, 255, 255]);
  const maskRaw = rgbaBuffer(4, 4, [0, 0, 0, 255]);
  const editableIndex = (1 * 4 + 1) * 4;
  maskRaw[editableIndex + 3] = 0;
  const mask = await pngFromRaw(4, 4, maskRaw);

  const result = await composeInpaintResult({
    originalImageBuffer: original,
    editedImageBuffer: edited,
    maskImageBuffer: mask,
    maskSemantics: "transparent_is_editable",
    featherRadius: 0,
  });

  assert(result.mimeType === "image/png", "composite should output png");
  assert(result.metadata.composeMode === "pixel_locked", "metadata should mark pixel lock");
  assert(result.metadata.savedImageKind === "composite", "metadata should record composite as saved image");
  assert(result.metadata.featherRadius === 0, "metadata should keep explicit feather radius");
  assert(result.metadata.matteChannelsBeforeBlur === 1, "matte should start as one channel");
  assert(result.metadata.matteChannelsAfterBlur === 1, "hard matte should stay one channel");
  assert(result.metadata.matteChannelsForComposite === 1, "composite should read one matte channel");
  assert(result.metadata.lockedOutsideDiffMax === 0, "hard composite should preserve all outside pixels");
  assert(result.metadata.lockedOutsideDiffPixelCount === 0, "hard composite should report no outside pixel changes");
  assert(result.metadata.compositeAddedTextureRisk === false, "hard composite should not flag texture risk");
  assert(samePixel(await readPixel(result.buffer, 0, 0), [255, 0, 0, 255]), "mask outside should use original pixels");
  assert(samePixel(await readPixel(result.buffer, 1, 1), [0, 0, 255, 255]), "mask inside should use edited pixels");
}

async function testFeatheredComposite(composeInpaintResult) {
  const original = await pngFromRgba(9, 9, [0, 0, 0, 255]);
  const edited = await pngFromRgba(9, 9, [255, 255, 255, 255]);
  const maskRaw = rgbaBuffer(9, 9, [0, 0, 0, 255]);
  for (let y = 3; y <= 5; y += 1) {
    for (let x = 3; x <= 5; x += 1) {
      const editableIndex = (y * 9 + x) * 4;
      maskRaw[editableIndex + 3] = 0;
    }
  }
  const mask = await pngFromRaw(9, 9, maskRaw);

  const result = await composeInpaintResult({
    originalImageBuffer: original,
    editedImageBuffer: edited,
    maskImageBuffer: mask,
    maskSemantics: "transparent_is_editable",
    featherRadius: 2,
  });

  const outsidePixel = await readPixel(result.buffer, 2, 4);
  const oppositeOutsidePixel = await readPixel(result.buffer, 6, 4);
  const topOutsidePixel = await readPixel(result.buffer, 4, 2);
  const bottomOutsidePixel = await readPixel(result.buffer, 4, 6);
  const insideEdgePixel = await readPixel(result.buffer, 3, 4);
  const centerPixel = await readPixel(result.buffer, 4, 4);
  assert(result.metadata.featherMode === "inside_only", "feather should stay inside the user mask");
  assert(result.metadata.matteChannelsBeforeBlur === 1, "feather matte should start as one channel");
  assert(result.metadata.matteChannelsAfterBlur === 1, "feather matte should be converted back to one channel");
  assert(result.metadata.matteChannelsForComposite === 1, "feather composite should read one matte channel");
  assert(result.metadata.lockedOutsideDiffMax === 0, "inner feather should preserve outside pixels");
  assert(result.metadata.lockedOutsideDiffPixelCount === 0, "inner feather should report no outside pixel changes");
  assert(result.metadata.compositeAddedTextureRisk === false, "inner feather should not flag texture risk");
  assert(samePixel(outsidePixel, [0, 0, 0, 255]), "left mask outside should stay original");
  assert(samePixel(oppositeOutsidePixel, [0, 0, 0, 255]), "right mask outside should stay original");
  assert(samePixel(topOutsidePixel, [0, 0, 0, 255]), "top mask outside should stay original");
  assert(samePixel(bottomOutsidePixel, [0, 0, 0, 255]), "bottom mask outside should stay original");
  assert(insideEdgePixel[0] > 0 && insideEdgePixel[0] < 255, "inner feather should blend inside-edge pixels");
  assert(centerPixel[0] > insideEdgePixel[0], "feather center should stay stronger than inside edge");
}

async function testMaskSemanticsSingleChannel(composeInpaintResult) {
  const cases = [
    {
      semantics: "transparent_is_editable",
      editable: [0, 0, 0, 0],
      locked: [0, 0, 0, 255],
    },
    {
      semantics: "white_is_editable",
      editable: [255, 255, 255, 255],
      locked: [0, 0, 0, 255],
    },
    {
      semantics: "black_is_editable",
      editable: [0, 0, 0, 255],
      locked: [255, 255, 255, 255],
    },
  ];

  for (const testCase of cases) {
    const original = await pngFromRgba(5, 5, [40, 50, 60, 255]);
    const edited = await pngFromRgba(5, 5, [200, 210, 220, 255]);
    const maskRaw = rgbaBuffer(5, 5, testCase.locked);
    const editableIndex = (2 * 5 + 2) * 4;
    maskRaw[editableIndex] = testCase.editable[0];
    maskRaw[editableIndex + 1] = testCase.editable[1];
    maskRaw[editableIndex + 2] = testCase.editable[2];
    maskRaw[editableIndex + 3] = testCase.editable[3];
    const mask = await pngFromRaw(5, 5, maskRaw);
    const result = await composeInpaintResult({
      originalImageBuffer: original,
      editedImageBuffer: edited,
      maskImageBuffer: mask,
      maskSemantics: testCase.semantics,
      featherRadius: 1,
    });

    assert(result.metadata.matteChannelsBeforeBlur === 1, `${testCase.semantics} matte should start as one channel`);
    assert(result.metadata.matteChannelsAfterBlur === 1, `${testCase.semantics} matte should stay one channel after blur`);
    assert(result.metadata.matteChannelsForComposite === 1, `${testCase.semantics} composite matte should be one channel`);
    assert(result.metadata.lockedOutsideDiffMax === 0, `${testCase.semantics} should preserve outside pixels`);
    assert(result.metadata.lockedOutsideDiffPixelCount === 0, `${testCase.semantics} should report no outside pixel changes`);
  }
}

async function testHorizontalStripeRegression(composeInpaintResult) {
  const width = 32;
  const height = 16;
  const originalRaw = Buffer.alloc(width * height * 4);
  const editedRaw = Buffer.alloc(width * height * 4);
  const maskRaw = rgbaBuffer(width, height, [0, 0, 0, 255]);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      originalRaw[index] = x % 2 === 0 ? 20 : 80;
      originalRaw[index + 1] = y % 2 === 0 ? 30 : 90;
      originalRaw[index + 2] = 120;
      originalRaw[index + 3] = 255;

      editedRaw[index] = 230;
      editedRaw[index + 1] = x % 2 === 0 ? 180 : 40;
      editedRaw[index + 2] = y % 2 === 0 ? 30 : 210;
      editedRaw[index + 3] = 255;

      if (x >= 10 && x < 22 && y >= 4 && y < 12) {
        maskRaw[index + 3] = 0;
      }
    }
  }

  const original = await pngFromRaw(width, height, originalRaw);
  const edited = await pngFromRaw(width, height, editedRaw);
  const mask = await pngFromRaw(width, height, maskRaw);
  const result = await composeInpaintResult({
    originalImageBuffer: original,
    editedImageBuffer: edited,
    maskImageBuffer: mask,
    maskSemantics: "transparent_is_editable",
    featherRadius: 3,
  });
  const { data } = await sharp(result.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x >= 10 && x < 22 && y >= 4 && y < 12) continue;
      const index = (y * width + x) * 4;
      assert(data[index] === originalRaw[index], `outside red channel changed at ${x},${y}`);
      assert(data[index + 1] === originalRaw[index + 1], `outside green channel changed at ${x},${y}`);
      assert(data[index + 2] === originalRaw[index + 2], `outside blue channel changed at ${x},${y}`);
      assert(data[index + 3] === originalRaw[index + 3], `outside alpha channel changed at ${x},${y}`);
    }
  }
  assert(result.metadata.lockedOutsideDiffMax === 0, "stripe regression should preserve outside pixels");
  assert(result.metadata.lockedOutsideDiffPixelCount === 0, "stripe regression should report zero outside diff pixels");
}

async function testMaskSizeMismatch(composeInpaintResult) {
  const original = await pngFromRgba(4, 4, [255, 0, 0, 255]);
  const edited = await pngFromRgba(4, 4, [0, 0, 255, 255]);
  const mask = await pngFromRgba(2, 2, [0, 0, 0, 0]);
  let failed = false;

  try {
    await composeInpaintResult({
      originalImageBuffer: original,
      editedImageBuffer: edited,
      maskImageBuffer: mask,
      maskSemantics: "transparent_is_editable",
      featherRadius: 0,
    });
  } catch (error) {
    failed = true;
    assert(error.code === "mask_size_mismatch", "mask mismatch should use a stable error code");
  }

  assert(failed, "mask size mismatch should fail");
}

async function testEditedResize(composeInpaintResult) {
  const original = await pngFromRgba(4, 4, [255, 0, 0, 255]);
  const edited = await pngFromRgba(2, 2, [0, 255, 0, 255]);
  const mask = await pngFromRgba(4, 4, [0, 0, 0, 0]);

  const result = await composeInpaintResult({
    originalImageBuffer: original,
    editedImageBuffer: edited,
    maskImageBuffer: mask,
    maskSemantics: "transparent_is_editable",
    featherRadius: 0,
  });

  assert(result.metadata.editedResizedForComposite === true, "edited resize should be recorded");
  assert(JSON.stringify(result.metadata.editedSize) === JSON.stringify({ width: 2, height: 2 }), "edited original size should be recorded");
  assert(JSON.stringify(await readPixel(result.buffer, 0, 0)) === JSON.stringify([0, 255, 0, 255]), "resized edited image should be composited");
}

async function main() {
  const { composeInpaintResult } = await compileCompositeModule();
  assert(typeof composeInpaintResult === "function", "composeInpaintResult should be exported");

  await testTransparentMaskHardComposite(composeInpaintResult);
  await testFeatheredComposite(composeInpaintResult);
  await testMaskSemanticsSingleChannel(composeInpaintResult);
  await testHorizontalStripeRegression(composeInpaintResult);
  await testMaskSizeMismatch(composeInpaintResult);
  await testEditedResize(composeInpaintResult);

  const route = readFileSync(routePath, "utf8");
  assertIncludes(route, "composeInpaintResult", "image route composite import");
  assertIncludes(route, "applyPixelLockedComposite", "image route composite branch");
  assertIncludes(route, "lockUnmaskedPixels", "image route pixel lock flag");
  assertIncludes(route, "pixelLockSourceImageUrl", "image route original source field");
  assertIncludes(route, "transparent_is_editable", "image route mask semantics");
  assertIncludes(route, "MINFLOW_REDRAW_SAVE_RAW_EDIT_DEBUG", "raw edit debug switch");
  assertIncludes(route, ".codex-runlogs", "raw edit debug stays outside persisted project data");

  const workflowCanvas = readFileSync(workflowCanvasPath, "utf8");
  assertIncludes(workflowCanvas, "lockUnmaskedPixels: true", "redraw frontend pixel lock flag");
  assertIncludes(workflowCanvas, "pixelLockSourceImageUrl", "redraw frontend original source payload");
  assertIncludes(workflowCanvas, "preserveDimensions: true", "redraw frontend mask/image size guard");
  assertIncludes(workflowCanvas, "composeMode: \"pixel_locked\"", "redraw metadata compose mode");

  console.log("Image redraw composite verification passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
