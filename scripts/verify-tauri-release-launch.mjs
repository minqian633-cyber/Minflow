import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import net from "node:net";
import path from "node:path";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const args = process.argv.slice(2);
const releaseExe = resolveExePath();
const shouldConnectCdp = args.includes("--cdp-connect");
const smokeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-release-launch-smoke");
const runRoot = path.join(smokeRoot, `run-${Date.now()}`);
const appDataRoot = path.join(runRoot, "Roaming");
const localAppDataRoot = path.join(runRoot, "Local");
const dataRoot = path.join(appDataRoot, "MinflowTauriSpike");
const debugPort = await getFreePort();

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
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
    WEBVIEW2_USER_DATA_FOLDER: path.join(localAppDataRoot, "WebView2UserData"),
  },
  windowsHide: false,
  stdio: "ignore",
});

let exitStatus = null;
let smokePassed = false;
let browser = null;
child.on("exit", (code, signal) => {
  exitStatus = { code, signal };
});

try {
  const cdpProbe = shouldConnectCdp ? await connectToWebViewAndReadPage(debugPort) : null;
  const devToolsState = cdpProbe?.devToolsState ?? (await waitForDevTools(debugPort, 60_000));
  const devToolsReadyMs = Date.now() - startedAt;
  const windowState = await waitForWindow(child.pid, 10_000).catch((error) => ({
    probeWarning: error instanceof Error ? error.message : String(error),
  }));
  const dataDirProbe = await waitForDataDirs(dataRoot, ["projects", "settings"], 5_000)
    .then((dirs) => ({ dirs, warning: null }))
    .catch((error) => ({
      dirs: listExistingDataDirs(dataRoot),
      warning: error instanceof Error ? error.message : String(error),
    }));
  const dataReadyMs = Date.now() - startedAt;

  console.log("Tauri release launch smoke passed:");
  console.log(`- executable: ${releaseExe}`);
  console.log(`- pid: ${child.pid}`);
  console.log(`- devToolsReadyMs: ${devToolsReadyMs}`);
  console.log(`- devToolsBrowser: ${devToolsState.Browser ?? "unknown"}`);
  if (cdpProbe) {
    console.log(`- cdpPageTitle: ${cdpProbe.title || "untitled"}`);
    console.log(`- cdpPageUrl: ${cdpProbe.url || "unknown"}`);
  }
  console.log(`- windowTitle: ${windowState.mainWindowTitle ?? "not-observed"}`);
  console.log(`- responding: ${windowState.responding ?? "not-observed"}`);
  if (windowState.probeWarning) {
    console.log(`- windowProbeWarning: ${windowState.probeWarning}`);
  }
  console.log(`- dataReadyMs: ${dataReadyMs}`);
  console.log(`- isolatedDataRoot: ${dataRoot}`);
  console.log(`- dataDirs: ${dataDirProbe.dirs.length ? dataDirProbe.dirs.join(", ") : "not-created-yet"}`);
  if (dataDirProbe.warning) {
    console.log(`- dataDirProbeWarning: ${dataDirProbe.warning}`);
  }
  smokePassed = true;
} catch (error) {
  console.error(`Tauri release launch smoke failed. Isolated data was kept at: ${runRoot}`);
  console.error(`Reason: ${describeError(error)}`);
  const failureWindowState = await readWindowState(child.pid).catch((probeError) => ({
    probeWarning: describeError(probeError),
  }));
  console.error(
    `Window at failure: title=${failureWindowState?.mainWindowTitle ?? "not-observed"}, responding=${
      failureWindowState?.responding ?? "not-observed"
    }`,
  );
  if (failureWindowState?.probeWarning) {
    console.error(`Window probe at failure: ${failureWindowState.probeWarning}`);
  }
  const failureDataDirs = listExistingDataDirs(dataRoot);
  console.error(`Data dirs at failure: ${failureDataDirs.length ? failureDataDirs.join(", ") : "not-created-yet"}`);
  process.exitCode = 1;
} finally {
  await closeBrowser(browser);
  await stopProcess(child.pid);
  if (!exitStatus) {
    await sleep(500);
  }
  if (smokePassed) {
    await removeRunRootWithRetries(runRoot);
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

async function waitForDevTools(port, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    assertProcessStillRunning();
    try {
      return await readDevToolsVersion(port);
    } catch {
      // WebView2 is still starting.
    }

    await sleep(250);
  }

  throw new Error(`Timed out waiting for WebView2 DevTools on port ${port}.`);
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

function listExistingDataDirs(root) {
  if (!existsSync(root)) {
    return [];
  }

  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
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

async function connectToWebViewAndReadPage(port) {
  const httpEndpoint = `http://127.0.0.1:${port}`;
  const { chromium } = await loadPlaywright();
  const startedAt = Date.now();
  let lastError = null;
  while (Date.now() - startedAt < 90_000) {
    assertProcessStillRunning();
    try {
      const devToolsState = await readDevToolsVersion(port);
      browser = await chromium.connectOverCDP(httpEndpoint, { timeout: 2_000 });
      const page = await getFirstWebViewPage(browser);
      return {
        devToolsState,
        title: await page.title().catch(() => ""),
        url: page.url(),
      };
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }

  const suffix = lastError ? ` Last error: ${describeError(lastError)}` : "";
  throw new Error(`Timed out connecting to WebView2 DevTools at ${httpEndpoint}.${suffix}`);
}

async function getFirstWebViewPage(connectedBrowser) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 60_000) {
    assertProcessStillRunning();
    for (const context of connectedBrowser.contexts()) {
      const pages = context.pages();
      if (pages.length > 0) {
        const page = pages[0];
        await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => undefined);
        return page;
      }
    }
    await sleep(250);
  }

  throw new Error("Timed out waiting for the WebView2 page from the final EXE.");
}

async function removeRunRootWithRetries(targetPath) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      rmSync(targetPath, { recursive: true, force: true });
      return true;
    } catch {
      await sleep(500);
    }
  }

  console.warn(`Tauri release launch smoke passed, but cleanup was kept for inspection: ${targetPath}`);
  return false;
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
    const timer = setTimeout(() => {
      childProcess.kill();
      reject(new Error(`PowerShell timed out while running: ${command}`));
    }, 10_000);
    childProcess.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    childProcess.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    childProcess.on("error", reject);
    childProcess.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
        return;
      }

      reject(new Error(`PowerShell exited with code ${code}: ${stderr.trim()}`));
    });
  });
}

