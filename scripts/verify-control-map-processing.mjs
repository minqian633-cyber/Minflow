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
assertIncludes(workerSource, "cv2.setNumThreads(1)", "single-thread worker constraint");
assertIncludes(workerSource, "MAX_IMAGE_PIXELS", "decoded image pixel limit");
assertIncludes(clientSource, 'const WEB_PROCESS_ROUTE = "/api/control-map/process"', "Web adapter route");
assertIncludes(clientSource, "CONTROL_MAP_PROCESS_COMMAND", "Tauri process command");
assertIncludes(routeSource, "canMutateLocalControlMapRuntime(request)", "loopback process guard");
assertIncludes(routeSource, "CONTROL_MAP_MAX_SOURCE_BYTES", "Web source size limit");
assertIncludes(localProcessorSource, "withProcessingLock", "Node CPU concurrency lock");
assertIncludes(localProcessorSource, "PROCESS_TIMEOUT_MS", "Node worker timeout");
assertIncludes(
  nextConfig,
  '"./services/control-map/runtime/control_map_worker.py"',
  "standalone worker tracing"
);
assertIncludes(
  tauriRuntimeSource,
  'include_str!("../../services/control-map/runtime/control_map_worker.py")',
  "embedded desktop worker"
);
assertIncludes(tauriRuntimeSource, "MAX_PROCESS_SOURCE_BYTES", "desktop source size limit");
assertIncludes(tauriRuntimeSource, "processing: Arc<Mutex<()>>", "desktop CPU concurrency lock");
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

console.log(
  process.argv.includes("--live-worker")
    ? "Control Map processing verification and live Canny worker passed."
    : "Control Map processing verification passed."
);
