// Final EXE asset/history desktop smoke.
// It starts the real Tauri/WebView2 executable with isolated APPDATA, seeds
// mediaRef-backed asset/history records, and verifies UI image display plus
// desktop downloads without touching the user's local Minflow data.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import path from "node:path";
import { deflateSync } from "node:zlib";

const repoRoot = process.cwd();
const requireFromScript = createRequire(import.meta.url);
const releaseExe = path.join(repoRoot, "src-tauri", "target", "release", "minflow.exe");
const smokeRoot = path.join(repoRoot, ".codex-runlogs", "tauri-release-asset-history-ui-smoke");
const runRoot = path.join(smokeRoot, `run-${Date.now()}`);
const roamingRoot = path.join(runRoot, "Roaming");
const localAppDataRoot = path.join(runRoot, "Local");
const appDataRoot = path.join(roamingRoot, "MinflowTauriSpike");
const projectId = "release-asset-history-ui-project";
const projectName = "Release Asset History UI Smoke";
const assetId = "release-asset-history-ui-asset";
const historyId = "release-asset-history-ui-history";
const assetName = "Release Asset UI Source";
const historyTitle = "Release History UI Result";
const assetMediaRef = "assets/originals/release-asset-history-ui-asset.png";
const historyMediaRef = "history/originals/release-asset-history-ui-history.png";
const assetFilePath = path.join(appDataRoot, ...assetMediaRef.split("/"));
const historyFilePath = path.join(appDataRoot, ...historyMediaRef.split("/"));
const projectPath = path.join(appDataRoot, "projects", `${projectId}.json`);
const assetHistoryRoot = path.join(appDataRoot, "asset-history");
const downloadsDir = path.join(appDataRoot, "downloads");
const keepRunRoot = process.argv.includes("--keep");
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value >>> 0;
});

if (process.platform !== "win32") {
  throw new Error("Tauri release asset/history UI smoke is Windows-only because it starts minflow.exe.");
}

assertFile(releaseExe, 5 * 1024 * 1024, "Tauri release executable");
prepareSeedData();
logStep("Seeded isolated project, asset library, history, and mediaRef files");

const { chromium } = await loadPlaywright();
let browser = null;
let app = null;
let smokePassed = false;

try {
  logStep("Launching final release EXE");
  app = await launchReleaseExe();
  logStep("Connecting to final EXE WebView2");
  browser = await connectToWebView(app.debugPort, app.getExitStatus);
  const page = await getFirstWebViewPage(browser);
  const diagnostics = collectPageDiagnostics(page);

  logStep("Opening seeded project");
  await openSeedProject(page);
  await assertCanvasReady(page);

  logStep("Verifying asset library image display and desktop download");
  await openDockModal(page, "assets", "workflow-assets-modal");
  await assertPanelImageVisible(page, "workflow-asset-card", assetName, "asset card");
  await openCardPreview(page, "workflow-asset-card", "workflow-asset-preview-trigger", assetName);
  await assertPreviewImageVisible(page, "workflow-asset-preview", "asset preview");
  const downloadsBeforeAsset = listDownloadFiles();
  await clickPreviewDownload(page, "workflow-asset-preview", "asset preview");
  const assetDownload = await waitForNewDownload(downloadsBeforeAsset, 30_000);
  assertFile(assetDownload, 1024, "Downloaded asset image");
  await closePreview(page, "workflow-asset-preview");
  await closeDockModal(page, "workflow-assets-modal");

  logStep("Verifying history image display and desktop download");
  await openDockModal(page, "history", "workflow-history-modal");
  await assertPanelImageVisible(page, "workflow-history-card", null, "history card");
  await openCardPreview(page, "workflow-history-card", "workflow-history-preview-trigger", null);
  await assertPreviewImageVisible(page, "workflow-history-preview", "history preview");
  const downloadsBeforeHistory = listDownloadFiles();
  await clickPreviewDownload(page, "workflow-history-preview", "history preview");
  const historyDownload = await waitForNewDownload(downloadsBeforeHistory, 30_000);
  assertFile(historyDownload, 1024, "Downloaded history image");

  assert(
    diagnostics.errors.length === 0,
    `Page errors during release asset/history UI smoke:\n${diagnostics.errors.join("\n")}`,
  );

  smokePassed = true;
  console.log("Tauri release asset/history UI smoke passed:");
  console.log(`- executable: ${releaseExe}`);
  console.log(`- assetMediaRef: ${assetMediaRef}`);
  console.log(`- historyMediaRef: ${historyMediaRef}`);
  console.log(`- assetDownload: ${assetDownload}`);
  console.log(`- historyDownload: ${historyDownload}`);
  console.log(`- warnings: ${diagnostics.warnings.length}`);
  if (diagnostics.warnings.length > 0) {
    console.log("- warningDetails:");
    for (const warning of diagnostics.warnings.slice(0, 8)) {
      console.log(`  - ${warning}`);
    }
    if (diagnostics.warnings.length > 8) {
      console.log(`  - ... ${diagnostics.warnings.length - 8} more warning(s) omitted`);
    }
  }
} catch (error) {
  console.error(`Tauri release asset/history UI smoke failed. Isolated data was kept at: ${runRoot}`);
  throw error;
} finally {
  await browser?.close().catch(() => undefined);
  if (app?.pid) {
    await stopProcess(app.pid);
  }

  if (smokePassed && !keepRunRoot) {
    const removed = await removeRunRootWithRetries(runRoot);
    if (!removed) {
      console.warn(`Tauri release asset/history UI smoke passed, but cleanup was kept for inspection: ${runRoot}`);
    }
  }
}

