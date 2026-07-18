import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

const repoRoot = process.cwd();
const sourceDir = path.join(repoRoot, "src", "components", "workflow", "multi-angle");
const outputDir = path.join(repoRoot, ".codex-runlogs", "multi-angle-foundation");
const moduleNames = [
  "multi-angle-types",
  "multi-angle-camera",
  "multi-angle-presets",
  "multi-angle-prompt",
  "multi-angle-output-size",
];

await mkdir(outputDir, { recursive: true });
for (const moduleName of moduleNames) {
  const source = await readFile(path.join(sourceDir, `${moduleName}.ts`), "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: `${moduleName}.ts`,
    reportDiagnostics: true,
  });
  const errors = (transpiled.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  );
  assert.equal(errors.length, 0, `${moduleName} should transpile without syntax errors`);
  const nodeCompatibleSource = transpiled.outputText.replace(
    /from "(\.\/multi-angle-[^"]+)";/g,
    'from "$1.mjs";'
  );
  await writeFile(path.join(outputDir, `${moduleName}.mjs`), nodeCompatibleSource, "utf8");
}

async function importFoundationModule(moduleName) {
  return import(
    `${pathToFileURL(path.join(outputDir, `${moduleName}.mjs`)).href}?v=${Date.now()}`
  );
}

const typesModule = await importFoundationModule("multi-angle-types");
const cameraModule = await importFoundationModule("multi-angle-camera");
const presetsModule = await importFoundationModule("multi-angle-presets");
const promptModule = await importFoundationModule("multi-angle-prompt");
const outputSizeModule = await importFoundationModule("multi-angle-output-size");

const {
  normalizeMultiAngleGenerationCount,
} = typesModule;
const {
  DEFAULT_MULTI_ANGLE_CAMERA_STATE,
  areMultiAngleCameraStatesEqual,
  getMultiAngleCameraPosition,
  normalizeMultiAngleCameraState,
} = cameraModule;
const {
  findMatchingMultiAnglePresetId,
  getMultiAnglePreset,
  getMultiAnglePresetCamera,
  normalizeMultiAnglePresetId,
} = presetsModule;
const {
  buildMultiAngleAutoPrompt,
  buildMultiAngleGenerationPrompt,
  combineMultiAnglePrompt,
} = promptModule;
const {
  findNearestMultiAngleAspectRatio,
  getMultiAngleResolutionForLongEdge,
  resolveMultiAngleOutputSize,
} = outputSizeModule;

function assertClose(actual, expected, message) {
  assert.equal(Math.abs(actual - expected) < 1e-9, true, message);
}

assert.deepEqual(
  normalizeMultiAngleCameraState({
    yaw: 999,
    pitch: -999,
    distance: 0,
    fov: 999,
    roll: -999,
  }),
  { yaw: 180, pitch: -60, distance: 2, fov: 110, roll: -20 }
);
assert.deepEqual(
  normalizeMultiAngleCameraState({
    yaw: Number.NaN,
    pitch: Number.POSITIVE_INFINITY,
    distance: undefined,
  }),
  DEFAULT_MULTI_ANGLE_CAMERA_STATE
);

const frontPosition = getMultiAngleCameraPosition({ yaw: 0, pitch: 0, distance: 4 });
assertClose(frontPosition.x, 0, "front camera x should be zero");
assertClose(frontPosition.y, 0, "front camera y should be zero");
assertClose(frontPosition.z, 4, "front camera z should equal distance");

const sidePosition = getMultiAngleCameraPosition({ yaw: 90, pitch: 0, distance: 2 });
assertClose(sidePosition.x, 2, "right-side camera x should equal distance");
assertClose(sidePosition.y, 0, "right-side camera y should be zero");
assertClose(sidePosition.z, 0, "right-side camera z should be zero");

const overheadPosition = getMultiAngleCameraPosition({ yaw: 0, pitch: 60, distance: 4 });
assertClose(overheadPosition.y, 2 * Math.sqrt(3), "overhead camera y should use spherical coordinates");
assertClose(overheadPosition.z, 2, "overhead camera z should use spherical coordinates");

assert.equal(normalizeMultiAnglePresetId("unknown"), "custom");
assert.equal(getMultiAnglePreset("fisheye").camera.fov, 110);
assert.equal(getMultiAnglePresetCamera("back-view").yaw, 180);
assert.equal(findMatchingMultiAnglePresetId(getMultiAnglePresetCamera("tilted")), "tilted");
assert.equal(
  areMultiAngleCameraStatesEqual(getMultiAnglePresetCamera("fisheye"), {
    yaw: 0,
    pitch: 0,
    distance: 2.8,
    fov: 110,
    roll: 0,
  }),
  true
);

const fisheyePrompt = buildMultiAngleAutoPrompt({
  camera: getMultiAnglePresetCamera("fisheye"),
  presetId: "fisheye",
});
assert.match(fisheyePrompt, /new-camera view/);
assert.match(fisheyePrompt, /First, interpret the reference as one coherent 3D scene/);
assert.match(fisheyePrompt, /Second, keep every subject and object fixed/);
assert.match(fisheyePrompt, /Third, physically move the camera/);
assert.match(fisheyePrompt, /Finally, render the scene/);
assert.match(fisheyePrompt, /fisheye optical character/);
assert.match(fisheyePrompt, /perspective and parallax/);
assert.match(fisheyePrompt, /Infer previously hidden geometry coherently/);

