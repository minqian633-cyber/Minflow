import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repoRoot = process.cwd();
const args = process.argv.slice(2);
const packageJson = readJson("package.json");
const tauriConfig = readJson(path.join("src-tauri", "tauri.conf.json"));
const expectedInstallerName = `${tauriConfig.productName}_${packageJson.version}_x64-setup.exe`;
const kitRoot = resolveKitRoot();
const expectedFiles = [
  "minflow.exe",
  expectedInstallerName,
  "TAURI_CLEAN_WINDOWS_SMOKE.md",
  "CLEAN_WINDOWS_PREFLIGHT.ps1",
  "RUN_CLEAN_WINDOWS_PREFLIGHT.cmd",
  "README.txt",
  "VERIFY_HASHES.ps1",
  "SHA256SUMS.txt",
];

assert(process.platform === "win32", "Tauri clean Windows kit verification is Windows-only.");
assert(tauriConfig.productName === "Minflow", "Tauri productName must be Minflow.");
assert(packageJson.version === tauriConfig.version, "package.json and tauri.conf.json versions must match.");
assertDirectory(kitRoot, "acceptance kit folder");

for (const fileName of expectedFiles) {
  assertFile(path.join(kitRoot, fileName), 1, `acceptance kit file ${fileName}`);
}

assertFile(path.join(kitRoot, "minflow.exe"), 5 * 1024 * 1024, "acceptance kit portable exe");
assertFile(path.join(kitRoot, expectedInstallerName), 1024 * 1024, "acceptance kit NSIS installer");
assertNoForbiddenFiles(kitRoot);
verifySha256Sums(path.join(kitRoot, "SHA256SUMS.txt"));

if (!args.includes("--no-launch")) {
  runPackagedPortablePreflight();
}

console.log("Tauri clean Windows acceptance kit verified:");
console.log(`- kit: ${kitRoot}`);
console.log(`- files: ${expectedFiles.join(", ")}`);
console.log("- hashes: passed");
if (!args.includes("--no-launch")) {
  console.log("- packaged clean-profile portable preflight: passed");
}

function resolveKitRoot() {
  const explicitKit = getArgValue("--kit");
  if (explicitKit) {
    return path.isAbsolute(explicitKit) ? explicitKit : path.join(repoRoot, explicitKit);
  }

  const releaseDir = path.join(repoRoot, "release");
  assertDirectory(releaseDir, "release folder");

  const candidates = readdirSync(releaseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(releaseDir, entry.name))
    .filter((candidate) => existsSync(path.join(candidate, "SHA256SUMS.txt")))
    .filter((candidate) => existsSync(path.join(candidate, "minflow.exe")))
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs);

  assert(candidates.length > 0, "No clean Windows acceptance kit found under release/. Run package:tauri-clean-windows first.");
  return candidates[0];
}

function getArgValue(name) {
  const index = args.indexOf(name);
  if (index < 0) return null;

  const value = args[index + 1];
  assert(value && !value.startsWith("--"), `Missing value for ${name}.`);
  return value;
}

function verifySha256Sums(filePath) {
  const lines = readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  assert(lines.length > 0, "SHA256SUMS.txt is empty.");

  const seen = new Set();
  for (const line of lines) {
    const match = line.match(/^([A-Fa-f0-9]{64})\s+(.+)$/);
    assert(match, `Invalid SHA256SUMS line: ${line}`);

    const expectedHash = match[1].toUpperCase();
    const relativePath = match[2].trim();
    assert(!path.isAbsolute(relativePath), `SHA256 entry must be relative: ${relativePath}`);
    assert(!relativePath.includes(".."), `SHA256 entry must not escape the kit: ${relativePath}`);

    const summedFile = path.join(kitRoot, relativePath);
    assertFile(summedFile, 1, `SHA256 listed file ${relativePath}`);

    const actualHash = sha256File(summedFile);
    assert(actualHash === expectedHash, `SHA256 mismatch for ${relativePath}: expected ${expectedHash}, got ${actualHash}`);
    seen.add(relativePath.replaceAll("\\", "/"));
  }

  for (const fileName of expectedFiles.filter((name) => name !== "SHA256SUMS.txt")) {
    assert(seen.has(fileName), `SHA256SUMS.txt is missing ${fileName}.`);
  }
}

function assertNoForbiddenFiles(root) {
  const forbiddenSegments = new Set([
    ".env",
    ".env.local",
    ".minflow-data",
    ".next",
    "node_modules",
    ".codex-runlogs",
    ".playwright-cli",
    "logs",
  ]);

  for (const filePath of walkFiles(root)) {
    const relativePath = path.relative(root, filePath);
    const segments = relativePath.split(path.sep);
    for (const segment of segments) {
      const lowerSegment = segment.toLowerCase();
      assert(!forbiddenSegments.has(lowerSegment), `Forbidden file or folder was included in the kit: ${relativePath}`);
      assert(!lowerSegment.startsWith(".env"), `Environment file was included in the kit: ${relativePath}`);
    }

    const normalized = relativePath.replaceAll("\\", "/");
    assert(!normalized.startsWith("public/minflow-"), `Generated public media was included in the kit: ${relativePath}`);
  }
}

function walkFiles(root) {
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const entryPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(entryPath));
    } else {
      files.push(entryPath);
    }
  }
  return files;
}

function runPackagedPortablePreflight() {
  const resultDir = path.join(repoRoot, ".codex-runlogs", "tauri-clean-windows-kit-preflight");
  const resultPath = path.join(resultDir, `result-${Date.now()}.json`);
  const scriptPath = path.join(kitRoot, "CLEAN_WINDOWS_PREFLIGHT.ps1");
  mkdirSync(resultDir, { recursive: true });

  const result = spawnSync("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    scriptPath,
    "-ResultPath",
    resultPath,
  ], {
    cwd: repoRoot,
    env: process.env,
    stdio: "inherit",
  });

  assert(result.status === 0, `Packaged clean-profile portable preflight failed for: ${kitRoot}`);
  assertFile(resultPath, 64, "packaged preflight JSON result");

  const preflight = JSON.parse(readFileSync(resultPath, "utf8").replace(/^\uFEFF/, ""));
  assert(preflight.status === "passed", `Packaged preflight result did not pass: ${preflight.error ?? "unknown error"}`);
  assert(preflight.hashesVerified === true, "Packaged preflight did not verify acceptance kit hashes.");
  assert(preflight.isolatedProfile === true, "Packaged preflight did not use an isolated Windows profile.");
  assert(preflight.pageTitle === "Minflow", `Unexpected packaged preflight page title: ${preflight.pageTitle}`);
  assert(preflight.responding === true, "Packaged preflight did not observe a responsive Minflow window.");
  assert(preflight.projectStoreReady === true, "Packaged preflight did not observe the isolated project store.");
}

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex").toUpperCase();
}

function readJson(relativePath) {
  return JSON.parse(readFileSync(path.join(repoRoot, relativePath), "utf8"));
}

function assertDirectory(dirPath, label) {
  assert(existsSync(dirPath), `${label} is missing: ${dirPath}`);
  assert(statSync(dirPath).isDirectory(), `${label} is not a folder: ${dirPath}`);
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
