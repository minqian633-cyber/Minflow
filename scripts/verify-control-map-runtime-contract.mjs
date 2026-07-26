import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import ts from "typescript";

const repoRoot = process.cwd();
const outputDir = path.join(repoRoot, ".codex-runlogs", "control-map-runtime-contract");
const require = createRequire(import.meta.url);

const transpileTargets = [
  ["src/components/workflow/control-map/control-map-contract.ts", "control-map-contract.js"],
  ["src/components/workflow/control-map/control-map-runtime-contract.ts", "control-map-runtime-contract.js"],
];

await Promise.all(
  transpileTargets.map(async ([sourceRelativePath, outputFileName]) => {
    const source = await readFile(path.join(repoRoot, sourceRelativePath), "utf8");
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: path.basename(sourceRelativePath),
      reportDiagnostics: true,
    });
    assert.equal(
      transpiled.diagnostics?.length ?? 0,
      0,
      `${sourceRelativePath} should transpile without diagnostics`
    );
    await mkdir(outputDir, { recursive: true });
    await writeFile(path.join(outputDir, outputFileName), transpiled.outputText, "utf8");
  })
);

const contract = require(path.join(outputDir, "control-map-runtime-contract.js"));

assert.equal(contract.CONTROL_MAP_RUNTIME_PROBE_COMMAND, "probe_control_map_runtime");
assert.equal(contract.CONTROL_MAP_RUNTIME_INSTALL_COMMAND, "install_control_map_runtime");
assert.equal(contract.CONTROL_MAP_RUNTIME_CANCEL_COMMAND, "cancel_control_map_runtime_install");
assert.equal(contract.CONTROL_MAP_RUNTIME_PROGRESS_EVENT, "control-map-runtime://install-progress");

const downloadConnectionError = contract.formatControlMapRuntimeInstallError(
  new Error("Download timed out for sk_model.pth.")
);
assert.match(downloadConnectionError, /官方依赖下载源暂时无法连接/);
assert.match(downloadConnectionError, /sk_model\.pth/);
assert.match(downloadConnectionError, /只重试未完成文件/);
assert.doesNotMatch(downloadConnectionError, /模型服务|API 地址/);
assert.match(
  contract.formatControlMapRuntimeInstallError(
    "Downloaded SHA-256 did not match the manifest for lineart-source-pth."
  ),
  /官方依赖文件校验失败/
);
assert.equal(
  contract.formatControlMapRuntimeInstallError(new Error("Control Map runtime health check failed.")),
  "Control Map runtime health check failed."
);

assert.deepEqual(
  contract.parseControlMapRuntimeInstallRequest({ requestId: "install-1", processor: "canny" }),
  { requestId: "install-1", processor: "canny" }
);
assert.throws(
  () =>
    contract.parseControlMapRuntimeInstallRequest({
      requestId: "install-1",
      processor: "canny",
      artifactUrl: "https://example.invalid/untrusted",
    }),
  /control-map-runtime-invalid-install-request/
);

const probe = contract.parseControlMapRuntimeProbeResult({
  runtimeId: "control-map-windows-x64-v1",
  processor: "pose",
  availability: "install-required",
  requiredDownloadBytes: 437581304,
  requiredDiskBytes: 677243158,
  downloadedBytes: 11249023,
  missingArtifacts: [
    { id: "dwpose-wholebody", fileName: "dw-ll_ucoco_384.onnx", bytes: 134399116 },
    { id: "dwpose-yolox-person-detector", fileName: "yolox_l.onnx", bytes: 216746733 },
  ],
  installedArtifactIds: ["python-embed"],
  canResume: true,
  message: "需要安装姿态运行组件",
});
assert.equal(probe.processor, "pose");
assert.equal(probe.missingArtifacts.length, 2);
assert.equal(probe.canResume, true);

const requiredState = contract.mapControlMapRuntimeProbeToInstallState("control-map-1", probe);
assert.equal(requiredState.stage, "required");
assert.equal(requiredState.requiredDownloadBytes, 426332281);
assert.equal(requiredState.requiredDiskBytes, 677243158);
assert.equal(requiredState.totalItems, 3);
assert.equal(requiredState.canResume, true);

const readyState = contract.mapControlMapRuntimeProbeToInstallState("control-map-1", {
  ...probe,
  availability: "ready",
  requiredDownloadBytes: 0,
  downloadedBytes: 0,
  missingArtifacts: [],
  installedArtifactIds: ["python-embed", "dwpose-wholebody", "dwpose-yolox-person-detector"],
  canResume: false,
});
assert.equal(readyState.stage, "ready");
assert.equal(readyState.progressPercent, 100);

const progress = contract.parseControlMapRuntimeInstallProgress({
  requestId: "install-1",
  processor: "pose",
  stage: "downloading",
  progressPercent: 142,
  downloadedBytes: 180000000,
  totalBytes: 437581304,
  speedBytesPerSecond: 8200000,
  etaSeconds: 31,
  currentItem: "yolox_l.onnx",
  completedItems: 2,
  totalItems: 13,
  canCancel: true,
  canResume: false,
  canRetry: false,
});
assert.equal(progress.progressPercent, 100, "backend percentages should be safely clamped");
const progressState = contract.mapControlMapRuntimeProgressToInstallState("control-map-1", progress);
assert.equal(progressState.stage, "downloading");
assert.equal(progressState.currentItem, "yolox_l.onnx");
assert.equal(progressState.speedBytesPerSecond, 8200000);
assert.equal(progressState.etaSeconds, 31);
assert.equal(progressState.canCancel, true);

const installResult = contract.parseControlMapRuntimeInstallResult({
  runtimeId: "control-map-windows-x64-v1",
  processor: "canny",
  ready: true,
  installedArtifactIds: ["python-embed"],
  runtimeRoot: "C:\\Users\\Min\\AppData\\Local\\Minflow\\control-map-runtime\\v1",
});
assert.equal(installResult.ready, true);
assert.equal(installResult.processor, "canny");

assert.throws(
  () => contract.parseControlMapRuntimeProbeResult({ ...probe, processor: "unknown" }),
  /control-map-runtime-invalid-processor/
);
assert.throws(
  () => contract.parseControlMapRuntimeProbeResult({ ...probe, missingArtifacts: [{ id: "bad" }] }),
  /control-map-runtime-invalid-artifact-name/
);
assert.throws(
  () => contract.parseControlMapRuntimeInstallProgress({ ...progress, stage: "unknown" }),
  /control-map-runtime-invalid-stage/
);
assert.throws(
  () => contract.parseControlMapRuntimeInstallProgress({ ...progress, totalBytes: -1 }),
  /control-map-runtime-invalid-total-bytes/
);

console.log("control-map runtime contract verification passed");
