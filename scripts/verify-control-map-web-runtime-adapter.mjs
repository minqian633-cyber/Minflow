import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const outputRoot = path.join(repoRoot, ".codex-runlogs", "control-map-web-runtime");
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
      resolveJsonModule: true,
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
const transpiledOutputs = await Promise.all([
  transpile("src/lib/control-map-runtime/web-runtime-policy.ts"),
  transpile("src/lib/control-map-runtime/local-control-map-runtime.ts"),
  transpile("src/components/workflow/control-map/control-map-runtime-client.ts"),
  transpile("src/components/workflow/control-map/control-map-contract.ts"),
  transpile("src/components/workflow/control-map/control-map-runtime-contract.ts"),
  transpile("src/lib/control-map-runtime/control-map-download-transport.ts"),
  transpile("src/lib/control-map-runtime/control-map-download-pool.ts"),
]);
const [policyOutput, runtimeOutput, clientOutput] = transpiledOutputs;
const downloadPoolOutput = transpiledOutputs.at(-1);
assert.ok(downloadPoolOutput, "download pool transpile output is missing");
const manifestRelativePath = "services/control-map/manifests/windows-x64.runtime.v1.json";
const manifestOutput = path.join(outputRoot, manifestRelativePath);
await mkdir(path.dirname(manifestOutput), { recursive: true });
await copyFile(path.join(repoRoot, manifestRelativePath), manifestOutput);

const packageJson = JSON.parse(readSource("package.json"));
const clientSource = readSource(
  "src/components/workflow/control-map/control-map-runtime-client.ts"
);
const routeSource = readSource("src/app/api/control-map/runtime/route.ts");
const runtimeSource = readSource("src/lib/control-map-runtime/local-control-map-runtime.ts");
const transportSource = readSource(
  "src/lib/control-map-runtime/control-map-download-transport.ts"
);
const policy = require(policyOutput);
const localRuntime = require(runtimeOutput);
const runtimeClient = require(clientOutput);
const downloadTransport = require(
  path.join(outputRoot, "src/lib/control-map-runtime/control-map-download-transport.js")
);
const downloadPool = require(downloadPoolOutput);

assert.equal(
  packageJson.scripts?.["verify:control-map-web-runtime"],
  "node scripts/verify-control-map-web-runtime-adapter.mjs"
);
assertIncludes(clientSource, '"__TAURI_INTERNALS__" in window', "desktop runtime detection");
assertIncludes(clientSource, "CONTROL_MAP_RUNTIME_PROBE_COMMAND", "Tauri probe command");
assertIncludes(clientSource, "CONTROL_MAP_RUNTIME_INSTALL_COMMAND", "Tauri install command");
assertIncludes(clientSource, "CONTROL_MAP_RUNTIME_CANCEL_COMMAND", "Tauri cancel command");
assertIncludes(clientSource, "CONTROL_MAP_RUNTIME_PROGRESS_EVENT", "Tauri progress listener");
assertIncludes(clientSource, 'const WEB_RUNTIME_ROUTE = "/api/control-map/runtime"', "Web fallback route");
assertIncludes(clientSource, 'method: "DELETE"', "Web cancellation route");
assertIncludes(routeSource, 'export const runtime = "nodejs"', "Node-only route runtime");
assertIncludes(routeSource, 'resolveControlMapWebRuntimeMode(request) === "hosted"', "Hosted probe guard");
assertIncludes(routeSource, '"application/x-ndjson; charset=utf-8"', "streaming progress response");
assertIncludes(runtimeSource, "runtimeManifestJson", "shared fixed manifest");
assertIncludes(runtimeSource, "process.env.LOCALAPPDATA", "shared LocalAppData root");
assertIncludes(runtimeSource, "AbortController", "cancellable Web download");
assertIncludes(runtimeSource, "Range: `bytes=${resumeBytes}-`", "HTTP range resume");
assertIncludes(runtimeSource, "MAX_CONCURRENT_DOWNLOADS = 3", "bounded parallel downloads");
assertIncludes(runtimeSource, "downloadArtifactWithFallback", "proxy failure direct fallback");
assertIncludes(runtimeSource, "activeItems.values().next().value", "active download item tracking");
assert.ok(
  !runtimeSource.includes("abortActiveDownloads(active);\n        throw error;"),
  "a single Web artifact failure must not abort the whole download batch"
);
assertIncludes(
  transportSource,
  "resolveControlMapSystemProxyUrl",
  "automatic system proxy resolution"
);
assertIncludes(transportSource, 'method: "CONNECT"', "HTTPS-over-proxy tunnel");
assert.ok(
  !/agent\s*:\s*false/.test(transportSource),
  "proxy tunnel requests must not disable the custom connection"
);
assertIncludes(runtimeSource, 'createHash("sha256")', "SHA-256 verification");
assertIncludes(runtimeSource, "JSZip.loadAsync", "private Python archive extraction");
assertIncludes(runtimeSource, "spawn(executable, args", "private Python process");
assertIncludes(runtimeSource, "lineartConversion", "fixed line-art conversion manifest");
assertIncludes(runtimeSource, "installLineartModel", "line-art conversion install path");
assertIncludes(
  runtimeSource,
  "minimumFreeBytesForLineartConversion",
  "line-art conversion disk preflight"
);
assertIncludes(
  runtimeSource,
  "Converted Control Map line-art model failed verification.",
  "derived line-art integrity gate"
);
assert.ok(
  !runtimeSource.includes("line-art conversion is not available in this install phase"),
  "Web line-art install must not remain phase-blocked"
);

