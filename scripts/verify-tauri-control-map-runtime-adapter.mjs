import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  assert.ok(existsSync(filePath), `Missing required file: ${relativePath}`);
  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  assert.ok(source.includes(needle), `${label} is missing: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const cargoToml = readSource("src-tauri/Cargo.toml");
const tauriMain = readSource("src-tauri/src/main.rs");
const runtimeSource = readSource("src-tauri/src/control_map_runtime.rs");
const runtimeContract = readSource(
  "src/components/workflow/control-map/control-map-runtime-contract.ts"
);
const processContract = readSource(
  "src/components/workflow/control-map/control-map-process-contract.ts"
);
const manifest = JSON.parse(
  readSource("services/control-map/manifests/windows-x64.runtime.v1.json")
);

assert.equal(
  packageJson.scripts?.["verify:tauri-control-map-runtime"],
  "node scripts/verify-tauri-control-map-runtime-adapter.mjs",
  "package.json must expose the Tauri Control Map runtime verification"
);

for (const dependency of ["fs2", "sha2", "zip"]) {
  assert.match(cargoToml, new RegExp(`^${dependency}\\s*=`, "m"), `${dependency} dependency is missing`);
}
assertIncludes(cargoToml, '"system-proxy"', "reqwest Windows system proxy support");

assertIncludes(tauriMain, "mod control_map_runtime;", "Tauri runtime module registration");
assertIncludes(
  tauriMain,
  ".manage(control_map_runtime::ControlMapRuntimeState::default())",
  "Tauri runtime shared install state"
);
for (const command of [
  "probe_control_map_runtime",
  "install_control_map_runtime",
  "cancel_control_map_runtime_install",
]) {
  assertIncludes(tauriMain, `control_map_runtime::${command}`, `Tauri ${command} registration`);
  assertIncludes(runtimeContract, `\"${command}\"`, `shared ${command} contract`);
}
assertIncludes(
  tauriMain,
  "control_map_runtime::process_control_map_image",
  "Tauri process_control_map_image registration"
);
assertIncludes(
  processContract,
  '"process_control_map_image"',
  "shared process_control_map_image contract"
);

assertIncludes(
  runtimeSource,
  'include_str!("../../services/control-map/manifests/windows-x64.runtime.v1.json")',
  "embedded audited runtime manifest"
);
assertIncludes(
  runtimeSource,
  'include_str!("../../services/control-map/runtime/control_map_worker.py")',
  "embedded shared Control Map worker"
);
assertIncludes(
  runtimeSource,
  'include_str!("../../services/control-map/runtime/convert_lineart_to_onnx.py")',
  "embedded shared line-art converter"
);
assertIncludes(runtimeSource, 'std::env::var_os("LOCALAPPDATA")', "private LocalAppData root");
assertIncludes(
  runtimeSource,
  '.join("Minflow").join("control-map-runtime").join("v1")',
  "versioned private runtime directory"
);
assertIncludes(runtimeSource, 'const PROGRESS_EVENT: &str = "control-map-runtime://install-progress"', "progress event");
assertIncludes(runtimeContract, '"control-map-runtime://install-progress"', "shared progress event contract");
assertIncludes(runtimeSource, "deny_unknown_fields", "strict install request payload");
assertIncludes(runtimeSource, "local_runtime_supported()", "Windows x64 runtime guard");
assertIncludes(runtimeSource, "header(RANGE", "HTTP range resume");
assertIncludes(runtimeSource, "MAX_CONCURRENT_DOWNLOADS: usize = 3", "bounded parallel downloads");
assertIncludes(runtimeSource, "download_artifact_with_fallback", "proxy failure direct fallback");
assertIncludes(runtimeSource, "finish_download_active", "active download item tracking");
assertIncludes(runtimeSource, ".no_proxy()", "explicit direct fallback client");
assertIncludes(
  runtimeSource,
  "while !cancelled.load(Ordering::SeqCst) {",
  "a single artifact failure must not stop healthy desktop downloads"
);
assert.ok(
  !runtimeSource.includes("failed.store(true, Ordering::SeqCst)"),
  "a single desktop artifact failure must not stop the whole download batch"
);
assertIncludes(runtimeSource, "Sha256::new()", "SHA-256 download verification");
assertIncludes(runtimeSource, "available_space(&root)", "disk space preflight");
assertIncludes(runtimeSource, "python.installing", "atomic Python staging");
assertIncludes(runtimeSource, "installed-state.next.json", "atomic state staging");
assertIncludes(runtimeSource, "spawn_blocking", "non-blocking Tauri command adapter");
assertIncludes(runtimeSource, 'input.processor != "depth"', "desktop depth processing dispatch");
assertIncludes(runtimeSource, 'input.processor != "pose"', "desktop pose processing dispatch");
assertIncludes(runtimeSource, "manager.finish(&request_id);", "install lock cleanup");
assertIncludes(runtimeSource, "install_lineart_model", "desktop line-art conversion install path");
assertIncludes(runtimeSource, "integrity_is_verified", "derived line-art integrity gate");
assertIncludes(
  runtimeSource,
  "minimum_free_bytes_for_lineart_conversion",
  "desktop line-art disk preflight"
);
assert.ok(
  !runtimeSource.includes("line-art conversion is not available in this install phase"),
  "desktop line-art install must not remain phase-blocked"
);

assert.equal(manifest.runtimeId, "control-map-windows-x64-v1");
assert.equal(manifest.platform?.os, "windows");
assert.equal(manifest.platform?.arch, "x86_64");
assert.equal(manifest.constraints?.downloadPartSuffix, ".part");
assert.ok(manifest.artifacts.length > 0, "runtime manifest must contain fixed artifacts");
assert.ok(
  manifest.artifacts.every(
    (artifact) =>
      typeof artifact.url === "string" &&
      artifact.url.startsWith("https://") &&
      /^[a-f0-9]{64}$/.test(artifact.sha256)
  ),
  "every runtime artifact must use HTTPS and a fixed SHA-256"
);

console.log("Tauri Control Map runtime adapter verification passed.");