async function closeBrowser(instance) {
  if (!instance) {
    return;
  }

  await withTimeout(instance.close(), 5_000, "closing WebView2 CDP browser").catch(() => undefined);
}

async function withTimeout(promise, timeoutMs, label) {
  let timer = null;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out while ${label}.`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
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

async function getFreePort() {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const port = 45_000 + Math.floor(Math.random() * 16_000);
    if (await canBindPort(port)) {
      return port;
    }
  }

  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (!address || typeof address === "string") {
          reject(new Error("Unable to reserve a local debug port."));
          return;
        }
        resolve(address.port);
      });
    });
  });
}

async function canBindPort(port) {
  return await new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true));
    });
  });
}

async function readDevToolsVersion(port) {
  let response = null;
  try {
    response = await fetch(`http://127.0.0.1:${port}/json/version`);
  } catch (error) {
    throw new Error(`WebView2 DevTools version probe failed: ${describeError(error)}`);
  }
  if (!response.ok) {
    throw new Error(`WebView2 DevTools version probe returned HTTP ${response.status}.`);
  }
  return await response.json();
}

async function loadPlaywright() {
  try {
    requireFromScript.resolve("playwright");
    return await import("playwright");
  } catch {
    throw new Error(
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-release-cdp-launch`.",
    );
  }
}

function describeError(error) {
  if (!(error instanceof Error)) {
    return String(error);
  }

  const cause = error.cause;
  if (cause && typeof cause === "object" && "code" in cause) {
    const code = "code" in cause ? cause.code : "unknown";
    const address = "address" in cause ? cause.address : "unknown-host";
    const port = "port" in cause ? cause.port : "unknown-port";
    return `${error.message} (${code} ${address}:${port})`;
  }

  return error.message;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