function prepareSeedData() {
  const now = new Date().toISOString();
  const assetImage = createPngBuffer(512, 384, "asset");
  const historyImage = createPngBuffer(512, 384, "history");

  mkdirSync(path.dirname(assetFilePath), { recursive: true });
  mkdirSync(path.dirname(historyFilePath), { recursive: true });
  mkdirSync(path.dirname(projectPath), { recursive: true });
  mkdirSync(assetHistoryRoot, { recursive: true });
  writeFileSync(assetFilePath, assetImage);
  writeFileSync(historyFilePath, historyImage);
  writeJson(projectPath, createSeedProject(now));
  writeJson(path.join(assetHistoryRoot, "assets.json"), [createSeedAsset(now, assetImage.length)]);
  writeJson(path.join(assetHistoryRoot, "history.json"), [createSeedHistory(now, historyImage.length)]);
  writeJson(path.join(assetHistoryRoot, "usage.json"), []);
}

function createSeedProject(now) {
  const document = {
    version: 1,
    id: projectId,
    name: projectName,
    updatedAt: now,
    nodes: [
      {
        id: "image-release-asset-history-ui",
        type: "workflowNode",
        position: { x: 280, y: 150 },
        data: {
          kind: "image",
          title: "Image",
          eyebrow: "Image",
          status: "idle",
          params: {
            prompt: "Seed project for asset/history desktop UI smoke.",
            model: "release-asset-history-ui-model",
            providerId: "",
            aspectRatio: "1:1",
            quality: "high",
            resolution: "2k",
            cameraControl: false,
            panorama: false,
            multiplier: "1x",
          },
          references: [],
          suggestions: [],
          inputs: [
            {
              id: "upstream",
              label: "Reference",
              kind: "any",
              multiple: true,
              required: false,
              sourceNodeIds: [],
            },
          ],
          outputs: [
            {
              id: "image",
              label: "Image result",
              kind: "image",
              artifactIds: [],
            },
          ],
          artifacts: [],
          history: [],
        },
      },
    ],
    edges: [],
    canvasGroups: [],
    canvasAssetRefs: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  };

  return {
    meta: {
      id: projectId,
      name: projectName,
      createdAt: now,
      updatedAt: now,
    },
    document,
  };
}

