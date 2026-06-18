import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} should not include: ${needle}`);
}

const packageJson = JSON.parse(readSource("package.json"));
const tauriConfig = JSON.parse(readSource("src-tauri/tauri.conf.json"));
const cargoToml = readSource("src-tauri/Cargo.toml");
const cargoLock = readSource("src-tauri/Cargo.lock");
const viteConfig = readSource("vite.tauri.config.ts");
const indexHtml = readSource("src-tauri-ui/index.html");
const mainSource = readSource("src-tauri-ui/src/main.tsx");
const nsisBuildScript = readSource("scripts/build-tauri-nsis.mjs");
const releaseArtifactsScript = readSource("scripts/verify-tauri-release-artifacts.mjs");
const releaseLaunchScript = readSource("scripts/verify-tauri-release-launch.mjs");

assert(packageJson.scripts["dist:win:tauri"] === "npm run tauri:build", "dist:win:tauri script must build the Tauri installer.");
assert(packageJson.scripts["dist:win:tauri:exe"] === "npm run tauri:build:exe", "dist:win:tauri:exe script must build the raw Tauri exe.");
assert(packageJson.scripts["tauri:build"] === "node scripts/build-tauri-nsis.mjs", "tauri:build must use the NSIS lock-safe wrapper.");
assert(packageJson.scripts["verify:tauri-release"] === "node scripts/verify-tauri-release-artifacts.mjs", "verify:tauri-release script is missing.");
assert(packageJson.scripts["verify:tauri-release-launch"] === "node scripts/verify-tauri-release-launch.mjs", "verify:tauri-release-launch script is missing.");
assert(packageJson.scripts["dist:win"]?.includes("desktop:dist"), "Electron dist:win script should remain unchanged.");
assert(tauriConfig.productName === "Minflow", "Tauri productName must be formalized.");
assert(tauriConfig.identifier === "com.minflow.desktop", "Tauri identifier must be formalized.");
assert(tauriConfig.build.frontendDist === "../dist/tauri", "Tauri frontendDist must point at dist/tauri.");
assert(tauriConfig.app.windows[0].title === "Minflow", "Tauri main window title must be formalized.");
assertIncludes(cargoToml, 'name = "minflow"', "Cargo package name");
assertIncludes(cargoToml, 'description = "Minflow desktop application"', "Cargo package description");
assertIncludes(cargoLock, 'name = "minflow"', "Cargo lock package name");
assertIncludes(viteConfig, 'outDir: "../dist/tauri"', "Tauri Vite output directory");
assertIncludes(indexHtml, "<title>Minflow</title>", "Tauri HTML title");
assertIncludes(mainSource, "dist/tauri", "Tauri main comment");
assertIncludes(nsisBuildScript, "tauri\", \"build\", \"--no-bundle", "Tauri NSIS wrapper compile step");
assertIncludes(nsisBuildScript, "tauri\", \"bundle\", \"--bundles\", \"nsis", "Tauri NSIS wrapper bundle step");
assertIncludes(nsisBuildScript, "Failed to add bundler type to the binary", "Tauri NSIS wrapper warning guard");
assertIncludes(releaseArtifactsScript, "Minflow", "Tauri release artifact formal product name");
assertIncludes(releaseArtifactsScript, "x64-setup.exe", "Tauri release artifact installer name");
assertIncludes(releaseLaunchScript, "minflow.exe", "Tauri release launch executable");
assertIncludes(releaseLaunchScript, "MinflowTauriSpike", "Tauri release launch isolated data root");
assertIncludes(releaseLaunchScript, "mainWindowTitle", "Tauri release launch window check");
assertIncludes(releaseLaunchScript, "windowReadyMs", "Tauri release launch startup timing");
assertNotIncludes(tauriConfig.productName, "Spike", "Tauri product name");
assertNotIncludes(tauriConfig.identifier, "spike", "Tauri identifier");
assertNotIncludes(cargoToml, "minflow-tauri-spike", "Cargo package");

console.log("Tauri desktop build metadata verification passed.");