assert.equal(
  await downloadTransport.resolveControlMapSystemProxyUrl(
    { HTTPS_PROXY: "http://127.0.0.1:7890" },
    "linux"
  ),
  "http://127.0.0.1:7890/"
);
assert.equal(
  await downloadTransport.resolveControlMapSystemProxyUrl(
    { HTTPS_PROXY: "http://127.0.0.1:7890", NO_PROXY: "*" },
    "linux"
  ),
  undefined,
  "NO_PROXY=* must preserve the direct path"
);

const completedAfterFailure = [];
const pooledFailure = await downloadPool.runControlMapDownloadPool(
  ["healthy-a", "failed-source", "healthy-b", "healthy-c"],
  2,
  () => false,
  async (item) => {
    if (item === "failed-source") throw new Error("fixture source failed");
    completedAfterFailure.push(item);
  }
);
assert.equal(pooledFailure.hasError, true);
assert.equal(pooledFailure.error?.message, "fixture source failed");
assert.deepEqual(
  completedAfterFailure.sort(),
  ["healthy-a", "healthy-b", "healthy-c"],
  "one failed source must not stop the remaining healthy Web downloads"
);

const localRequest = new Request("http://127.0.0.1:3020/api/control-map/runtime", {
  headers: { host: "127.0.0.1:3020", origin: "http://127.0.0.1:3020" },
});
assert.equal(
  policy.resolveControlMapWebRuntimeMode(localRequest, { NODE_ENV: "development" }),
  "local"
);
assert.equal(
  policy.canMutateLocalControlMapRuntime(localRequest, { NODE_ENV: "development" }),
  true
);
assert.equal(
  policy.canMutateLocalControlMapRuntime(
    new Request("http://127.0.0.1:3020/api/control-map/runtime", {
      headers: { host: "127.0.0.1:3020", origin: "https://attacker.example" },
    }),
    { NODE_ENV: "development" }
  ),
  false
);
assert.equal(
  policy.resolveControlMapWebRuntimeMode(localRequest, { NODE_ENV: "production" }),
  "hosted"
);
assert.equal(
  policy.resolveControlMapWebRuntimeMode(localRequest, {
    NODE_ENV: "production",
    MINFLOW_LOCAL_CONTROL_MAP_RUNTIME: "1",
  }),
  "local"
);
const hostedRequest = new Request("https://minflow.example/api/control-map/runtime", {
  headers: { host: "minflow.example" },
});
assert.equal(
  policy.resolveControlMapWebRuntimeMode(hostedRequest, { NODE_ENV: "development" }),
  "hosted"
);
const forwardedRequest = new Request("http://127.0.0.1:3020/api/control-map/runtime", {
  headers: { host: "minflow.example" },
});
assert.equal(
  policy.resolveControlMapWebRuntimeMode(forwardedRequest, { NODE_ENV: "development" }),
  "hosted"
);

const probeBase = path.join(outputRoot, "probe-base");
const probe = await localRuntime.probeLocalControlMapRuntime("pose", probeBase);
assert.equal(probe.availability, "install-required");
assert.equal(probe.requiredDownloadBytes, 437581304);
assert.equal(probe.missingArtifacts.length, 15);
assert.ok(
  localRuntime
    .resolveLocalControlMapRuntimeRoot(probeBase)
    .startsWith(path.resolve(probeBase)),
  "local runtime root must stay under the selected base"
);

