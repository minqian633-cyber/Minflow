import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const releaseExe = path.join(repoRoot, "src-tauri", "target", "release", "minflow.exe");
const smokeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-release-live-smoke");
const runRoot = path.join(smokeRoot, `run-${Date.now()}`);
const appDataRoot = path.join(runRoot, "Roaming");
const localAppDataRoot = path.join(runRoot, "Local");
const outputPath = path.join(runRoot, "release-smoke-result.json");

const requiredEnv = [
  "MINFLOW_LIVE_API_BASE",
  "MINFLOW_LIVE_API_KEY",
  "MINFLOW_LIVE_IMAGE_MODEL",
  "MINFLOW_LIVE_REASON_MODEL",
];

if (process.platform !== "win32") {
  throw new Error("Tauri release live smoke is Windows-only because it starts minflow.exe.");
}

for (const name of requiredEnv) {
  if (!String(process.env[name] ?? "").trim()) {
    throw new Error(`${name} is required for release live smoke validation.`);
  }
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
    MINFLOW_TAURI_RELEASE_SMOKE: "1",
    MINFLOW_TAURI_RELEASE_SMOKE_OUTPUT: outputPath,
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
  const windowState = await waitForWindow(child.pid, 30_000).catch((error) => ({
    mainWindowTitle: "not-observed",
    responding: "not-observed",
    probeWarning: error instanceof Error ? error.message : String(error),
  }));
  const responsiveness = createResponsivenessTracker();
  const result = await waitForSmokeResult(outputPath, 8 * 60_000, child.pid, responsiveness);
  const elapsedMs = Date.now() - startedAt;

  if (!result.enabled) {
    throw new Error("Release smoke command reported disabled even though the smoke environment was set.");
  }
  if (!result.ok) {
    throw new Error(`Release smoke failed: ${result.error ?? "unknown error"}`);
  }

  const dataDirs = existingDirs(path.join(appDataRoot, "MinflowTauriSpike"));
  console.log("Tauri release live smoke passed:");
  console.log(`- executable: ${releaseExe}`);
  console.log(`- pid: ${child.pid}`);
  console.log(`- windowTitle: ${windowState.mainWindowTitle}`);
  console.log(`- responding: ${windowState.responding}`);
  if (windowState.probeWarning) {
    console.log(`- windowProbeWarning: ${windowState.probeWarning}`);
  }
  console.log(`- responsivenessSamples: ${responsiveness.samples}`);
  console.log(`- nonResponsiveSamples: ${responsiveness.nonResponsiveSamples}`);
  console.log(`- maxConsecutiveNonResponsiveMs: ${responsiveness.maxConsecutive * 500}`);
  console.log(`- elapsedMs: ${elapsedMs}`);
  console.log(`- commandElapsedMs: ${result.elapsedMs}`);
  console.log(`- modelCount: ${result.modelCount}`);
  console.log(`- imageModel: ${result.imageModel}`);
  console.log(`- imageDimensions: ${result.imageWidth}x${result.imageHeight}`);
  console.log(`- imageBytes: ${result.imageBytes}`);
  console.log(`- projectId: ${result.projectId}`);
  console.log(`- mediaRef: ${result.mediaRef}`);
  console.log(`- steps: ${result.steps.join(", ")}`);
  console.log(`- dataDirs: ${dataDirs.join(", ")}`);
  smokePassed = true;
} catch (error) {
  console.error(`Tauri release live smoke failed. Isolated data was kept at: ${runRoot}`);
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

async function waitForSmokeResult(filePath, timeoutMs, pid, responsiveness) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    assertProcessStillRunning();
    await assertWindowResponsive(pid, responsiveness);
    if (existsSync(filePath)) {
      const raw = readFileSync(filePath, "utf8");
      if (raw.trim()) {
        return JSON.parse(raw);
      }
    }
    await sleep(500);
  }

  throw new Error(`Timed out waiting for release smoke result: ${filePath}`);
}

function createResponsivenessTracker() {
  return {
    samples: 0,
    nonResponsiveSamples: 0,
    consecutive: 0,
    maxConsecutive: 0,
  };
}

async function assertWindowResponsive(pid, tracker) {
  const state = await readWindowState(pid);
  if (state?.mainWindowTitle !== "Minflow") {
    return;
  }

  tracker.samples += 1;
  if (state.responding === false) {
    tracker.nonResponsiveSamples += 1;
    tracker.consecutive += 1;
    tracker.maxConsecutive = Math.max(tracker.maxConsecutive, tracker.consecutive);
    if (tracker.consecutive >= 10) {
      throw new Error(
        `Minflow window became unresponsive during live generation for at least ${
          tracker.consecutive * 500
        }ms.`,
      );
    }
    return;
  }

  tracker.consecutive = 0;
}

async function waitForWindow(pid, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    assertProcessStillRunning();
    const state = await readWindowState(pid);
    if (state?.mainWindowTitle === "Minflow" && state.responding === true) {
      return state;
    }

    await sleep(500);
  }

  throw new Error(`Timed out waiting for a responsive Minflow window for pid ${pid}.`);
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

function existingDirs(root) {
  if (!existsSync(root)) {
    return [];
  }

  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