function createSeedAsset(now, sizeBytes) {
  return {
    id: assetId,
    userId: "user_001",
    projectId,
    canvasId: projectId,
    name: assetName,
    description: "Seeded mediaRef asset for release desktop UI smoke.",
    mediaType: "image",
    category: "object",
    scope: "personal",
    source: "upload",
    url: assetMediaRef,
    thumbnailUrl: assetMediaRef,
    previewUrl: assetMediaRef,
    mediaRef: assetMediaRef,
    thumbnailRef: assetMediaRef,
    previewRef: assetMediaRef,
    mimeType: "image/png",
    fileExt: "png",
    sizeBytes,
    width: 512,
    height: 384,
    tags: ["release-smoke"],
    isFavorite: false,
    isDeleted: false,
    sourceHistoryId: null,
    sourceRunId: null,
    sourceNodeId: null,
    sourceAssetId: null,
    usedCount: 0,
    lastUsedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    metadata: {
      prompt: "release asset ui smoke",
      modelName: "release-smoke-model",
    },
  };
}

function createSeedHistory(now, sizeBytes) {
  return {
    id: historyId,
    userId: "user_001",
    projectId,
    canvasId: projectId,
    mediaType: "image",
    status: "success",
    source: "text_to_image",
    title: historyTitle,
    url: historyMediaRef,
    thumbnailUrl: historyMediaRef,
    previewUrl: historyMediaRef,
    mediaRef: historyMediaRef,
    thumbnailRef: historyMediaRef,
    previewRef: historyMediaRef,
    mimeType: "image/png",
    sizeBytes,
    nodeId: "image-release-asset-history-ui",
    runId: "run-release-asset-history-ui",
    assetId: null,
    prompt: "release history ui smoke",
    negativePrompt: "",
    modelName: "release-smoke-model",
    modelVersion: "",
    params: { resolution: "2k" },
    width: 512,
    height: 384,
    durationMs: 1234,
    seed: 42,
    costCredits: 0,
    errorCode: "",
    errorMessage: "",
    isSavedToAsset: false,
    savedAssetId: null,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

function logStep(message) {
  console.log(`[release-asset-history-ui] ${message}`);
}

async function openSeedProject(page) {
  await page.waitForLoadState("domcontentloaded", { timeout: 30_000 }).catch(() => undefined);

  if (await isCanvasProjectVisible(page, 2_000)) {
    return;
  }

  await page.locator(".mf-project-home-surface").first().waitFor({
    state: "visible",
    timeout: 30_000,
  });

  const projectArticle = page.locator("article").filter({ hasText: projectName }).first();
  await projectArticle.waitFor({ state: "visible", timeout: 30_000 });
  await projectArticle.locator("button").first().click();
  await assertCanvasReady(page);
}

async function assertCanvasReady(page) {
  const canvasRoot = page.getByTestId("workflow-canvas-root");
  await canvasRoot.waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: 30_000 });
  const rootBox = await canvasRoot.boundingBox();
  assert(rootBox && rootBox.width > 900 && rootBox.height > 520, "Workflow canvas root should fill the desktop viewport.");
}

async function openDockModal(page, dockId, modalTestId) {
  await page.getByTestId(`workflow-dock-${dockId}`).click();
  await page.getByTestId(modalTestId).waitFor({ state: "visible", timeout: 30_000 });
}

async function closeDockModal(page, modalTestId) {
  await page.keyboard.press("Escape");
  await page.getByTestId(modalTestId).waitFor({ state: "detached", timeout: 10_000 });
}

async function assertPanelImageVisible(page, cardTestId, expectedText, label) {
  const card = expectedText
    ? page.getByTestId(cardTestId).filter({ hasText: expectedText }).first()
    : page.getByTestId(cardTestId).first();
  await card.waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(
    ({ testId, text }) => {
      const cards = Array.from(document.querySelectorAll(`[data-testid="${testId}"]`));
      const card = text
        ? cards.find((candidate) => (candidate.textContent ?? "").includes(text))
        : cards[0];
      const image = card?.querySelector("img");
      if (!(image instanceof HTMLImageElement)) return false;
      const rect = image.getBoundingClientRect();
      return image.complete && image.naturalWidth > 1 && image.naturalHeight > 1 && rect.width > 20 && rect.height > 20;
    },
    { testId: cardTestId, text: expectedText },
    { timeout: 30_000 },
  );
  const src = await card.locator("img").first().getAttribute("src");
  assert(src && !src.startsWith("data:"), `${label} should display from a desktop media URL, not an embedded data URL.`);
}