const originalFetch = globalThis.fetch;
const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, "window");
const originalWindow = globalThis.window;
const webCalls = [];
globalThis.window = {};
globalThis.fetch = async (url, init = {}) => {
  webCalls.push({ url: String(url), method: init.method ?? "GET" });
  if (init.method === "POST") {
    const progress = {
      requestId: "facade-install",
      processor: "canny",
      stage: "downloading",
      progressPercent: 50,
      downloadedBytes: 10,
      totalBytes: 20,
      completedItems: 0,
      totalItems: 1,
      canCancel: true,
      canResume: false,
      canRetry: false,
    };
    const result = {
      runtimeId: "control-map-windows-x64-v1",
      processor: "canny",
      ready: true,
      installedArtifactIds: ["python-embed"],
    };
    return new Response(
      `${JSON.stringify({ type: "progress", progress })}\n${JSON.stringify({ type: "result", result })}\n`,
      { status: 200 }
    );
  }
  if (init.method === "DELETE") {
    return Response.json({ ok: true });
  }
  return Response.json({
    runtimeId: "control-map-windows-x64-v1",
    processor: "canny",
    availability: "install-required",
    requiredDownloadBytes: 86435455,
    requiredDiskBytes: 326097309,
    downloadedBytes: 0,
    missingArtifacts: [],
    installedArtifactIds: [],
    canResume: false,
  });
};
try {
  const facadeProbe = await runtimeClient.controlMapRuntimeAdapter.probe("canny");
  assert.equal(facadeProbe.requiredDownloadBytes, 86435455);
  const facadeProgress = [];
  const facadeResult = await runtimeClient.controlMapRuntimeAdapter.install(
    { requestId: "facade-install", processor: "canny" },
    (item) => facadeProgress.push(item)
  );
  assert.equal(facadeResult.ready, true);
  assert.equal(facadeProgress.length, 1);
  assert.equal(facadeProgress[0].stage, "downloading");
  await runtimeClient.controlMapRuntimeAdapter.cancel({
    requestId: "facade-install",
    processor: "canny",
  });
  assert.deepEqual(
    webCalls.map((call) => call.method),
    ["GET", "POST", "DELETE"]
  );
} finally {
  globalThis.fetch = originalFetch;
  if (hadWindow) globalThis.window = originalWindow;
  else delete globalThis.window;
}

const auditedDownloads = process.env.MINFLOW_CONTROL_MAP_TEST_DOWNLOADS;
if (auditedDownloads) {
  const manifest = JSON.parse(await readFile(path.join(repoRoot, manifestRelativePath), "utf8"));
  const baseIds = new Set(manifest.bundles.base.artifacts);
  const installBase = path.join(outputRoot, "install-base");
  const runtimeRoot = localRuntime.resolveLocalControlMapRuntimeRoot(installBase);
  const downloads = path.join(runtimeRoot, "downloads");
  await mkdir(downloads, { recursive: true });
  for (const artifact of manifest.artifacts.filter((item) => baseIds.has(item.id))) {
    await copyFile(
      path.join(auditedDownloads, artifact.fileName),
      path.join(downloads, artifact.fileName)
    );
  }
  const corruptPythonTarget = path.join(runtimeRoot, "runtime", "python");
  await mkdir(path.dirname(corruptPythonTarget), { recursive: true });
  await writeFile(corruptPythonTarget, "corrupt-runtime-target", "utf8");
  const progress = [];
  const result = await localRuntime.installLocalControlMapRuntime(
    { requestId: "web-runtime-real-install", processor: "canny" },
    (item) => progress.push(item),
    installBase
  );
  assert.equal(result.ready, true);
  assert.ok(progress.some((item) => item.stage === "installing"));
  assert.equal(progress.at(-1)?.stage, "ready");
  assert.equal(
    (await localRuntime.probeLocalControlMapRuntime("canny", installBase)).availability,
    "ready"
  );
  console.log("Tauri-shared official artifacts passed the local Web offline install check.");
}

const lineartDownloads = process.env.MINFLOW_CONTROL_MAP_LINEART_TEST_DOWNLOADS;
if (lineartDownloads) {
  const manifest = JSON.parse(await readFile(path.join(repoRoot, manifestRelativePath), "utf8"));
  const requiredIds = new Set([
    ...manifest.bundles.base.artifacts,
    ...manifest.bundles["lineart-conversion"].artifacts,
  ]);
  const installBase = path.join(outputRoot, "lineart-install-base");
  const runtimeRoot = localRuntime.resolveLocalControlMapRuntimeRoot(installBase);
  const downloads = path.join(runtimeRoot, "downloads");
  await mkdir(downloads, { recursive: true });
  for (const artifact of manifest.artifacts.filter((item) => requiredIds.has(item.id))) {
    await copyFile(
      path.join(lineartDownloads, artifact.fileName),
      path.join(downloads, artifact.fileName)
    );
  }
  const progress = [];
  const result = await localRuntime.installLocalControlMapRuntime(
    { requestId: "web-runtime-lineart-install", processor: "lineart" },
    (item) => progress.push(item),
    installBase
  );
  assert.equal(result.ready, true);
  assert.equal(
    (await localRuntime.probeLocalControlMapRuntime("lineart", installBase)).availability,
    "ready"
  );
  assert.equal(progress.at(-1)?.stage, "ready");
  const derived = manifest.lineartConversion.derivedArtifact;
  assert.equal(
    (await readFile(path.join(runtimeRoot, "runtime", "models", derived.fileName))).byteLength,
    derived.bytes
  );
  for (const id of manifest.bundles["lineart-conversion"].artifacts) {
    const artifact = manifest.artifacts.find((item) => item.id === id);
    assert.ok(artifact, `missing line-art artifact ${id}`);
    assert.equal(
      existsSync(path.join(downloads, artifact.fileName)),
      false,
      `${artifact.fileName} should be removed after conversion`
    );
  }
  assert.equal(
    existsSync(path.join(runtimeRoot, "runtime", "lineart-conversion.installing")),
    false,
    "temporary line-art site-packages must be removed"
  );
  console.log("Official line-art artifacts passed the local Web offline conversion check.");
}

