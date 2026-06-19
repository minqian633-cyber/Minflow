import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const args = process.argv.slice(2);
const releaseExe = resolveExePath();
const smokeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-release-launch-smoke");
const runRoot = path.join(smokeRoot, `run-${Date.now()}`);
const appDataRoot = path.join(runRoot, "Roaming");
const localAppDataRoot = path.join(runRoot, "Local");
const dataRoot = path.join(appDataRoot, "MinflowTauriSpike");

if (process.platform !== "win32") {
  throw new Error("Tauri release launch smoke is Windows-only because it starts minflow.exe.");
}

assertFile(releaseExe, 5 * 1024 * 1024, "Tauri release executable");

mkdirSync(appDataRoot, { recursive: true });
mkdirSync(localAppDataRoot, { recursive: true });

const startedAt = Date.now();
const child = spawn(releaseExe, [], {
  cwd: path.dirname(releaseExe),
  env: {
    ...process.env,
    APPDATA: appDataRoot,
    LOCALAPPDATA: localAppDataRoot,
  },
  windowsHide: false,
  stdio: "ignore",
});

let exitStatus = null;
let smokePassed = false;
child.on("exit", (code, signal) => {
  exitStatus = { code, signal };
});

try {
  const windowState = await waitForWindow(child.pid, 30_000);
  const windowReadyMs = Date.now() - startedAt;
  const dataDirs = await waitForDataDirs(dataRoot, ["projects", "settings"], 30_000);
  const dataReadyMs = Date.now() - startedAt;

  console.log("Tauri release launch smoke passed:");
  console.log(`- executable: ${releaseExe}`);
  console.log(`- pid: ${child.pid}`);
  console.log(`- windowTitle: ${windowState.mainWindowTitle}`);
  console.log(`- responding: ${windowState.responding}`);
  console.log(`- windowReadyMs: ${windowReadyMs}`);
  console.log(`- dataReadyMs: ${dataReadyMs}`);
  console.log(`- isolatedDataRoot: ${dataRoot}`);
  console.log(`- dataDirs: ${dataDirs.join(", ")}`);
  smokePassed = true;
} catch (error) {
  console.error(`Tauri release launch smoke failed. Isolated data was kept at: ${runRoot}`);
  throw error;
} finally {
  await stopProcess(child.pid);
  if (!exitStatus) {
    await sleep(500);
  }
  if (smokePassed) {
    rmSync(runRoot, { recursive: true, force: true });
  }
}

async function waitForWindow(pid, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    assertProcessStillRunning();
    const state = await readWindowState(pid);
    if (state?.mainWindowTitle === "Minflow" && state.responding === true) {
      return state;
    }

    await sleep(500);
  }

  throw new Error(`Timed out waiting for a responsive Minflow window for pid ${pid}.`);
}

async function waitForDataDirs(root, expectedDirs, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    assertProcessStillRunning();
    if (existsSync(root)) {
      const dirs = readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      if (expectedDirs.every((name) => dirs.includes(name))) {
        return dirs;
      }
    }

    await sleep(500);
  }

  throw new Error(`Timed out waiting for desktop data directories under ${root}.`);
}

async function readWindowState(pid) {
  const command = [
    "$ErrorActionPreference = 'Stop';",
    `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue;`,
    "if ($null -eq $p) {",
    "  '{\"exists\":false}'",
    "} else {",
    "  [PSCustomObject]@{",
    "    exists = $true;",
    "    id = $p.Id;",
    "    processName = $p.ProcessName;",
    "    mainWindowTitle = $p.MainWindowTitle;",
    "    responding = $p.Responding",
    "  } | ConvertTo-Json -Compress",
    "}",
  ].join(" ");

  const output = await runPowerShell(command);
  const trimmed = output.trim();
  return trimmed ? JSON.parse(trimmed) : null;
}

async function stopProcess(pid) {
  if (!pid) {
    return;
  }

  try {
    await runPowerShell(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`);
  } catch {
    // The process may already have exited after the smoke check.
  }
}

async function runPowerShell(command) {
  return new Promise((resolve, reject) => {
    const childProcess = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command],
      {
        cwd: repoRoot,
        windowsHide: true,
      },
    );

    let stdout = "";
    let stderr = "";
    childProcess.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    childProcess.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    childProcess.on("error", reject);
    childProcess.on("close", (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }

      reject(new Error(`PowerShell exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

function assertProcessStillRunning() {
  if (exitStatus) {
    throw new Error(
      `minflow.exe exited before smoke passed: code=${exitStatus.code}, signal=${exitStatus.signal}`,
    );
  }
}

function assertFile(filePath, minimumSizeBytes, label) {
  if (!existsSync(filePath)) {
    throw new Error(`${label} is missing: ${filePath}`);
  }

  const stats = statSync(filePath);
  if (!stats.isFile()) {
    throw new Error(`${label} is not a file: ${filePath}`);
  }
  if (stats.size < minimumSizeBytes) {
    throw new Error(`${label} is unexpectedly small: ${stats.size} bytes`);
  }
}

function resolveExePath() {
  const explicitExe = getArgValue("--exe");
  if (!explicitExe) {
    return path.join(repoRoot, "src-tauri", "target", "release", "minflow.exe");
  }

  return path.isAbsolute(explicitExe) ? explicitExe : path.join(repoRoot, explicitExe);
}

function getArgValue(name) {
  const index = args.indexOf(name);
  if (index < 0) return null;

  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${name}.`);
  }

  return value;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
