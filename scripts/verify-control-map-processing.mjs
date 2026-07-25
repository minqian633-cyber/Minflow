import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import path from "node:path";
import sharp from "sharp";
import ts from "typescript";

const repoRoot = process.cwd();
const outputRoot = path.join(repoRoot, ".codex-runlogs", "control-map-processing");
const require = createRequire(import.meta.url);

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  assert.ok(existsSync(filePath), `Missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

async function transpile(relativePath) {
  const source = readSource(relativePath);
  const result = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: path.basename(relativePath),
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics?.length ?? 0, 0, `${relativePath} should transpile`);
  const outputPath = path.join(outputRoot, relativePath.replace(/\.ts$/, ".js"));
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, result.outputText, "utf8");
  return outputPath;
}

await rm(outputRoot, { recursive: true, force: true });
await Promise.all([
  transpile("src/components/workflow/control-map/control-map-contract.ts"),
  transpile("src/components/workflow/control-map/control-map-process-contract.ts"),
]);

const packageJson = JSON.parse(readSource("package.json"));
const nextConfig = readSource("next.config.ts");
const workerSource = readSource("services/control-map/runtime/control_map_worker.py");
const converterSource = readSource(
  "services/control-map/runtime/convert_lineart_to_onnx.py"
);
const routeSource = readSource("src/app/api/control-map/process/route.ts");
const clientSource = readSource(
  "src/components/workflow/control-map/control-map-process-client.ts"
);
const localProcessorSource = readSource(
  "src/lib/control-map-runtime/local-control-map-processor.ts"
);
const tauriRuntimeSource = readSource("src-tauri/src/control_map_runtime.rs");
const tauriMainSource = readSource("src-tauri/src/main.rs");
const contract = require(
  path.join(
    outputRoot,
    "src/components/workflow/control-map/control-map-process-contract.js"
  )
);

assert.equal(
  packageJson.scripts?.["verify:control-map-processing"],
  "node scripts/verify-control-map-processing.mjs"
);
assert.equal(contract.CONTROL_MAP_PROCESS_COMMAND, "process_control_map_image");
assert.equal(contract.CONTROL_MAP_MAX_SOURCE_BYTES, 64 * 1024 * 1024);
assert.deepEqual(
  contract.parseControlMapProcessWireResult({
    processor: "canny",
    outputBase64: "iVBORw0KGgo=",
    width: 64,
    height: 48,
    mimeType: "image/png",
    fileName: "control-map-canny.png",
    runtimeName: "OpenCV test",
  }),
  {
    processor: "canny",
    outputBase64: "iVBORw0KGgo=",
    width: 64,
    height: 48,
    mimeType: "image/png",
    fileName: "control-map-canny.png",
    runtimeName: "OpenCV test",
  }
);
assert.throws(
  () =>
    contract.parseControlMapProcessWireResult({
      processor: "canny",
      outputBase64: "x",
      width: 0,
      height: 48,
      mimeType: "image/png",
      fileName: "x.png",
      runtimeName: "OpenCV",
    }),
  /control-map-process-invalid-width/
);

assertIncludes(workerSource, "cv2.Canny(gray, 100, 200)", "fixed Canny processing");
assertIncludes(workerSource, 'if processor == "lineart"', "line-art worker dispatch");
assertIncludes(workerSource, 'models_path / "sk_model.onnx"', "line-art ONNX model");
assertIncludes(workerSource, 'if processor == "depth"', "depth worker dispatch");
assertIncludes(
  workerSource,
  'models_path / "depth-anything-v2-small.onnx"',
  "Depth Anything V2 Small ONNX model"
);
assertIncludes(workerSource, '"pixel_values": tensor', "fixed depth input contract");
assertIncludes(workerSource, "DEPTH_TARGET_SIZE = 518", "fixed depth target size");
assertIncludes(workerSource, "DEPTH_DIMENSION_MULTIPLE = 14", "fixed depth size multiple");
assertIncludes(workerSource, 'if processor == "pose"', "pose worker dispatch");
assertIncludes(workerSource, 'models_path / "yolox_l.onnx"', "DWPose person detector");
assertIncludes(workerSource, 'models_path / "dw-ll_ucoco_384.onnx"', "DWPose keypoint model");
assertIncludes(workerSource, "POSE_DETECTOR_INPUT_SIZE = (640, 640)", "fixed YOLOX input size");
assertIncludes(workerSource, "POSE_DETECTOR_NMS_THRESHOLD = 0.45", "fixed YOLOX NMS threshold");
assertIncludes(workerSource, "POSE_KEYPOINT_SCORE_THRESHOLD = 0.3", "fixed DWPose score threshold");
assertIncludes(workerSource, "pose_simcc_maximum", "DWPose SimCC decoding");
assertIncludes(workerSource, "pose_openpose_layout", "DWPose OpenPose layout conversion");
assertIncludes(workerSource, "POSE_HAND_EDGES", "DWPose hand skeleton rendering");
assertIncludes(workerSource, 'providers=["CPUExecutionProvider"]', "CPU-only ONNX worker");
assertIncludes(workerSource, "cv2.setNumThreads(1)", "single-thread worker constraint");
assertIncludes(workerSource, "MAX_IMAGE_PIXELS", "decoded image pixel limit");
assertIncludes(converterSource, "Generator()", "fixed line-art converter architecture");
assertIncludes(converterSource, "opset_version=17", "fixed line-art ONNX opset");
assertIncludes(converterSource, "onnx.checker.check_model", "line-art ONNX validation");
assertIncludes(clientSource, 'const WEB_PROCESS_ROUTE = "/api/control-map/process"', "Web adapter route");
assertIncludes(clientSource, "CONTROL_MAP_PROCESS_COMMAND", "Tauri process command");
assertIncludes(routeSource, "canMutateLocalControlMapRuntime(request)", "loopback process guard");
assertIncludes(routeSource, "CONTROL_MAP_MAX_SOURCE_BYTES", "Web source size limit");
assertIncludes(localProcessorSource, "withProcessingLock", "Node CPU concurrency lock");
assertIncludes(localProcessorSource, "PROCESS_TIMEOUT_MS", "Node worker timeout");
assertIncludes(
  localProcessorSource,
  'input.processor !== "depth"',
  "Node depth processor dispatch"
);
assertIncludes(
  localProcessorSource,
  'input.processor !== "pose"',
  "Node pose processor dispatch"
);
assertIncludes(
  nextConfig,
  '"./services/control-map/runtime/control_map_worker.py"',
  "standalone worker tracing"
);
assertIncludes(
  nextConfig,
  '"./services/control-map/runtime/convert_lineart_to_onnx.py"',
  "standalone line-art converter tracing"
);
assertIncludes(
  tauriRuntimeSource,
  'include_str!("../../services/control-map/runtime/control_map_worker.py")',
  "embedded desktop worker"
);
assertIncludes(
  tauriRuntimeSource,
  'include_str!("../../services/control-map/runtime/convert_lineart_to_onnx.py")',
  "embedded desktop line-art converter"
);
assertIncludes(tauriRuntimeSource, "MAX_PROCESS_SOURCE_BYTES", "desktop source size limit");
assertIncludes(tauriRuntimeSource, "processing: Arc<Mutex<()>>", "desktop CPU concurrency lock");
assertIncludes(
  tauriRuntimeSource,
  'input.processor != "depth"',
  "desktop depth processor dispatch"
);
assertIncludes(
  tauriRuntimeSource,
  'input.processor != "pose"',
  "desktop pose processor dispatch"
);
assertIncludes(
  tauriMainSource,
  "control_map_runtime::process_control_map_image",
  "desktop process command registration"
);

if (process.argv.includes("--live-worker")) {
  const fixturePath = path.join(outputRoot, "fixture.png");
  const resultPath = path.join(outputRoot, "result.png");
  const workerPath = path.join(
    repoRoot,
    "services",
    "control-map",
    "runtime",
    "control_map_worker.py"
  );
  const fixture = Buffer.alloc(96 * 64 * 3, 0);
  for (let y = 16; y < 48; y += 1) {
    for (let x = 24; x < 72; x += 1) {
      const offset = (y * 96 + x) * 3;
      fixture[offset] = 255;
      fixture[offset + 1] = 255;
      fixture[offset + 2] = 255;
    }
  }
  await sharp(fixture, { raw: { width: 96, height: 64, channels: 3 } })
    .png()
    .toFile(fixturePath);
  const worker = spawnSync(
    process.env.MINFLOW_CONTROL_MAP_PYTHON || "python",
    [workerPath, "--processor", "canny", "--input", fixturePath, "--output", resultPath],
    { cwd: repoRoot, encoding: "utf8", windowsHide: true }
  );
  assert.equal(worker.status, 0, worker.stderr || "live Control Map worker failed");
  const metadata = JSON.parse(worker.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(metadata.processor, "canny");
  assert.equal(metadata.width, 96);
  assert.equal(metadata.height, 64);
  const { data, info } = await sharp(await readFile(resultPath)).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 96);
  assert.equal(info.height, 64);
  const nonZero = data.reduce((total, value) => total + (value > 0 ? 1 : 0), 0);
  assert.ok(nonZero > 0 && nonZero < data.length, "Canny output should contain edges and background");
}

if (process.argv.includes("--live-lineart-worker")) {
  const fixturePath = path.join(outputRoot, "lineart-fixture.png");
  const resultPath = path.join(outputRoot, "lineart-result.png");
  const workerPath = path.join(
    repoRoot,
    "services",
    "control-map",
    "runtime",
    "control_map_worker.py"
  );
  const fixture = Buffer.alloc(320 * 240 * 3, 238);
  for (let y = 56; y < 184; y += 1) {
    for (let x = 80; x < 240; x += 1) {
      const offset = (y * 320 + x) * 3;
      fixture[offset] = 54;
      fixture[offset + 1] = 136;
      fixture[offset + 2] = 218;
    }
  }
  await sharp(fixture, { raw: { width: 320, height: 240, channels: 3 } })
    .png()
    .toFile(fixturePath);
  const python =
    process.env.MINFLOW_CONTROL_MAP_PYTHON ||
    path.join(repoRoot, ".codex-runlogs", "control-map-phase-0", "runtime", "python.exe");
  const models =
    process.env.MINFLOW_CONTROL_MAP_MODELS ||
    path.join(repoRoot, ".codex-runlogs", "control-map-phase-0", "downloads");
  const worker = spawnSync(
    python,
    [
      workerPath,
      "--processor",
      "lineart",
      "--input",
      fixturePath,
      "--output",
      resultPath,
      "--models",
      models,
    ],
    { cwd: repoRoot, encoding: "utf8", windowsHide: true }
  );
  assert.equal(worker.status, 0, worker.stderr || "live line-art worker failed");
  const metadata = JSON.parse(worker.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(metadata.processor, "lineart");
  assert.equal(metadata.width, 320);
  assert.equal(metadata.height, 240);
  const { data, info } = await sharp(await readFile(resultPath))
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 320);
  assert.equal(info.height, 240);
  const minimum = data.reduce((value, item) => Math.min(value, item), 255);
  const maximum = data.reduce((value, item) => Math.max(value, item), 0);
  const mean = data.reduce((total, value) => total + value, 0) / data.length;
  assert.equal(minimum, 0, "line-art output should retain a black background");
  assert.ok(maximum > 0, "line-art output should contain visible lines");
  assert.ok(mean < 96, "line-art output should remain black-background dominant");
}

if (process.argv.includes("--live-depth-worker")) {
  const fixturePath = path.join(outputRoot, "depth-fixture.png");
  const resultPath = path.join(outputRoot, "depth-result.png");
  const workerPath = path.join(
    repoRoot,
    "services",
    "control-map",
    "runtime",
    "control_map_worker.py"
  );
  const width = 320;
  const height = 240;
  const fixture = Buffer.alloc(width * height * 3, 0);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 3;
      fixture[offset] = Math.round((x / (width - 1)) * 255);
      fixture[offset + 1] = Math.round((y / (height - 1)) * 255);
      fixture[offset + 2] = x > 80 && x < 240 && y > 56 && y < 184 ? 240 : 36;
    }
  }
  await sharp(fixture, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(fixturePath);
  const python =
    process.env.MINFLOW_CONTROL_MAP_PYTHON ||
    path.join(repoRoot, ".codex-runlogs", "control-map-phase-0", "runtime", "python.exe");
  const models =
    process.env.MINFLOW_CONTROL_MAP_MODELS ||
    path.join(repoRoot, ".codex-runlogs", "control-map-phase-0", "downloads");
  const worker = spawnSync(
    python,
    [
      workerPath,
      "--processor",
      "depth",
      "--input",
      fixturePath,
      "--output",
      resultPath,
      "--models",
      models,
    ],
    { cwd: repoRoot, encoding: "utf8", windowsHide: true }
  );
  assert.equal(
    worker.status,
    0,
    worker.error?.message || worker.stderr || "live depth worker failed"
  );
  const metadata = JSON.parse(worker.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(metadata.processor, "depth");
  assert.equal(metadata.width, width);
  assert.equal(metadata.height, height);
  const { data, info } = await sharp(await readFile(resultPath))
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, width);
  assert.equal(info.height, height);
  const minimum = data.reduce((value, item) => Math.min(value, item), 255);
  const maximum = data.reduce((value, item) => Math.max(value, item), 0);
  assert.equal(minimum, 0, "depth output should normalize its minimum endpoint to black");
  assert.equal(maximum, 255, "depth output should normalize its maximum endpoint to white");
  assert.ok(
    data.some((value) => value > 0 && value < 255),
    "depth output should retain intermediate depth values"
  );
}

if (process.argv.includes("--live-pose-worker")) {
  const fixturePath =
    process.env.MINFLOW_CONTROL_MAP_POSE_TEST_INPUT ||
    path.join(
      repoRoot,
      ".codex-runlogs",
      "control-map-phase-0",
      "dwpose-smoke-input.png"
    );
  assert.ok(existsSync(fixturePath), `Missing live DWPose input: ${fixturePath}`);
  const resultPath = path.join(outputRoot, "pose-result.png");
  const workerPath = path.join(
    repoRoot,
    "services",
    "control-map",
    "runtime",
    "control_map_worker.py"
  );
  const python =
    process.env.MINFLOW_CONTROL_MAP_PYTHON ||
    path.join(repoRoot, ".codex-runlogs", "control-map-phase-0", "runtime", "python.exe");
  const models =
    process.env.MINFLOW_CONTROL_MAP_MODELS ||
    path.join(repoRoot, ".codex-runlogs", "control-map-phase-0", "downloads");
  const sourceMetadata = await sharp(fixturePath).metadata();
  assert.ok(sourceMetadata.width && sourceMetadata.height, "live DWPose input dimensions are missing");
  const worker = spawnSync(
    python,
    [
      workerPath,
      "--processor",
      "pose",
      "--input",
      fixturePath,
      "--output",
      resultPath,
      "--models",
      models,
    ],
    { cwd: repoRoot, encoding: "utf8", windowsHide: true }
  );
  assert.equal(
    worker.status,
    0,
    worker.error?.message || worker.stderr || "live DWPose worker failed"
  );
  const metadata = JSON.parse(worker.stdout.trim().split(/\r?\n/).at(-1));
  assert.equal(metadata.processor, "pose");
  assert.equal(metadata.width, sourceMetadata.width);
  assert.equal(metadata.height, sourceMetadata.height);
  const { data, info } = await sharp(await readFile(resultPath))
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.equal(info.width, sourceMetadata.width);
  assert.equal(info.height, sourceMetadata.height);
  const visibleColors = new Set();
  let nonBlackPixels = 0;
  let chromaticPixels = 0;
  for (let offset = 0; offset < data.length; offset += info.channels) {
    const red = data[offset];
    const green = data[offset + 1];
    const blue = data[offset + 2];
    if (red === 0 && green === 0 && blue === 0) continue;
    nonBlackPixels += 1;
    visibleColors.add(`${red},${green},${blue}`);
    if (red !== green || green !== blue) chromaticPixels += 1;
  }
  assert.ok(nonBlackPixels > 0, "DWPose output should contain a visible skeleton");
  assert.ok(
    nonBlackPixels < info.width * info.height * 0.2,
    "DWPose output should remain black-background dominant"
  );
  assert.ok(chromaticPixels > 0, "DWPose output should contain colored pose marks");
  assert.ok(visibleColors.size >= 8, "DWPose output should retain multiple skeleton colors");
}

console.log(
  process.argv.includes("--live-pose-worker")
    ? "Control Map processing verification and live DWPose worker passed."
    : process.argv.includes("--live-depth-worker")
    ? "Control Map processing verification and live depth worker passed."
    : process.argv.includes("--live-lineart-worker")
    ? "Control Map processing verification and live line-art worker passed."
    : process.argv.includes("--live-worker")
      ? "Control Map processing verification and live Canny worker passed."
    : "Control Map processing verification passed."
);
