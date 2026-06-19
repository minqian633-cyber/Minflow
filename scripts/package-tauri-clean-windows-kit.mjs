import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, rmSync, statSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();
const args = process.argv.slice(2);
const argSet = new Set(args);
const packageJson = await readJson("package.json");
const tauriConfig = await readJson(path.join("src-tauri", "tauri.conf.json"));

assert(process.platform === "win32", "This acceptance kit is currently Windows-only.");
assert(tauriConfig.productName === "Minflow", "Tauri productName must be Minflow.");
assert(packageJson.version === tauriConfig.version, "package.json and tauri.conf.json versions must match.");

const releaseDir = path.join(repoRoot, "src-tauri", "target", "release");
const exePath = path.join(releaseDir, "minflow.exe");
const installerName = `${tauriConfig.productName}_${packageJson.version}_x64-setup.exe`;
const installerPath = path.join(releaseDir, "bundle", "nsis", installerName);
const checklistPath = path.join(repoRoot, "docs", "TAURI_CLEAN_WINDOWS_SMOKE.md");
const preflightPath = path.join(repoRoot, "scripts", "tauri-clean-windows-preflight.ps1");
const kitRoot = getOutputPath();
const zipPath = `${kitRoot}.zip`;

assertFile(exePath, 5 * 1024 * 1024, "Tauri portable exe");
assertFile(installerPath, 1024 * 1024, "Tauri NSIS installer");
assertFile(checklistPath, 1024, "clean Windows checklist");
assertFile(preflightPath, 1024, "clean Windows portable preflight");

if (existsSync(kitRoot) || existsSync(zipPath)) {
  assert(argSet.has("--force"), `Output already exists. Pass --force to replace: ${kitRoot}`);
  await rm(kitRoot, { recursive: true, force: true });
  await rm(zipPath, { force: true });
}

await mkdir(kitRoot, { recursive: true });

const copiedInstallerName = path.basename(installerPath);
const filesToCopy = [
  { from: exePath, to: "minflow.exe" },
  { from: installerPath, to: copiedInstallerName },
  { from: checklistPath, to: "TAURI_CLEAN_WINDOWS_SMOKE.md" },
  { from: preflightPath, to: "CLEAN_WINDOWS_PREFLIGHT.ps1" },
];

for (const file of filesToCopy) {
  await copyFile(file.from, path.join(kitRoot, file.to));
}

await writeFile(path.join(kitRoot, "README.txt"), buildReadme(copiedInstallerName), "ascii");
await writeFile(path.join(kitRoot, "VERIFY_HASHES.ps1"), buildVerifyScript(), "ascii");
await writeFile(path.join(kitRoot, "RUN_CLEAN_WINDOWS_PREFLIGHT.cmd"), buildPreflightCommand(), "ascii");
await writeSha256Sums([
  "minflow.exe",
  copiedInstallerName,
  "TAURI_CLEAN_WINDOWS_SMOKE.md",
  "CLEAN_WINDOWS_PREFLIGHT.ps1",
  "RUN_CLEAN_WINDOWS_PREFLIGHT.cmd",
  "README.txt",
  "VERIFY_HASHES.ps1",
]);

if (!argSet.has("--no-zip")) {
  compressKit(kitRoot, zipPath);
}

console.log("Tauri clean Windows acceptance kit ready:");
console.log(`- Folder: ${kitRoot}`);
if (!argSet.has("--no-zip")) {
  console.log(`- Zip: ${zipPath}`);
}
console.log("- Hashes: SHA256SUMS.txt");

function getOutputPath() {
  const explicitOut = getArgValue("--out");
  if (explicitOut) {
    return path.isAbsolute(explicitOut) ? explicitOut : path.join(repoRoot, explicitOut);
  }

  return path.join(repoRoot, "release", `minflow-tauri-clean-windows-${formatTimestamp(new Date())}`);
}

function getArgValue(name) {
  const index = args.indexOf(name);
  if (index < 0) return null;

  const value = args[index + 1];
  assert(value && !value.startsWith("--"), `Missing value for ${name}.`);
  return value;
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(repoRoot, relativePath), "utf8"));
}

function assertFile(filePath, minimumSizeBytes, label) {
  assert(existsSync(filePath), `${label} is missing: ${filePath}`);
  const stats = statSync(filePath);
  assert(stats.isFile(), `${label} is not a file: ${filePath}`);
  assert(stats.size >= minimumSizeBytes, `${label} is unexpectedly small: ${stats.size} bytes`);
}

async function writeSha256Sums(fileNames) {
  const lines = [];
  for (const fileName of fileNames) {
    const hash = await sha256File(path.join(kitRoot, fileName));
    lines.push(`${hash}  ${fileName}`);
  }

  await writeFile(path.join(kitRoot, "SHA256SUMS.txt"), `${lines.join("\r\n")}\r\n`, "ascii");
}