const depthDownloads = process.env.MINFLOW_CONTROL_MAP_DEPTH_TEST_DOWNLOADS;
if (depthDownloads) {
  const manifest = JSON.parse(await readFile(path.join(repoRoot, manifestRelativePath), "utf8"));
  const requiredIds = new Set([
    ...manifest.bundles.base.artifacts,
    ...manifest.bundles.depth.artifacts,
  ]);
  const installBase = path.join(outputRoot, "depth-install-base");
  const runtimeRoot = localRuntime.resolveLocalControlMapRuntimeRoot(installBase);
  const downloads = path.join(runtimeRoot, "downloads");
  await mkdir(downloads, { recursive: true });
  for (const artifact of manifest.artifacts.filter((item) => requiredIds.has(item.id))) {
    await copyFile(
      path.join(depthDownloads, artifact.fileName),
      path.join(downloads, artifact.fileName)
    );
  }
  const progress = [];
  const result = await localRuntime.installLocalControlMapRuntime(
    { requestId: "web-runtime-depth-install", processor: "depth" },
    (item) => progress.push(item),
    installBase
  );
  assert.equal(result.ready, true);
  assert.equal(
    (await localRuntime.probeLocalControlMapRuntime("depth", installBase)).availability,
    "ready"
  );
  assert.equal(progress.at(-1)?.stage, "ready");
  const depthArtifact = manifest.artifacts.find(
    (item) => item.id === "depth-anything-v2-small"
  );
  assert.ok(depthArtifact, "depth artifact is missing from the runtime manifest");
  assert.equal(
    (
      await readFile(
        path.join(runtimeRoot, "runtime", "models", depthArtifact.fileName)
      )
    ).byteLength,
    depthArtifact.bytes
  );
  console.log("Official depth artifacts passed the local Web offline install check.");
}

const poseDownloads = process.env.MINFLOW_CONTROL_MAP_POSE_TEST_DOWNLOADS;
if (poseDownloads) {
  const manifest = JSON.parse(await readFile(path.join(repoRoot, manifestRelativePath), "utf8"));
  const requiredIds = new Set([
    ...manifest.bundles.base.artifacts,
    ...manifest.bundles.pose.artifacts,
  ]);
  const installBase = path.join(outputRoot, "pose-install-base");
  const runtimeRoot = localRuntime.resolveLocalControlMapRuntimeRoot(installBase);
  const downloads = path.join(runtimeRoot, "downloads");
  await mkdir(downloads, { recursive: true });
  for (const artifact of manifest.artifacts.filter((item) => requiredIds.has(item.id))) {
    await copyFile(
      path.join(poseDownloads, artifact.fileName),
      path.join(downloads, artifact.fileName)
    );
  }
  const progress = [];
  const result = await localRuntime.installLocalControlMapRuntime(
    { requestId: "web-runtime-pose-install", processor: "pose" },
    (item) => progress.push(item),
    installBase
  );
  assert.equal(result.ready, true);
  assert.equal(
    (await localRuntime.probeLocalControlMapRuntime("pose", installBase)).availability,
    "ready"
  );
  assert.equal(progress.at(-1)?.stage, "ready");
  for (const artifactId of manifest.bundles.pose.artifacts) {
    const artifact = manifest.artifacts.find((item) => item.id === artifactId);
    assert.ok(artifact, `pose artifact ${artifactId} is missing from the runtime manifest`);
    assert.equal(
      (
        await readFile(
          path.join(runtimeRoot, "runtime", "models", artifact.fileName)
        )
      ).byteLength,
      artifact.bytes
    );
  }
  console.log("Official DWPose artifacts passed the local Web offline install check.");
}

console.log("Control Map Web runtime adapter verification passed.");
