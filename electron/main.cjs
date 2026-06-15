const { app, BrowserWindow, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const DEFAULT_PORT = 3020;
const START_PATH = "/canvas/projects";
const LOCAL_HOST = "127.0.0.1";
const STARTUP_TIMEOUT_MS = 60_000;

let mainWindow = null;
let nextServerProcess = null;
let nextServerLogPath = null;

function isDevMode() {
  return !app.isPackaged || process.env.MINFLOW_ELECTRON_DEV === "1";
}

function buildLocalUrl(port) {
  return `http://${LOCAL_HOST}:${port}${START_PATH}`;
}

function isLocalMinflowUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" && parsed.hostname === LOCAL_HOST;
  } catch {
    return false;
  }
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once("error", () => resolve(false));
    server.once("listening", () => {
      server.close(() => resolve(true));
    });
    server.listen(port, LOCAL_HOST);
  });
}

async function findAvailablePort(startPort) {
  for (let port = startPort; port < startPort + 50; port += 1) {
    if (await isPortAvailable(port)) return port;
  }

  throw new Error(`No available local port found from ${startPort} to ${startPort + 49}.`);
}

function waitForHttp(url, timeoutMs) {
  const startedAt = Date.now();

  return new Promise((resolve, reject) => {
    function check() {
      const request = http.get(url, (response) => {
        response.resume();
        if ((response.statusCode ?? 500) < 500) {
          resolve();
          return;
        }

        retry();
      });

      request.setTimeout(1500, () => {
        request.destroy();
        retry();
      });

      request.once("error", retry);
    }

    function retry() {
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error(`Timed out waiting for ${url}.`));
        return;
      }

      setTimeout(check, 250);
    }

    check();
  });
}

function resolveProductionDataRoot() {
  const explicitDataRoot = process.env.MINFLOW_DATA_ROOT?.trim();
  if (explicitDataRoot) return path.resolve(explicitDataRoot);

  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR?.trim();
  if (portableDir) return path.join(portableDir, "data");

  const portableFile = process.env.PORTABLE_EXECUTABLE_FILE?.trim();
  if (portableFile) return path.join(path.dirname(portableFile), "data");

  const adjacentDataRoot = path.join(path.dirname(process.execPath), "data");
  if (fs.existsSync(adjacentDataRoot)) return adjacentDataRoot;

  return path.join(app.getPath("userData"), "data");
}

async function ensureProductionDataDirs(dataRoot) {
  await fs.promises.mkdir(path.join(dataRoot, "projects"), { recursive: true });
}

async function appendDesktopLog(message) {
  if (!nextServerLogPath) return;

  const line = `[${new Date().toISOString()}] ${message}\n`;
  await fs.promises.appendFile(nextServerLogPath, line, "utf8").catch(() => undefined);
}

function appendDesktopLogSync(message) {
  if (!nextServerLogPath) return;

  try {
    fs.appendFileSync(nextServerLogPath, `[${new Date().toISOString()}] ${message}\n`, "utf8");
  } catch {
    // Startup logging must never block app shutdown.
  }
}

function resolveStandaloneDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "standalone")
    : path.join(app.getAppPath(), ".next", "standalone");
}

async function startStandaloneServer() {
  const port = await findAvailablePort(DEFAULT_PORT);
  const dataRoot = resolveProductionDataRoot();
  const standaloneDir = resolveStandaloneDir();
  const serverEntry = path.join(standaloneDir, "server.js");
  const logDir = path.join(dataRoot, "logs");

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Missing Next standalone server: ${serverEntry}`);
  }

  await ensureProductionDataDirs(dataRoot);
  await fs.promises.mkdir(logDir, { recursive: true });
  nextServerLogPath = path.join(logDir, "desktop.log");
  await appendDesktopLog(`Starting Minflow standalone server on ${LOCAL_HOST}:${port}`);
  await appendDesktopLog(`Standalone dir: ${standaloneDir}`);
  await appendDesktopLog(`Data root: ${dataRoot}`);

  nextServerProcess = spawn(process.execPath, [serverEntry], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      HOSTNAME: LOCAL_HOST,
      MINFLOW_DATA_ROOT: dataRoot,
      NODE_ENV: "production",
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  nextServerProcess.stdout?.on("data", (chunk) => {
    appendDesktopLogSync(`[server stdout] ${chunk.toString().trimEnd()}`);
  });

  nextServerProcess.stderr?.on("data", (chunk) => {
    appendDesktopLogSync(`[server stderr] ${chunk.toString().trimEnd()}`);
  });

  nextServerProcess.once("error", (error) => {
    appendDesktopLogSync(`[server error] ${error instanceof Error ? error.stack || error.message : String(error)}`);
  });

  nextServerProcess.once("exit", () => {
    appendDesktopLogSync("[server exit] Minflow standalone server exited.");
    nextServerProcess = null;
  });

  const url = buildLocalUrl(port);
  try {
    await waitForHttp(url, STARTUP_TIMEOUT_MS);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`${detail} Check desktop log: ${nextServerLogPath}`);
  }

  return url;
}

async function resolveStartUrl() {
  if (isDevMode()) {
    return process.env.MINFLOW_ELECTRON_DEV_SERVER_URL || buildLocalUrl(DEFAULT_PORT);
  }

  return startStandaloneServer();
}

async function createMainWindow() {
  const startUrl = await resolveStartUrl();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1100,
    minHeight: 720,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isLocalMinflowUrl(url)) {
      shell.openExternal(url).catch(() => undefined);
    }

    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isLocalMinflowUrl(url)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => undefined);
    }
  });

  await mainWindow.loadURL(startUrl);
}

function stopStandaloneServer() {
  if (!nextServerProcess) return;

  const serverProcess = nextServerProcess;
  nextServerProcess = null;
  serverProcess.kill();
}

app.whenReady().then(() => {
  createMainWindow().catch((error) => {
    dialog.showErrorBox("Minflow failed to start", error instanceof Error ? error.message : String(error));
    stopStandaloneServer();
    app.quit();
  });
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow().catch((error) => {
      dialog.showErrorBox("Minflow failed to start", error instanceof Error ? error.message : String(error));
    });
  }
});

app.on("before-quit", stopStandaloneServer);

app.on("window-all-closed", () => {
  stopStandaloneServer();
  app.quit();
});