async function sha256File(filePath) {
  const buffer = await readFile(filePath);
  return createHash("sha256").update(buffer).digest("hex").toUpperCase();
}

function compressKit(sourceDir, destinationZip) {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    `Compress-Archive -Path ${quotePowerShellPath(path.join(sourceDir, "*"))} -DestinationPath ${quotePowerShellPath(destinationZip)} -Force`,
  ].join("; ");

  for (let attempt = 1; attempt <= 6; attempt += 1) {
    rmSync(destinationZip, { force: true });
    const result = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command],
      {
        cwd: repoRoot,
        stdio: "inherit",
      },
    );

    if (result.status === 0) {
      assertFile(destinationZip, 1024 * 1024, "acceptance kit zip");
      return;
    }

    if (attempt < 6) {
      console.warn(`Acceptance kit compression failed on attempt ${attempt}/6; retrying after the file lock clears.`);
      sleepSync(1_500);
    }
  }

  throw new Error(`Failed to create zip package after 6 attempts: ${destinationZip}`);
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function quotePowerShellPath(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

function buildReadme(installerFileName) {
  return [
    "Minflow Tauri / WebView2 Windows acceptance kit",
    "",
    "Copy this whole folder to the target Windows computer.",
    "Do not copy .env files, project data, logs, generated images, or private API keys.",
    "",
    "Files:",
    "- minflow.exe: portable desktop app",
    `- ${installerFileName}: NSIS installer`,
    "- SHA256SUMS.txt: hashes for copied files",
    "- VERIFY_HASHES.ps1: hash verification helper",
    "- RUN_CLEAN_WINDOWS_PREFLIGHT.cmd: one-click isolated portable launch check",
    "- CLEAN_WINDOWS_PREFLIGHT.ps1: dependency-free portable launch check",
    "- TAURI_CLEAN_WINDOWS_SMOKE.md: acceptance checklist",
    "",
    "Test order:",
    "1. Double-click RUN_CLEAN_WINDOWS_PREFLIGHT.cmd.",
    "2. Confirm MINFLOW_CLEAN_WINDOWS_PREFLIGHT_RESULT.json says passed.",
    "3. Run the installer and launch installed Minflow.",
    "4. Follow TAURI_CLEAN_WINDOWS_SMOKE.md for feature acceptance.",
    "",
    "The build is accepted only after launch, project save/restore, API settings, model fetch, image generation, media restore, and canvas interactivity pass on the target computer.",
    "",
  ].join("\r\n");
}

function buildPreflightCommand() {
  return [
    "@echo off",
    "setlocal",
    'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0CLEAN_WINDOWS_PREFLIGHT.ps1"',
    'set "EXIT_CODE=%ERRORLEVEL%"',
    "echo.",
    'if "%EXIT_CODE%"=="0" (',
    "  echo Minflow portable preflight passed.",
    ") else (",
    "  echo Minflow portable preflight failed. See the JSON result in this folder.",
    ")",
    "pause",
    'exit /b %EXIT_CODE%',
    "",
  ].join("\r\n");
}

function buildVerifyScript() {
  return [
    "$ErrorActionPreference = 'Stop'",
    "$root = Split-Path -Parent $MyInvocation.MyCommand.Path",
    "$sumFile = Join-Path $root 'SHA256SUMS.txt'",
    "if (-not (Test-Path -LiteralPath $sumFile)) { throw 'SHA256SUMS.txt not found.' }",
    "$failed = $false",
    "foreach ($line in Get-Content -LiteralPath $sumFile) {",
    "  if ([string]::IsNullOrWhiteSpace($line)) { continue }",
    "  $parts = $line -split '\\s+', 2",
    "  if ($parts.Count -ne 2) { throw \"Invalid hash line: $line\" }",
    "  $expected = $parts[0].Trim().ToUpperInvariant()",
    "  $name = $parts[1].Trim()",
    "  $path = Join-Path $root $name",
    "  if (-not (Test-Path -LiteralPath $path)) {",
    "    Write-Host \"MISSING  $name\" -ForegroundColor Red",
    "    $failed = $true",
    "    continue",
    "  }",
    "  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToUpperInvariant()",
    "  if ($actual -eq $expected) {",
    "    Write-Host \"OK       $name\" -ForegroundColor Green",
    "  } else {",
    "    Write-Host \"FAILED   $name\" -ForegroundColor Red",
    "    Write-Host \"Expected $expected\"",
    "    Write-Host \"Actual   $actual\"",
    "    $failed = $true",
    "  }",
    "}",
    "if ($failed) { exit 1 }",
    "Write-Host 'All release kit hashes match.' -ForegroundColor Green",
    "",
  ].join("\r\n");
}

function formatTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