async function openCardPreview(page, cardTestId, triggerTestId, expectedText) {
  const card = expectedText
    ? page.getByTestId(cardTestId).filter({ hasText: expectedText }).first()
    : page.getByTestId(cardTestId).first();
  await card.hover();
  await card.getByTestId(triggerTestId).click();
}

async function assertPreviewImageVisible(page, previewTestId, label) {
  await page.getByTestId(previewTestId).waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(
    (testId) => {
      const preview = document.querySelector(`[data-testid="${testId}"]`);
      const image = preview?.querySelector("img");
      if (!(image instanceof HTMLImageElement)) return false;
      const rect = image.getBoundingClientRect();
      return image.complete && image.naturalWidth > 1 && image.naturalHeight > 1 && rect.width > 100 && rect.height > 100;
    },
    previewTestId,
    { timeout: 30_000 },
  );
  const src = await page.getByTestId(previewTestId).locator("img").first().getAttribute("src");
  assert(src && !src.startsWith("data:"), `${label} should display from a desktop media URL, not an embedded data URL.`);
}

async function clickPreviewDownload(page, previewTestId, label) {
  await page.evaluate((testId) => {
    const preview = document.querySelector(`[data-testid="${testId}"]`);
    if (!preview) throw new Error(`Missing ${testId}.`);
    const downloadButton = Array.from(preview.querySelectorAll("button")).find((button) => {
      if (button.hasAttribute("aria-label")) return false;
      return !button.disabled && (button.textContent ?? "").trim();
    });
    if (!(downloadButton instanceof HTMLButtonElement)) {
      throw new Error(`Missing enabled download button in ${testId}.`);
    }
    downloadButton.click();
  }, previewTestId);
  await page.waitForFunction(
    (testId) => {
      const preview = document.querySelector(`[data-testid="${testId}"]`);
      return Boolean(preview && /已保存|saved|download/i.test(preview.textContent ?? ""));
    },
    previewTestId,
    { timeout: 30_000 },
  ).catch(() => undefined);
  logStep(`Clicked desktop download in ${label}`);
}

async function closePreview(page, previewTestId) {
  await page.keyboard.press("Escape");
  await page.getByTestId(previewTestId).waitFor({ state: "detached", timeout: 10_000 });
}

function listDownloadFiles() {
  if (!existsSync(downloadsDir)) return [];
  return readdirSync(downloadsDir)
    .map((entry) => path.join(downloadsDir, entry))
    .filter((filePath) => {
      try {
        return statSync(filePath).isFile();
      } catch {
        return false;
      }
    })
    .sort();
}

async function waitForNewDownload(previousFiles, timeoutMs) {
  const previousSet = new Set(previousFiles.map((filePath) => path.resolve(filePath).toLowerCase()));
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const files = listDownloadFiles();
    const nextFile = files.find((filePath) => !previousSet.has(path.resolve(filePath).toLowerCase()));
    if (nextFile && statSync(nextFile).size > 1024) {
      return nextFile;
    }
    await sleep(500);
  }
  throw new Error(`Timed out waiting for a new desktop download in ${downloadsDir}.`);
}