const tiltedPrompt = buildMultiAngleAutoPrompt({
  camera: getMultiAnglePresetCamera("tilted"),
  presetId: "tilted",
});
assert.match(tiltedPrompt, /right-front three-quarter position/);
assert.match(tiltedPrompt, /Dutch-angle composition/);
assert.match(tiltedPrompt, /changed foreground-to-background alignment/);

const overheadPrompt = buildMultiAngleAutoPrompt({
  camera: getMultiAnglePresetCamera("front-overhead"),
  presetId: "front-overhead",
});
assert.match(overheadPrompt, /high overhead position looking downward/);
assert.match(overheadPrompt, /top surfaces and floor layout substantially more visible/);

const lowAnglePrompt = buildMultiAngleAutoPrompt({
  camera: getMultiAnglePresetCamera("front-low-angle"),
  presetId: "front-low-angle",
});
assert.match(lowAnglePrompt, /low camera position looking upward/);
assert.match(lowAnglePrompt, /lower and underside surfaces/);

const backPrompt = buildMultiAngleAutoPrompt({
  camera: getMultiAnglePresetCamera("back-view"),
  presetId: "back-view",
});
assert.match(backPrompt, /behind the original scene center/);
assert.match(backPrompt, /camera reached the back of the scene/);
assert.match(backPrompt, /previously hidden rear geometry/);

const userPrompt = "保留包装正面的红色标签，并让金属边缘反射更克制。";
const combinedPrompt = combineMultiAnglePrompt(fisheyePrompt, userPrompt);
assert.match(combinedPrompt, new RegExp(userPrompt));
assert.match(combinedPrompt, /Additional user requirements:/);
assert.equal(combinedPrompt.endsWith(userPrompt), true);
assert.equal(
  buildMultiAngleGenerationPrompt({
    camera: getMultiAnglePresetCamera("front-overhead"),
    presetId: "front-overhead",
    userPrompt,
  }).includes(userPrompt),
  true
);

assert.equal(normalizeMultiAngleGenerationCount(1), 1);
assert.equal(normalizeMultiAngleGenerationCount("2x"), 2);
assert.equal(normalizeMultiAngleGenerationCount(" 4 "), 4);
assert.equal(normalizeMultiAngleGenerationCount(8), 8);
assert.equal(normalizeMultiAngleGenerationCount(3), 1);
assert.equal(normalizeMultiAngleGenerationCount("invalid", 2), 2);

assert.equal(findNearestMultiAngleAspectRatio(1000, 1000), "1:1");
assert.equal(findNearestMultiAngleAspectRatio(1920, 1080), "16:9");
assert.equal(findNearestMultiAngleAspectRatio(1080, 1920), "9:16");
assert.equal(findNearestMultiAngleAspectRatio(768, 1024), "3:4");

assert.equal(getMultiAngleResolutionForLongEdge(1536), "1k");
assert.equal(getMultiAngleResolutionForLongEdge(1537), "2k");
assert.equal(getMultiAngleResolutionForLongEdge(3072), "2k");
assert.equal(getMultiAngleResolutionForLongEdge(3073), "4k");
assert.equal(getMultiAngleResolutionForLongEdge(Number.NaN), "1k");

assert.deepEqual(resolveMultiAngleOutputSize({ sourceWidth: 1920, sourceHeight: 1080 }), {
  aspectRatio: "16:9",
  resolution: "2k",
  source: "natural-size",
  sourceWidth: 1920,
  sourceHeight: 1080,
  sourceLongEdge: 1920,
});
assert.deepEqual(resolveMultiAngleOutputSize({ sourceWidth: 1024, sourceHeight: 1536 }), {
  aspectRatio: "2:3",
  resolution: "1k",
  source: "natural-size",
  sourceWidth: 1024,
  sourceHeight: 1536,
  sourceLongEdge: 1536,
});
assert.deepEqual(resolveMultiAngleOutputSize({ sourceWidth: 4096, sourceHeight: 4096 }), {
  aspectRatio: "1:1",
  resolution: "4k",
  source: "natural-size",
  sourceWidth: 4096,
  sourceHeight: 4096,
  sourceLongEdge: 4096,
});
assert.deepEqual(
  resolveMultiAngleOutputSize({
    sourceWidth: Number.NaN,
    sourceHeight: 1200,
    fallbackAspectRatio: "4:5",
    fallbackResolution: "2k",
  }),
  { aspectRatio: "4:5", resolution: "2k", source: "node-settings" }
);
assert.deepEqual(
  resolveMultiAngleOutputSize({
    fallbackAspectRatio: "auto",
    fallbackResolution: "unknown",
  }),
  { aspectRatio: "1:1", resolution: "1k", source: "default" }
);

console.log("multi-angle foundation verification passed");
