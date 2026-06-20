import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const packageJson = readJson("package.json");
const tauriConfig = readJson("src-tauri/tauri.conf.json");
const tauriMainSource = readSource("src-tauri/src/main.rs");
const releaseSmokeSource = readSource("src-tauri/src/release_smoke.rs");

const productName = tauriConfig.productName;
const version = packageJson.version;
const releaseDir = path.join(repoRoot, "src-tauri", "target", "release");
const exePath = path.join(releaseDir, "minflow.exe");
const installerPath = path.join(releaseDir, "bundle", "nsis", `${productName}_${version}_x64-setup.exe`);

assert(productName === "Minflow", "Tauri productName must be Minflow.");
assert(version === tauriConfig.version, "package.json and tauri.conf.json versions must match.");
assert(
  releaseSmokeSource.includes("pub fn release_smoke_enabled() -> bool"),
  "Release smoke environment gate must be visible to the Tauri startup hook."
);
assert(
  tauriMainSource.includes(".setup(|_app| {\n            if release_smoke::release_smoke_enabled()"),
  "Tauri startup must trigger release smoke directly when MINFLOW_TAURI_RELEASE_SMOKE=1."
);
assert(
  tauriMainSource.includes("release_smoke::run_desktop_release_smoke_blocking()"),
  "Tauri startup must run the release smoke blocking task from a background thread."
);
assertFile(exePath, 5 * 1024 * 1024, "Tauri portable exe");
assertFile(installerPath, 1024 * 1024, "Tauri NSIS installer");

console.log("Tauri release artifacts verified:");
console.log(`- ${exePath}`);
console.log(`- ${installerPath}`);

function readJson(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function readSource(relativePath) {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function assertFile(filePath, minimumSizeBytes, label) {
  assert(existsSync(filePath), `${label} is missing: ${filePath}`);

  const stats = statSync(filePath);
  assert(stats.isFile(), `${label} is not a file: ${filePath}`);
  assert(stats.size >= minimumSizeBytes, `${label} is unexpectedly small: ${stats.size} bytes`);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