async function isCanvasProjectVisible(page, timeoutMs) {
  try {
    await page.getByTestId("workflow-canvas-root").waitFor({ state: "visible", timeout: timeoutMs });
    await page.locator(".react-flow__node").first().waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

async function launchReleaseExe() {
  const debugPort = await getFreePort();
  const child = spawn(releaseExe, [], {
    cwd: path.dirname(releaseExe),
    env: {
      ...process.env,
      APPDATA: roamingRoot,
      LOCALAPPDATA: localAppDataRoot,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
      WEBVIEW2_USER_DATA_FOLDER: path.join(localAppDataRoot, "WebView2UserData"),
    },
    windowsHide: false,
    stdio: "ignore",
  });

  let exitStatus = null;
  child.on("exit", (code, signal) => {
    exitStatus = { code, signal };
  });

  return {
    child,
    pid: child.pid,
    debugPort,
    getExitStatus: () => exitStatus,
  };
}

async function connectToWebView(debugPort, getExitStatus) {
  const httpEndpoint = `http://127.0.0.1:${debugPort}`;
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < 60_000) {
    const exitStatus = getExitStatus?.();
    if (exitStatus) {
      throw new Error(
        `minflow.exe exited before WebView2 CDP connected: code=${exitStatus.code}, signal=${exitStatus.signal}`,
      );
    }
    try {
      await readDevToolsVersion(debugPort);
      return await chromium.connectOverCDP(httpEndpoint, { timeout: 2_000 });
    } catch (error) {
      lastError = error;
      await sleep(500);
    }
  }

  throw lastError ?? new Error(`Timed out connecting to WebView2 DevTools at ${httpEndpoint}.`);
}

async function getFirstWebViewPage(connectedBrowser) {
  const started = Date.now();
  while (Date.now() - started < 30_000) {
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

function collectPageDiagnostics(page, existing = { warnings: [], errors: [] }) {
  page.on("console", (message) => {
    if (message.type() !== "error" && message.type() !== "warning") return;
    const text = sanitizeDiagnostic(message.text());
    const locationUrl = message.location().url;
    if (text.includes("ResizeObserver loop completed with undelivered notifications")) return;
    if (
      message.type() === "error" &&
      text.includes("Failed to load resource") &&
      text.includes("403") &&
      (!locationUrl || locationUrl.includes("asset.localhost"))
    ) {
      existing.errors.push(`asset protocol 403: ${sanitizeDiagnostic(locationUrl)}`.slice(0, 900));
      return;
    }
    if (message.type() === "error") {
      existing.errors.push(`console: ${text}`.slice(0, 900));
    } else {
      existing.warnings.push(`console: ${text}`.slice(0, 900));
    }
  });
  page.on("pageerror", (error) => {
    const text = sanitizeDiagnostic(error.message);
    if (text.includes("ResizeObserver loop completed with undelivered notifications")) return;
    existing.errors.push(`pageerror: ${text}`.slice(0, 900));
  });
  return existing;
}

function sanitizeDiagnostic(value) {
  return String(value);
}

async function stopProcess(pid) {
  if (!pid) return;
  try {
    await runPowerShell(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`);
  } catch {
    // The process may already have exited.
  }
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

async function getFreePort() {
  for (let attempt = 0; attempt < 64; attempt += 1) {
    const port = 45_000 + Math.floor(Math.random() * 16_000);
    if (await canBindPort(port)) return port;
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

async function readDevToolsVersion(debugPort) {
  const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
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
      "Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun `npm run verify:tauri-release-asset-history-ui-smoke`.",
    );
  }
}

function writeJson(filePath, value) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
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

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createPngBuffer(width, height, variant) {
  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  const raw = Buffer.alloc((stride + 1) * height);

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * (stride + 1);
    raw[rowOffset] = 0;
    for (let x = 0; x < width; x += 1) {
      const pixelOffset = rowOffset + 1 + x * bytesPerPixel;
      const checker = (Math.floor(x / 32) + Math.floor(y / 32)) % 2 === 0;
      const accent = variant === "asset" ? [24, 145, 255] : [255, 94, 112];
      const inAccent = x > width * 0.18 && x < width * 0.82 && y > height * 0.24 && y < height * 0.76;
      raw[pixelOffset] = inAccent ? accent[0] : checker ? 245 : 230;
      raw[pixelOffset + 1] = inAccent ? accent[1] : checker ? 248 : 236;
      raw[pixelOffset + 2] = inAccent ? accent[2] : checker ? 250 : 242;
      raw[pixelOffset + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    signature,
    createPngChunk("IHDR", ihdr),
    createPngChunk("IDAT", deflateSync(raw)),
    createPngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createPngChunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) {
    value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}
