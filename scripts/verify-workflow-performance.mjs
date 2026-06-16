import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const DEFAULT_BASE_URL = (process.env.MINFLOW_VERIFY_BASE_URL || "http://127.0.0.1:3020").replace(/\/+$/, "");
const DEFAULT_WORKFLOW_PROJECT_ID = "canvas_001";
const DEFAULT_HISTORY_CANVAS_ID = "canvas_001";
const DEFAULT_ASSETS_PATH = "/api/assets?scope=personal&limit=30";
const DEFAULT_HISTORY_PATH = `/api/canvases/${DEFAULT_HISTORY_CANVAS_ID}/history?mediaType=image&sort=desc&limit=30`;
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = fileURLToPath(import.meta.url);
const fixtureMode = process.argv.includes("--fixture") || process.env.MINFLOW_VERIFY_WORKFLOW_FIXTURE === "1";
const standaloneFixtureMode = hasArg("--standalone") || process.env.MINFLOW_VERIFY_WORKFLOW_STANDALONE === "1";
const minimapVisibleOverride = getOptionalBooleanArg("--minimap-visible", "MINFLOW_VERIFY_MINIMAP_VISIBLE");
const CANVAS_STRESS_IMAGE_NODE_COUNT = readPositiveIntegerEnv("MINFLOW_VERIFY_CANVAS_IMAGE_NODE_COUNT", 80);
const CANVAS_STRESS_ASSET_COUNT = Math.max(12, Math.min(CANVAS_STRESS_IMAGE_NODE_COUNT, 120));
const CANVAS_STRESS_COLUMNS = readPositiveIntegerEnv("MINFLOW_VERIFY_CANVAS_GRID_COLUMNS", 10);
const BROWSER_VERIFICATION_TIMEOUT_MS = readPositiveIntegerEnv("MINFLOW_VERIFY_BROWSER_TIMEOUT_MS", 120_000);
const BUDGETS = {
  assetsBytes: 100 * 1024,
  historyBytes: 150 * 1024,
  thumbnailBytes: 3 * 1024 * 1024,
};
const BASE64_PATTERN = /data:image\/[^"'\\\s]+;base64,|;base64,/i;
const BUNDLE_PATTERNS = [
  { name: "sharp", test: /\bsharp\b/ },
  { name: "node:fs", test: /node:fs/ },
  { name: "node:path", test: /node:path/ },
  { name: "node:crypto", test: /node:crypto/ },
  { name: "asset-media-store", test: /asset-media-store/ },
  { name: "history-media-store", test: /history-media-store/ },
  { name: "asset-history-store", test: /asset-history-store/ },
];
const requireFromScript = createRequire(import.meta.url);

function getArgValue(flag) {
  const exact = process.argv.find((argument) => argument.startsWith(`${flag}=`));
  if (exact) return exact.slice(flag.length + 1);
  const index = process.argv.indexOf(flag);
  if (index >= 0) return process.argv[index + 1];
  return undefined;
}

function hasArg(flag) {
  return process.argv.includes(flag) || process.argv.some((argument) => argument.startsWith(`${flag}=`));
}

function readOptionalBoolean(value) {
  if (value === undefined) return null;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return null;
}

function getOptionalBooleanArg(flag, envName) {
  return readOptionalBoolean(getArgValue(flag) ?? process.env[envName]);
}

function readPositiveIntegerEnv(name, fallback) {
  const value = Number(process.env[name] || "");
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function getWorkflowProjectPath(projectId = DEFAULT_WORKFLOW_PROJECT_ID) {
  return `/canvas/project/${encodeURIComponent(projectId)}`;
}

function getWorkflowBrowserPath() {
  return getArgValue("--workflow-path") || process.env.MINFLOW_VERIFY_WORKFLOW_PATH || getWorkflowProjectPath(process.env.MINFLOW_VERIFY_WORKFLOW_PROJECT_ID || DEFAULT_WORKFLOW_PROJECT_ID);
}

function bytesOf(text) {
  return Buffer.byteLength(text, "utf8");
}

function normalizeUrl(url, baseUrl) {
  return new URL(url, baseUrl).toString();
}

function summarizePathname(urlString) {
  try {
    const url = new URL(urlString);
    return `${url.pathname}${url.search}`;
  } catch {
    return urlString;
  }
}

function createRecorder() {
  const checks = [];

  return {
    pass(name, details = {}) {
      checks.push({ name, ok: true, ...details });
    },
    fail(name, details = {}) {
      checks.push({ name, ok: false, ...details });
    },
    all() {
      return checks;
    },
    failed() {
      return checks.filter((check) => !check.ok);
    },
  };
}

async function fetchText(url, init) {
  const startedAt = performance.now();
  const response = await fetch(url, init);
  const text = await response.text();
  return {
    response,
    text,
    elapsedMs: Number((performance.now() - startedAt).toFixed(1)),
    bytes: bytesOf(text),
  };
}

async function waitForServer(baseUrl, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  const probeUrl = `${baseUrl}/api/assets?limit=1`;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(probeUrl, { redirect: "manual" });
      if (response.status < 500) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(
    `workflow server not reachable at ${probeUrl}${lastError instanceof Error ? ` (${lastError.message})` : ""}`
  );
}

function spawnCommand(command, args, options = {}) {
  return spawn(command, args, {
    ...options,
    shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(command),
  });
}

function assertInsideDirectory(root, targetPath) {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(targetPath);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`Refusing to write outside ${resolvedRoot}: ${resolvedTarget}`);
  }
  return resolvedTarget;
}

function hasLocalPlaywright() {
  try {
    requireFromScript.resolve("playwright");
    return true;
  } catch {
    return false;
  }
}

function shouldRunBrowserVerification() {
  return hasArg("--browser") || process.env.MINFLOW_VERIFY_BROWSER === "1";
}

function startServer(baseUrl) {
  const base = new URL(baseUrl);
  const command = process.platform === "win32" ? "npm.cmd" : "npm";
  const env = {
    ...process.env,
    HOSTNAME: base.hostname,
    PORT: base.port || "3000",
  };

  const child = spawnCommand(command, ["run", "start"], {
    cwd: process.cwd(),
    env,
    stdio: "pipe",
    windowsHide: true,
  });

  child.stdout?.on("data", (chunk) => process.stdout.write(String(chunk)));
  child.stderr?.on("data", (chunk) => process.stderr.write(String(chunk)));

  return child;
}

async function stopServer(child) {
  if (!child || child.killed) return;
  child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 5_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : null;
      server.close(() => {
        if (port) resolve(port);
        else reject(new Error("failed-to-resolve-free-port"));
      });
    });
  });
}

function createTimestamp(index) {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString();
}

async function writeFixtureStore(dataRoot, fixtureImageRoot) {
  const imageBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
    "base64"
  );
  const assetCount = CANVAS_STRESS_ASSET_COUNT;
  const historyCount = 36;
  const assets = [];
  const history = [];

  await mkdir(path.join(fixtureImageRoot, "assets", "originals"), { recursive: true });
  await mkdir(path.join(fixtureImageRoot, "assets", "thumbnails"), { recursive: true });
  await mkdir(path.join(fixtureImageRoot, "history", "originals"), { recursive: true });
  await mkdir(path.join(fixtureImageRoot, "history", "thumbnails"), { recursive: true });

  for (let index = 0; index < assetCount; index += 1) {
    const suffix = String(index + 1).padStart(2, "0");
    const originalRef = `assets/originals/perf-asset-${suffix}.png`;
    const thumbnailRef = `assets/thumbnails/perf-asset-${suffix}.png`;
    const now = createTimestamp(index + 1);

    await writeFile(path.join(fixtureImageRoot, ...originalRef.split("/")), imageBytes);
    await writeFile(path.join(fixtureImageRoot, ...thumbnailRef.split("/")), imageBytes);

    assets.push({
      id: `asset_perf_${suffix}`,
      userId: "user_001",
      projectId: null,
      canvasId: "canvas_001",
      name: `Perf Asset ${suffix}`,
      description: "workflow performance verification asset",
      mediaType: "image",
      category: "object",
      scope: "personal",
      source: "imported",
      url: `/api/asset-media/${originalRef}`,
      thumbnailUrl: `/api/asset-media/${thumbnailRef}`,
      previewUrl: `/api/asset-media/${originalRef}`,
      mediaRef: originalRef,
      thumbnailRef,
      previewRef: originalRef,
      mimeType: "image/png",
      fileExt: "png",
      sizeBytes: imageBytes.length,
      width: 1,
      height: 1,
      tags: ["verify"],
      isFavorite: false,
      isDeleted: false,
      sourceHistoryId: null,
      sourceRunId: null,
      sourceNodeId: null,
      sourceAssetId: null,
      usedCount: index,
      lastUsedAt: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      metadata: { modelName: "verify" },
    });
  }

  for (let index = 0; index < historyCount; index += 1) {
    const suffix = String(index + 1).padStart(2, "0");
    const originalRef = `history/originals/perf-history-${suffix}.png`;
    const thumbnailRef = `history/thumbnails/perf-history-${suffix}.png`;
    const now = createTimestamp(index + 1);

    await writeFile(path.join(fixtureImageRoot, ...originalRef.split("/")), imageBytes);
    await writeFile(path.join(fixtureImageRoot, ...thumbnailRef.split("/")), imageBytes);

    history.push({
      id: `history_perf_${suffix}`,
      userId: "user_001",
      projectId: null,
      canvasId: "canvas_001",
      mediaType: "image",
      status: "success",
      source: "text_to_image",
      title: `Perf History ${suffix}`,
      url: `/api/history-media/${originalRef}`,
      thumbnailUrl: `/api/history-media/${thumbnailRef}`,
      previewUrl: `/api/history-media/${originalRef}`,
      mediaRef: originalRef,
      thumbnailRef,
      previewRef: originalRef,
      mimeType: "image/png",
      sizeBytes: imageBytes.length,
      nodeId: `node_perf_${suffix}`,
      runId: `run_perf_${suffix}`,
      assetId: null,
      prompt: "workflow performance verification prompt",
      negativePrompt: "",
      modelName: "verify",
      modelVersion: "test",
      params: { ratio: "1:1" },
      width: 1,
      height: 1,
      durationMs: 1,
      seed: index + 1,
      costCredits: 0,
      isSavedToAsset: false,
      savedAssetId: null,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  await mkdir(dataRoot, { recursive: true });
  await writeFile(path.join(dataRoot, "assets.json"), JSON.stringify(assets, null, 2), "utf8");
  await writeFile(path.join(dataRoot, "history.json"), JSON.stringify(history, null, 2), "utf8");
  await writeFile(path.join(dataRoot, "usage.json"), "[]\n", "utf8");
}

function createFixtureImageWorkflowNode(index) {
  const nodeId = `image-perf-${index}`;
  const assetIndex = index % CANVAS_STRESS_ASSET_COUNT;
  const suffix = String(assetIndex + 1).padStart(2, "0");
  const imageUrl = `/api/asset-media/assets/originals/perf-asset-${suffix}.png`;
  const thumbnailUrl = `/api/asset-media/assets/thumbnails/perf-asset-${suffix}.png`;
  const imageName = `Perf Image ${index + 1}.png`;
  const artifactId = `artifact-${nodeId}-image-current`;
  const columns = Math.max(1, CANVAS_STRESS_COLUMNS);
  const row = Math.floor(index / columns);
  const column = index % columns;

  return {
    id: nodeId,
    type: "workflowNode",
    position: {
      x: column * 440,
      y: row * 420,
    },
    data: {
      kind: "image",
      title: `Perf Image ${index + 1}`,
      eyebrow: "Image",
      status: "idle",
      thumbnailUrl,
      params: {
        prompt: `workflow performance image node ${index + 1}`,
        model: "gpt-image-2",
        sourceKind: "asset",
        sourceId: `asset_perf_${suffix}`,
        sourceLabel: imageName,
        sourceImageUrl: imageUrl,
        sourceImageName: imageName,
        sourceImageArtifactId: artifactId,
        sourceImageWidth: 640,
        sourceImageHeight: 640,
        displayImageWidth: 320,
        displayImageHeight: 320,
        aspectRatio: "1:1",
        quality: "high",
        resolution: "1k",
        cameraControl: false,
        panorama: false,
        multiplier: "1x",
        price: "0.586",
      },
      references: [],
      suggestions: [
        { icon: "image", label: "Image" },
        { icon: "film", label: "Video" },
        { icon: "swap", label: "Swap" },
      ],
      inputs: [{ id: "upstream", label: "Input", kind: "any", multiple: true, required: false, sourceNodeIds: [] }],
      outputs: [{ id: "image", label: "Image", kind: "image", artifactIds: [artifactId] }],
      artifacts: [
        {
          id: artifactId,
          kind: "image",
          label: imageName,
          createdAt: createTimestamp(index + 1),
          sourceNodeId: nodeId,
          sourceOutputId: "image",
          url: imageUrl,
          mimeType: "image/png",
          width: 640,
          height: 640,
          metadata: {
            thumbnailUrl,
            thumbnailRef: `assets/thumbnails/perf-asset-${suffix}.png`,
          },
        },
      ],
      history: [],
    },
  };
}

async function writeFixtureProject(dataRoot) {
  const projectsDir = path.join(dataRoot, "projects");
  const now = createTimestamp(1);
  const document = {
    version: 1,
    id: DEFAULT_WORKFLOW_PROJECT_ID,
    name: "Workflow Performance Fixture",
    updatedAt: now,
    nodes: Array.from({ length: CANVAS_STRESS_IMAGE_NODE_COUNT }, (_, index) => createFixtureImageWorkflowNode(index)),
    edges: [],
    canvasGroups: [],
    canvasAssetRefs: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  };
  const project = {
    meta: {
      id: DEFAULT_WORKFLOW_PROJECT_ID,
      name: document.name,
      createdAt: now,
      updatedAt: now,
    },
    document,
  };

  await mkdir(projectsDir, { recursive: true });
  await writeFile(path.join(projectsDir, `${DEFAULT_WORKFLOW_PROJECT_ID}.json`), `${JSON.stringify(project, null, 2)}\n`, "utf8");
}

function startFixtureServer(port, dataRoot, fixtureImageRoot) {
  const nextBin = path.join(appRoot, "node_modules", "next", "dist", "bin", "next");
  return spawnCommand(process.execPath, [nextBin, "dev", "--webpack", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: appRoot,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_ENV: "development",
      MINFLOW_ASSET_HISTORY_ROOT: dataRoot,
      MINFLOW_PROJECT_STORE_DIR: path.join(dataRoot, "projects"),
      MINFLOW_IMAGE_ROOT: fixtureImageRoot,
      MINFLOW_HISTORY_MEDIA_ROOT: fixtureImageRoot,
      MINFLOW_ASSET_MEDIA_ROOT: fixtureImageRoot,
    },
    stdio: "pipe",
    windowsHide: true,
  });
}

async function ensureStandaloneRuntimeAssets() {
  const standaloneRoot = path.join(appRoot, ".next", "standalone");
  const standaloneServerPath = path.join(standaloneRoot, "server.js");
  const nextStaticSource = path.join(appRoot, ".next", "static");
  const nextStaticTarget = assertInsideDirectory(standaloneRoot, path.join(standaloneRoot, ".next", "static"));
  const copied = [];

  if (!existsSync(standaloneServerPath)) {
    throw new Error("Missing .next/standalone/server.js. Run `npm run build` before standalone workflow verification.");
  }
  if (!existsSync(nextStaticSource)) {
    throw new Error("Missing .next/static. Run `npm run build` before standalone workflow verification.");
  }

  await mkdir(path.dirname(nextStaticTarget), { recursive: true });
  await cp(nextStaticSource, nextStaticTarget, { recursive: true, force: true });
  copied.push(".next/static");

  return { standaloneRoot, standaloneServerPath, copied };
}

function startStandaloneFixtureServer(port, dataRoot, fixtureImageRoot, standaloneRuntime) {
  return spawnCommand(process.execPath, [standaloneRuntime.standaloneServerPath], {
    cwd: standaloneRuntime.standaloneRoot,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      MINFLOW_ASSET_HISTORY_ROOT: dataRoot,
      MINFLOW_PROJECT_STORE_DIR: path.join(dataRoot, "projects"),
      MINFLOW_IMAGE_ROOT: fixtureImageRoot,
      MINFLOW_HISTORY_MEDIA_ROOT: fixtureImageRoot,
      MINFLOW_ASSET_MEDIA_ROOT: fixtureImageRoot,
    },
    stdio: "pipe",
    windowsHide: true,
  });
}

function collectChildLogs(child) {
  const lines = [];
  const collect = (chunk) => {
    lines.push(
      ...String(chunk)
        .split(/\r?\n/)
        .filter((line) => line.trim())
    );
    if (lines.length > 80) lines.splice(0, lines.length - 80);
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  return () => lines.slice(-40);
}

async function waitForFixtureServer(fixtureBaseUrl, getServerLog, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const assetsResponse = await fetch(`${fixtureBaseUrl}/api/assets?limit=1`);
      const assetsPayload = assetsResponse.ok ? await assetsResponse.json() : null;
      const historyResponse = await fetch(`${fixtureBaseUrl}/api/canvases/canvas_001/history?mediaType=image&sort=desc&limit=1`);
      const historyPayload = historyResponse.ok ? await historyResponse.json() : null;
      const projectResponse = await fetch(`${fixtureBaseUrl}/api/canvas-projects/${DEFAULT_WORKFLOW_PROJECT_ID}`);
      const projectPayload = projectResponse.ok ? await projectResponse.json() : null;
      if (
        assetsResponse.status < 500 &&
        assetsPayload?.total === CANVAS_STRESS_ASSET_COUNT &&
        historyResponse.status < 500 &&
        historyPayload?.total === 36 &&
        projectResponse.status < 500 &&
        projectPayload?.document?.nodes?.length === CANVAS_STRESS_IMAGE_NODE_COUNT
      ) {
        return;
      }
      lastError = `assets=${assetsResponse.status}/${assetsPayload?.total ?? "unknown"} history=${historyResponse.status}/${
        historyPayload?.total ?? "unknown"
      } project=${projectResponse.status}/${projectPayload?.document?.nodes?.length ?? "unknown"}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 750));
  }

  const logTail = getServerLog?.() ?? [];
  throw new Error(
    `fixture server not ready at ${fixtureBaseUrl}: ${lastError ?? "timeout"}${
      logTail.length ? `\n--- fixture server log tail ---\n${logTail.join("\n")}` : ""
    }`
  );
}

async function runFixtureMode() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "minflow-workflow-perf-"));
  const dataRoot = path.join(tempRoot, "asset-history");
  const fixtureImageRoot = path.join(tempRoot, "images");
  const port = await findFreePort();
  const fixtureBaseUrl = `http://127.0.0.1:${port}`;
  let standaloneRuntime = null;
  let server = null;

  try {
    await writeFixtureStore(dataRoot, fixtureImageRoot);
    await writeFixtureProject(dataRoot);
    if (standaloneFixtureMode) {
      standaloneRuntime = await ensureStandaloneRuntimeAssets();
      if (standaloneRuntime.copied.length > 0) {
        console.log(`Prepared standalone runtime assets: ${standaloneRuntime.copied.join(", ")}`);
      }
    }
    server = standaloneFixtureMode
      ? startStandaloneFixtureServer(port, dataRoot, fixtureImageRoot, standaloneRuntime)
      : startFixtureServer(port, dataRoot, fixtureImageRoot);
    const getServerLog = collectChildLogs(server);
    await waitForFixtureServer(fixtureBaseUrl, getServerLog);

    const childArgs = [scriptPath];
    if (shouldRunBrowserVerification()) childArgs.push("--browser");

    const child = spawnCommand(process.execPath, childArgs, {
      cwd: appRoot,
      env: {
        ...process.env,
        MINFLOW_VERIFY_BASE_URL: fixtureBaseUrl,
        MINFLOW_IMAGE_ROOT: fixtureImageRoot,
        MINFLOW_VERIFY_WORKFLOW_PROJECT_ID: DEFAULT_WORKFLOW_PROJECT_ID,
        MINFLOW_VERIFY_WORKFLOW_PATH: getWorkflowProjectPath(DEFAULT_WORKFLOW_PROJECT_ID),
        MINFLOW_VERIFY_WORKFLOW_FIXTURE: "0",
        MINFLOW_VERIFY_WORKFLOW_STANDALONE: "0",
        ...(typeof minimapVisibleOverride === "boolean" ? { MINFLOW_VERIFY_MINIMAP_VISIBLE: String(minimapVisibleOverride) } : {}),
      },
      stdio: "inherit",
      windowsHide: true,
    });
    const exitCode = await new Promise((resolve) => {
      child.once("exit", (code) => resolve(code ?? 1));
    });
    process.exitCode = exitCode;
  } finally {
    await stopServer(server);
    await rm(tempRoot, { recursive: true, force: true });
  }
}

async function assertListApi(recorder, { label, url, budgetBytes }) {
  const first = await fetchText(url);
  const etag = first.response.headers.get("etag");
  const payload = first.text ? JSON.parse(first.text) : null;

  if (!first.response.ok) {
    recorder.fail(`${label}:status`, { status: first.response.status, url: summarizePathname(url) });
    return null;
  }

  if (first.bytes < budgetBytes) {
    recorder.pass(`${label}:budget`, { bytes: first.bytes, budgetBytes, elapsedMs: first.elapsedMs });
  } else {
    recorder.fail(`${label}:budget`, { bytes: first.bytes, budgetBytes, elapsedMs: first.elapsedMs });
  }

  if (BASE64_PATTERN.test(first.text)) {
    recorder.fail(`${label}:no-base64`, { bytes: first.bytes });
  } else {
    recorder.pass(`${label}:no-base64`, { bytes: first.bytes });
  }

  if (etag) {
    recorder.pass(`${label}:etag`, { etagLength: etag.length });
    const second = await fetch(normalizeUrl(url, DEFAULT_BASE_URL), {
      headers: { "If-None-Match": etag },
    });
    if (second.status === 304) {
      recorder.pass(`${label}:304`);
    } else {
      recorder.fail(`${label}:304`, { status: second.status });
    }
  } else {
    recorder.fail(`${label}:etag`, { url: summarizePathname(url) });
  }

  return {
    payload,
    elapsedMs: first.elapsedMs,
    bytes: first.bytes,
    etag,
  };
}

async function assertImmutableImage(recorder, label, baseUrl, imageUrl, options = {}) {
  if (!imageUrl) {
    if (options.skippable) {
      recorder.pass(`${label}:exists`, { skipped: true, reason: options.skipReason || "missing-image-url" });
      return null;
    }
    recorder.fail(`${label}:exists`, { reason: "missing-image-url" });
    return null;
  }

  const response = await fetch(normalizeUrl(imageUrl, baseUrl));
  const cacheControl = response.headers.get("cache-control") || "";
  const contentType = response.headers.get("content-type") || "";
  const etag = response.headers.get("etag") || "";

  if (!response.ok) {
    recorder.fail(`${label}:status`, { status: response.status, url: summarizePathname(normalizeUrl(imageUrl, baseUrl)) });
    return null;
  }

  if (cacheControl.includes("immutable")) {
    recorder.pass(`${label}:immutable`, { cacheControl });
  } else {
    recorder.fail(`${label}:immutable`, { cacheControl });
  }

  if (contentType.startsWith("image/")) {
    recorder.pass(`${label}:image-type`, { contentType });
  } else {
    recorder.fail(`${label}:image-type`, { contentType });
  }

  if (etag) {
    recorder.pass(`${label}:etag`, { etagLength: etag.length });
  } else {
    recorder.fail(`${label}:etag`);
  }

  return {
    cacheControl,
    contentType,
    etag,
  };
}

async function fetchImageBytes(baseUrl, imageUrl) {
  const response = await fetch(normalizeUrl(imageUrl, baseUrl));
  const bytes = (await response.arrayBuffer()).byteLength;
  return {
    status: response.status,
    bytes,
    cacheControl: response.headers.get("cache-control") || "",
    contentType: response.headers.get("content-type") || "",
  };
}

async function assertThumbnailBudget(recorder, baseUrl, assets, history) {
  const urls = new Set();
  for (const item of assets?.payload?.items ?? []) {
    if (typeof item.thumbnailUrl === "string" && item.thumbnailUrl) urls.add(item.thumbnailUrl);
  }
  for (const item of history?.payload?.items ?? []) {
    if (typeof item.thumbnailUrl === "string" && item.thumbnailUrl) urls.add(item.thumbnailUrl);
  }

  let totalBytes = 0;
  let immutableCount = 0;
  let imageCount = 0;
  const failures = [];

  for (const url of urls) {
    const result = await fetchImageBytes(baseUrl, url);
    totalBytes += result.bytes;
    if (result.cacheControl.includes("immutable")) immutableCount += 1;
    else failures.push({ url: summarizePathname(normalizeUrl(url, baseUrl)), cacheControl: result.cacheControl });
    if (result.contentType.startsWith("image/")) imageCount += 1;
  }

  if (totalBytes < BUDGETS.thumbnailBytes) {
    recorder.pass("thumbnail:first-page-budget", {
      bytes: totalBytes,
      budgetBytes: BUDGETS.thumbnailBytes,
      requestCount: urls.size,
    });
  } else {
    recorder.fail("thumbnail:first-page-budget", {
      bytes: totalBytes,
      budgetBytes: BUDGETS.thumbnailBytes,
      requestCount: urls.size,
    });
  }

  if (failures.length === 0) {
    recorder.pass("thumbnail:immutable-cache", { requestCount: urls.size, immutableCount, imageCount });
  } else {
    recorder.fail("thumbnail:immutable-cache", { failures });
  }

  return {
    totalBytes,
    requestCount: urls.size,
    immutableCount,
    imageCount,
  };
}

async function assertHistoryNextPage(recorder, baseUrl, history) {
  if (!history?.payload?.hasMore || !history.payload.nextCursor) {
    recorder.pass("history-api:next-page", { skipped: true, reason: "not-enough-history" });
    return null;
  }

  const nextUrl = `${baseUrl}${DEFAULT_HISTORY_PATH}&cursor=${encodeURIComponent(history.payload.nextCursor)}`;
  const next = await fetchText(nextUrl);
  const payload = next.text ? JSON.parse(next.text) : null;
  const itemCount = payload?.items?.length ?? 0;

  if (next.response.ok && itemCount <= 30 && /[?&]cursor=/.test(nextUrl)) {
    recorder.pass("history-api:next-page", {
      bytes: next.bytes,
      elapsedMs: next.elapsedMs,
      itemCount,
      cursor: history.payload.nextCursor,
    });
  } else {
    recorder.fail("history-api:next-page", {
      status: next.response.status,
      itemCount,
      cursor: history.payload.nextCursor,
    });
  }

  return {
    elapsedMs: next.elapsedMs,
    bytes: next.bytes,
    itemCount,
    cursor: history.payload.nextCursor,
  };
}

async function assertAssetOriginalLoads(recorder, baseUrl, assets) {
  const items = assets?.payload?.items ?? [];
  const asset = assets?.payload?.items?.find((item) => item.mediaType === "image" && item.url);
  if (!asset) {
    if (items.length === 0) {
      recorder.pass("assets-api:original-load", { skipped: true, reason: "no-asset-sample" });
      return null;
    }
    recorder.fail("assets-api:original-load", { reason: "no-image-asset" });
    return null;
  }

  const result = await fetchImageBytes(baseUrl, asset.url);
  if (result.status === 200 && result.contentType.startsWith("image/")) {
    recorder.pass("assets-api:original-load", {
      bytes: result.bytes,
      contentType: result.contentType,
      url: summarizePathname(normalizeUrl(asset.url, baseUrl)),
    });
  } else {
    recorder.fail("assets-api:original-load", {
      status: result.status,
      contentType: result.contentType,
      url: summarizePathname(normalizeUrl(asset.url, baseUrl)),
    });
  }

  return result;
}

async function assertWorkflowCacheSourceGuards(recorder) {
  const workflowRoot = path.join(process.cwd(), "src", "components", "workflow");
  const constantsContent = await readFile(path.join(workflowRoot, "canvas-panels", "asset-history-panel-constants.ts"), "utf8");
  const assetsPanelContent = await readFile(path.join(workflowRoot, "canvas-panels", "use-assets-panel.ts"), "utf8");
  const historyPanelContent = await readFile(path.join(workflowRoot, "canvas-panels", "use-history-panel.ts"), "utf8");
  const canvasStageContent = await readFile(path.join(workflowRoot, "canvas-shell", "CanvasStage.tsx"), "utf8");
  const checks = [
    { name: "source:45s-cache-ttl", ok: /ASSET_HISTORY_LIST_CACHE_TTL_MS\s*=\s*45_000/.test(constantsContent) },
    { name: "source:asset-cache-fresh-return", ok: /!options\.force\s*&&\s*isFresh\)\s*return/.test(assetsPanelContent) },
    { name: "source:asset-inflight-dedupe", ok: /cached\?\.isFetching\s*&&\s*cached\.inFlightPromise/.test(assetsPanelContent) },
    { name: "source:history-cache-fresh-return", ok: /!options\.force\s*&&\s*isFresh\)\s*return/.test(historyPanelContent) },
    { name: "source:history-inflight-dedupe", ok: /cached\?\.isFetching\s*&&\s*cached\.inFlightPromise/.test(historyPanelContent) },
    {
      name: "source:history-load-more-cursor",
      ok: /limit:\s*ASSET_HISTORY_PAGE_LIMIT/.test(historyPanelContent) && /cursor,\s*\n\s*}\);/.test(historyPanelContent),
    },
    { name: "source:workflow-visible-render-window", ok: /<ReactFlow[\s\S]*onlyRenderVisibleElements/.test(canvasStageContent) },
  ];

  for (const check of checks) {
    if (check.ok) recorder.pass(check.name);
    else recorder.fail(check.name);
  }
}

async function collectJsFiles(rootDir) {
  const queue = [rootDir];
  const files = [];

  while (queue.length) {
    const current = queue.shift();
    if (!current) continue;
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const nextPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(nextPath);
      } else if (entry.isFile() && nextPath.endsWith(".js")) {
        files.push(nextPath);
      }
    }
  }

  return files;
}

async function checkClientBundle(recorder) {
  const bundleRoot = process.env.MINFLOW_VERIFY_BUNDLE_ROOT || process.cwd();
  const chunkRoot = path.join(bundleRoot, ".next", "static", "chunks");
  if (!existsSync(chunkRoot)) {
    recorder.pass("bundle:exists", { skipped: true, reason: "production-build-required", chunkRoot });
    recorder.pass("bundle:server-only-clean", { skipped: true, reason: "production-build-required" });
    return { chunkRoot, scannedFiles: 0, findings: [], skipped: true };
  }

  recorder.pass("bundle:exists", { chunkRoot });
  const files = await collectJsFiles(chunkRoot);
  const findings = [];

  for (const filePath of files) {
    const content = await readFile(filePath, "utf8");
    for (const pattern of BUNDLE_PATTERNS) {
      if (pattern.test.test(content)) {
        findings.push({
          name: pattern.name,
          file: path.relative(process.cwd(), filePath),
        });
      }
    }
  }

  if (findings.length === 0) {
    recorder.pass("bundle:server-only-clean", { scannedFiles: files.length });
  } else {
    recorder.fail("bundle:server-only-clean", { findings });
  }

  return {
    chunkRoot,
    scannedFiles: files.length,
    findings,
  };
}

function summarizeError(error) {
  return error instanceof Error ? error.message : String(error);
}

async function collectCanvasDomStats(page) {
  return page.evaluate((expectedStressNodeCount) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const nodes = Array.from(document.querySelectorAll(".react-flow__node"));
    const stressNodes = nodes.filter((node) => node.getAttribute("data-id")?.startsWith("image-perf-"));
    const intersectsViewport = (rect) =>
      rect.width > 0 && rect.height > 0 && rect.right >= 0 && rect.bottom >= 0 && rect.left <= viewport.width && rect.top <= viewport.height;
    const visibleNodes = nodes.filter((node) => intersectsViewport(node.getBoundingClientRect()));
    const visibleStressNodes = stressNodes.filter((node) => intersectsViewport(node.getBoundingClientRect()));
    const imageFrames = Array.from(document.querySelectorAll(".mf-workflow-node-frame"));
    const getSourceKind = (source) => {
      if (!source) return "missing";
      if (source.startsWith("blob:")) return "blob";
      if (source.startsWith("data:")) return "data";

      try {
        const url = new URL(source, window.location.origin);
        const pathname = url.pathname;
        if (
          (pathname.startsWith("/api/asset-media/") || pathname.startsWith("/api/history-media/")) &&
          pathname.includes("/originals/")
        ) {
          return "original";
        }
        if (
          (pathname.startsWith("/api/asset-media/") || pathname.startsWith("/api/history-media/")) &&
          pathname.includes("/thumbnails/")
        ) {
          return "thumbnail";
        }
        if (pathname.startsWith("/api/asset-media/") || pathname.startsWith("/api/history-media/")) return "media";
        if (url.origin === window.location.origin) return "same-origin";
        return "remote";
      } catch {
        return "unknown";
      }
    };
    const increment = (counts, key) => {
      counts[key] = (counts[key] ?? 0) + 1;
      return counts;
    };
    const getElementStats = (element) => {
      const rect = element.getBoundingClientRect();
      return {
        visible: intersectsViewport(rect),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    };
    const images = Array.from(document.images);
    const workflowImages = images.filter((image) => image.closest(".react-flow__node"));
    const imageSourceCounts = workflowImages.reduce((counts, image) => {
      increment(counts, getSourceKind(image.currentSrc || image.src));
      return counts;
    }, {});
    const imageLoadCounts = workflowImages.reduce(
      (counts, image) => {
        if (image.complete) counts.complete += 1;
        if (image.loading === "lazy") counts.lazy += 1;
        if (image.decoding === "async") counts.asyncDecoding += 1;
        if (getElementStats(image).visible) counts.visible += 1;
        return counts;
      },
      { complete: 0, lazy: 0, asyncDecoding: 0, visible: 0 }
    );
    const imageRenderedArea = workflowImages.reduce((total, image) => {
      const rect = image.getBoundingClientRect();
      return total + Math.max(0, Math.round(rect.width)) * Math.max(0, Math.round(rect.height));
    }, 0);
    const imageNaturalPixels = workflowImages.reduce((total, image) => {
      if (!image.complete || !image.naturalWidth || !image.naturalHeight) return total;
      return total + image.naturalWidth * image.naturalHeight;
    }, 0);
    const backgroundImageElements = Array.from(document.querySelectorAll(".react-flow__node *")).filter((element) => {
      const backgroundImage = window.getComputedStyle(element).backgroundImage;
      return backgroundImage && backgroundImage !== "none" && backgroundImage.includes("url(");
    });
    const backgroundImageSourceCounts = backgroundImageElements.reduce((counts, element) => {
      const backgroundImage = window.getComputedStyle(element).backgroundImage;
      const match = backgroundImage.match(/url\(["']?([^"')]+)["']?\)/);
      increment(counts, getSourceKind(match?.[1] ?? ""));
      return counts;
    }, {});
    const backgroundImageVisibleCount = backgroundImageElements.filter((element) => getElementStats(element).visible).length;
    const imageSamples = workflowImages.slice(0, 12).map((image) => {
      const elementStats = getElementStats(image);
      return {
        nodeId: image.closest(".react-flow__node")?.getAttribute("data-id") || "",
        sourceKind: getSourceKind(image.currentSrc || image.src),
        loading: image.loading || image.getAttribute("loading") || "",
        decoding: image.decoding || image.getAttribute("decoding") || "",
        complete: Boolean(image.complete),
        naturalWidth: image.naturalWidth || 0,
        naturalHeight: image.naturalHeight || 0,
        visible: elementStats.visible,
        renderedWidth: elementStats.width,
        renderedHeight: elementStats.height,
      };
    });

    return {
      expectedStressNodeCount,
      allRenderedNodeCount: nodes.length,
      stressRenderedNodeCount: stressNodes.length,
      visibleRenderedNodeCount: visibleNodes.length,
      visibleStressNodeCount: visibleStressNodes.length,
      imageFrameCount: imageFrames.length,
      imageElementCount: workflowImages.length,
      visibleImageElementCount: imageLoadCounts.visible,
      imageSourceCounts,
      imageLoadCounts,
      imageRenderedArea,
      imageNaturalPixels,
      backgroundImageElementCount: backgroundImageElements.length,
      backgroundImageVisibleCount,
      backgroundImageSourceCounts,
      imageSamples,
      minimapRendered: Boolean(document.querySelector('[data-testid="rf__minimap"]')),
      agentPanelRendered: Boolean(document.querySelector(".mf-agent-panel")),
      viewport,
    };
  }, CANVAS_STRESS_IMAGE_NODE_COUNT);
}

async function waitForCanvasNodesSettled(page, timeoutMs = 15_000) {
  const waitResult = await page
    .waitForFunction(() => document.querySelectorAll(".react-flow__node").length > 0, null, { timeout: timeoutMs })
    .then(() => ({ ok: true }))
    .catch((error) => ({ ok: false, error: summarizeError(error).slice(0, 500) }));
  const stats = await collectCanvasDomStats(page);

  return {
    ...waitResult,
    timeoutMs,
    stats,
  };
}

async function pickCanvasPanePoint(page) {
  const point = await page.evaluate(() => {
    const pane = document.querySelector(".react-flow__pane");
    if (!(pane instanceof HTMLElement)) return null;

    const paneRect = pane.getBoundingClientRect();
    const occupiedRects = Array.from(document.querySelectorAll(".react-flow__node, .mf-agent-panel")).map((element) =>
      element.getBoundingClientRect()
    );
    const xFractions = [0.5, 0.25, 0.75, 0.12, 0.88, 0.4, 0.6];
    const yFractions = [0.5, 0.25, 0.75, 0.12, 0.88, 0.4, 0.6];

    for (const yFraction of yFractions) {
      for (const xFraction of xFractions) {
        const x = paneRect.left + paneRect.width * xFraction;
        const y = paneRect.top + paneRect.height * yFraction;
        const isOccupied = occupiedRects.some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
        const elementAtPoint = document.elementFromPoint(x, y);
        if (!isOccupied && elementAtPoint?.closest(".react-flow__pane")) {
          return { x, y };
        }
      }
    }

    return {
      x: paneRect.left + paneRect.width * 0.5,
      y: paneRect.top + paneRect.height * 0.5,
    };
  });

  if (point) return point;

  const paneBox = await page.locator(".react-flow__pane").boundingBox();
  if (!paneBox) throw new Error("react-flow pane is not measurable");
  return {
    x: paneBox.x + paneBox.width * 0.5,
    y: paneBox.y + paneBox.height * 0.5,
  };
}

async function pickVisibleCanvasNodePoint(page) {
  return page.evaluate(() => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const selectors = [".react-flow__node[data-id^='image-perf-']", ".react-flow__node"];
    for (const selector of selectors) {
      const nodes = Array.from(document.querySelectorAll(selector));
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        const isVisible = rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0 && rect.left < viewport.width && rect.top < viewport.height;
        if (!isVisible) continue;
        return {
          x: Math.min(Math.max(rect.left + rect.width * 0.5, 12), viewport.width - 12),
          y: Math.min(Math.max(rect.top + rect.height * 0.5, 12), viewport.height - 12),
          nodeId: node.getAttribute("data-id") || "",
        };
      }
    }
    return null;
  });
}

async function beginCanvasFrameProbe(page) {
  await page.evaluate(() => {
    const previousProbe = window.__minflowCanvasPerfProbe;
    if (previousProbe?.raf) window.cancelAnimationFrame(previousProbe.raf);
    if (previousProbe?.observer) previousProbe.observer.disconnect();

    const probe = {
      active: true,
      startedAt: performance.now(),
      lastFrameAt: 0,
      gaps: [],
      longTasks: [],
      phaseMarks: [],
      raf: 0,
      observer: null,
    };

    const tick = (timestamp) => {
      if (!probe.active) return;
      if (probe.lastFrameAt > 0) probe.gaps.push(timestamp - probe.lastFrameAt);
      probe.lastFrameAt = timestamp;
      probe.raf = window.requestAnimationFrame(tick);
    };

    if ("PerformanceObserver" in window) {
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            probe.longTasks.push({
              duration: entry.duration,
              startTime: entry.startTime,
            });
          }
        });
        observer.observe({ entryTypes: ["longtask"] });
        probe.observer = observer;
      } catch {
        // Long task entries are not available in every browser build.
      }
    }

    probe.raf = window.requestAnimationFrame(tick);
    window.__minflowCanvasPerfProbe = probe;
  });
}

async function markCanvasFrameProbePhase(page, name) {
  await page.evaluate((phaseName) => {
    const probe = window.__minflowCanvasPerfProbe;
    if (!probe?.active) return;
    probe.phaseMarks.push({
      name: phaseName,
      at: performance.now(),
    });
  }, name);
}

async function endCanvasFrameProbe(page) {
  return page.evaluate(() => {
    const probe = window.__minflowCanvasPerfProbe;
    if (!probe) return null;

    probe.active = false;
    if (probe.raf) window.cancelAnimationFrame(probe.raf);
    if (probe.observer) probe.observer.disconnect();

    const sortedGaps = probe.gaps.filter((gap) => Number.isFinite(gap)).sort((a, b) => a - b);
    const p95Index = sortedGaps.length > 0 ? Math.min(sortedGaps.length - 1, Math.floor(sortedGaps.length * 0.95)) : -1;
    const longTaskTotalMs = probe.longTasks.reduce((sum, entry) => sum + (Number.isFinite(entry.duration) ? entry.duration : 0), 0);
    const phaseMarks = [{ name: "probe:start", at: probe.startedAt }, ...probe.phaseMarks]
      .filter((mark) => mark && typeof mark.name === "string" && Number.isFinite(mark.at))
      .sort((a, b) => a.at - b.at);
    const getPhaseForTime = (time) => {
      let phase = "probe:start";
      for (const mark of phaseMarks) {
        if (mark.at <= time) phase = mark.name;
        else break;
      }
      return phase;
    };
    const longTaskEntries = probe.longTasks.map((entry) => {
      const duration = Number.isFinite(entry.duration) ? entry.duration : 0;
      const startTime = Number.isFinite(entry.startTime) ? entry.startTime : probe.startedAt;
      return {
        phase: getPhaseForTime(startTime),
        startMs: Number((startTime - probe.startedAt).toFixed(1)),
        durationMs: Number(duration.toFixed(1)),
      };
    });
    const longTasksByPhase = {};
    const longTaskSamples = [...longTaskEntries]
      .sort((a, b) => b.durationMs - a.durationMs)
      .slice(0, 12);

    for (const entry of longTaskEntries) {
      const current = longTasksByPhase[entry.phase] || {
        count: 0,
        totalMs: 0,
        maxMs: 0,
      };
      current.count += 1;
      current.totalMs = Number((current.totalMs + entry.durationMs).toFixed(1));
      current.maxMs = Math.max(current.maxMs, entry.durationMs);
      longTasksByPhase[entry.phase] = current;
    }

    return {
      elapsedMs: Number((performance.now() - probe.startedAt).toFixed(1)),
      frameCount: probe.gaps.length + (probe.lastFrameAt > 0 ? 1 : 0),
      p95FrameGapMs: p95Index >= 0 ? Number(sortedGaps[p95Index].toFixed(1)) : null,
      maxFrameGapMs: sortedGaps.length > 0 ? Number(sortedGaps.at(-1).toFixed(1)) : null,
      longTaskCount: probe.longTasks.length,
      longTaskTotalMs: Number(longTaskTotalMs.toFixed(1)),
      longTasksByPhase,
      longTaskSamples,
      phaseMarks: phaseMarks.map((mark) => ({
        name: mark.name,
        atMs: Number((mark.at - probe.startedAt).toFixed(1)),
      })),
    };
  });
}

function diffNetworkSnapshot(after, before) {
  return {
    originalRequestDelta: after.originalRequestCount - before.originalRequestCount,
    originalUniqueRequestDelta: after.originalUniqueRequestCount - before.originalUniqueRequestCount,
    originalDuplicateRequestDelta: after.originalDuplicateRequestCount - before.originalDuplicateRequestCount,
    originalResponseDelta: after.originalResponseCount - before.originalResponseCount,
    originalBytesDelta: after.originalBytes - before.originalBytes,
    thumbnailResponseDelta: after.thumbnailResponseCount - before.thumbnailResponseCount,
    thumbnailUniqueResponseDelta: after.thumbnailUniqueResponseCount - before.thumbnailUniqueResponseCount,
    thumbnailBytesDelta: after.thumbnailBytes - before.thumbnailBytes,
  };
}

function getCount(stats, bucket, key) {
  return Number(stats?.[bucket]?.[key] ?? 0);
}

function diffCanvasDomStats(after, before) {
  return {
    renderedNodeDelta: after.allRenderedNodeCount - before.allRenderedNodeCount,
    visibleNodeDelta: after.visibleRenderedNodeCount - before.visibleRenderedNodeCount,
    imageElementDelta: after.imageElementCount - before.imageElementCount,
    visibleImageElementDelta: after.visibleImageElementCount - before.visibleImageElementCount,
    originalImageElementDelta: getCount(after, "imageSourceCounts", "original") - getCount(before, "imageSourceCounts", "original"),
    thumbnailImageElementDelta: getCount(after, "imageSourceCounts", "thumbnail") - getCount(before, "imageSourceCounts", "thumbnail"),
    completeImageElementDelta: getCount(after, "imageLoadCounts", "complete") - getCount(before, "imageLoadCounts", "complete"),
    backgroundImageElementDelta: after.backgroundImageElementCount - before.backgroundImageElementCount,
    originalBackgroundImageDelta:
      getCount(after, "backgroundImageSourceCounts", "original") - getCount(before, "backgroundImageSourceCounts", "original"),
    imageRenderedAreaDelta: after.imageRenderedArea - before.imageRenderedArea,
    imageNaturalPixelsDelta: after.imageNaturalPixels - before.imageNaturalPixels,
  };
}

async function readCanvasInteractionMode(page) {
  return page.evaluate(() => document.querySelector('[data-testid="workflow-canvas-root"]')?.getAttribute("data-canvas-interacting") === "true");
}

async function addCanvasInteractionModeSample(page, samples, phase) {
  samples.push({
    phase,
    active: await readCanvasInteractionMode(page),
  });
}

async function measureCanvasInteraction(page, name, action, readNetworkSnapshot) {
  const beforeNetwork = readNetworkSnapshot();
  const beforeDomStats = await collectCanvasDomStats(page);
  const startedAt = performance.now();
  await beginCanvasFrameProbe(page);
  const markPhase = (phaseName) => markCanvasFrameProbePhase(page, phaseName);
  await markPhase("measure:action-start");

  try {
    const actionDetails = (await action(markPhase)) || {};
    await markPhase("measure:post-action-wait");
    await page.waitForTimeout(250);
    const interactionModeAfterSettled = await readCanvasInteractionMode(page);
    const frameProbe = await endCanvasFrameProbe(page);
    const afterNetwork = readNetworkSnapshot();
    const afterDomStats = await collectCanvasDomStats(page);

    return {
      name,
      ok: true,
      elapsedMs: Number((performance.now() - startedAt).toFixed(1)),
      frameProbe,
      networkDelta: diffNetworkSnapshot(afterNetwork, beforeNetwork),
      domBefore: beforeDomStats,
      domAfter: afterDomStats,
      domDelta: diffCanvasDomStats(afterDomStats, beforeDomStats),
      interactionModeAfterSettled,
      ...actionDetails,
    };
  } catch (error) {
    const frameProbe = await endCanvasFrameProbe(page).catch(() => null);
    const afterNetwork = readNetworkSnapshot();
    const afterDomStats = await collectCanvasDomStats(page).catch(() => null);
    return {
      name,
      ok: false,
      error: summarizeError(error).slice(0, 500),
      elapsedMs: Number((performance.now() - startedAt).toFixed(1)),
      frameProbe,
      networkDelta: diffNetworkSnapshot(afterNetwork, beforeNetwork),
      domBefore: beforeDomStats,
      domAfter: afterDomStats,
      domDelta: afterDomStats ? diffCanvasDomStats(afterDomStats, beforeDomStats) : null,
      interactionModeAfterSettled: await readCanvasInteractionMode(page).catch(() => null),
    };
  }
}

async function runCanvasInteractionSuite(page, label, readNetworkSnapshot) {
  const beforeStats = await collectCanvasDomStats(page);
  const pane = page.locator(".react-flow__pane");
  await pane.waitFor({ state: "visible", timeout: 10_000 });

  const pan = await measureCanvasInteraction(
    page,
    `${label}:pan`,
    async (markPhase) => {
      const interactionModeSamples = [];
      const start = await pickCanvasPanePoint(page);
      const paneBox = await pane.boundingBox();
      if (!paneBox) throw new Error("react-flow pane is not measurable");
      const end = {
        x: Math.min(paneBox.x + paneBox.width - 24, start.x + 260),
        y: Math.min(paneBox.y + paneBox.height - 24, start.y + 140),
      };

      await page.mouse.move(start.x, start.y);
      await markPhase("pan:start");
      await page.mouse.down();
      await markPhase("pan:move");
      for (let step = 1; step <= 12; step += 1) {
        await page.mouse.move(start.x + ((end.x - start.x) * step) / 12, start.y + ((end.y - start.y) * step) / 12);
        if (step === 6) await addCanvasInteractionModeSample(page, interactionModeSamples, "pan:move");
      }
      await markPhase("pan:stop");
      await page.mouse.up();
      await markPhase("pan:post-stop");

      return { start, end, interactionModeSamples };
    },
    readNetworkSnapshot
  );

  const zoom = await measureCanvasInteraction(
    page,
    `${label}:zoom`,
    async (markPhase) => {
      const interactionModeSamples = [];
      const point = await pickCanvasPanePoint(page);
      await page.mouse.move(point.x, point.y);
      await markPhase("zoom:first-wheel");
      await page.mouse.wheel(0, -520);
      await addCanvasInteractionModeSample(page, interactionModeSamples, "zoom:first-wheel");
      await markPhase("zoom:between-wheels");
      await page.waitForTimeout(80);
      await markPhase("zoom:second-wheel");
      await page.mouse.wheel(0, 360);
      await addCanvasInteractionModeSample(page, interactionModeSamples, "zoom:second-wheel");
      await markPhase("zoom:post-wheel");
      return { point, interactionModeSamples };
    },
    readNetworkSnapshot
  );

  const drag = await measureCanvasInteraction(
    page,
    `${label}:drag-node`,
    async (markPhase) => {
      const interactionModeSamples = [];
      const start = await pickVisibleCanvasNodePoint(page);
      if (!start) {
        return { skipped: true, skipReason: "no-visible-canvas-node" };
      }
      const viewport = await page.viewportSize();
      const end = {
        x: Math.min((viewport?.width ?? 1440) - 24, start.x + 190),
        y: Math.min((viewport?.height ?? 960) - 24, start.y + 120),
      };

      await page.mouse.move(start.x, start.y);
      await markPhase("drag:start");
      await page.mouse.down();
      await markPhase("drag:move");
      for (let step = 1; step <= 12; step += 1) {
        await page.mouse.move(start.x + ((end.x - start.x) * step) / 12, start.y + ((end.y - start.y) * step) / 12);
        if (step === 6) await addCanvasInteractionModeSample(page, interactionModeSamples, "drag:move");
      }
      await markPhase("drag:stop");
      await page.mouse.up();
      await markPhase("drag:post-stop");

      return { start, end, nodeId: start.nodeId, interactionModeSamples };
    },
    readNetworkSnapshot
  );

  const afterStats = await collectCanvasDomStats(page);

  return {
    label,
    beforeStats,
    afterStats,
    actions: {
      pan,
      zoom,
      drag,
    },
  };
}

async function runBrowserVerification(baseUrl, options) {
  const reportFile = options.reportFile;
  const workflowPath = options.workflowPath || getWorkflowBrowserPath();
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    if (typeof options.minimapVisibleOverride === "boolean") {
      await context.addInitScript((visible) => {
        window.localStorage.setItem("minflow.workflow.minimapVisible", String(visible));
      }, options.minimapVisibleOverride);
    }
    const page = await context.newPage();
    const baseOrigin = new URL(baseUrl).origin;
    const assetListRequests = [];
    const historyListRequests = [];
    const imageOriginalRequests = [];
    const imageOriginalResponses = [];
    const imageOriginalBytesByUrl = new Map();
    const thumbnailResponses = [];
    const thumbnailBytesByUrl = new Map();
    const browserDiagnostics = {
      console: [],
      pageErrors: [],
      failedRequests: [],
    };

    page.on("console", (message) => {
      if (!["error", "warning"].includes(message.type())) return;
      browserDiagnostics.console.push({
        type: message.type(),
        text: message.text().slice(0, 500),
      });
    });
    page.on("pageerror", (error) => {
      browserDiagnostics.pageErrors.push(error.message.slice(0, 500));
    });
    page.on("requestfailed", (request) => {
      browserDiagnostics.failedRequests.push({
        url: request.url(),
        failure: request.failure()?.errorText || "",
      });
    });

    page.on("request", (request) => {
      try {
        const url = new URL(request.url());
        if (url.origin !== baseOrigin) return;
        if (url.pathname === "/api/assets") {
          assetListRequests.push({
            url: request.url(),
            search: url.search,
            startedAt: Date.now(),
          });
        }
        if (url.pathname.startsWith("/api/canvases/") && url.pathname.endsWith("/history")) {
          historyListRequests.push({
            url: request.url(),
            search: url.search,
            startedAt: Date.now(),
          });
        }
        const isOriginalImage =
          (url.pathname.startsWith("/api/asset-media/") || url.pathname.startsWith("/api/history-media/")) &&
          url.pathname.includes("/originals/");
        if (isOriginalImage) {
          imageOriginalRequests.push({
            url: request.url(),
            pathname: url.pathname,
            resourceType: request.resourceType(),
            startedAt: Date.now(),
          });
        }
      } catch {
        // ignore invalid URLs
      }
    });

    page.on("response", async (response) => {
      try {
        const url = new URL(response.url());
        if (url.origin !== baseOrigin) return;
        const isThumbnail =
          (url.pathname.startsWith("/api/asset-media/") || url.pathname.startsWith("/api/history-media/")) &&
          url.pathname.includes("/thumbnails/");
        const isOriginalImage =
          (url.pathname.startsWith("/api/asset-media/") || url.pathname.startsWith("/api/history-media/")) &&
          url.pathname.includes("/originals/");

        if (isThumbnail && !thumbnailBytesByUrl.has(response.url()) && response.ok()) {
          const bytes = (await response.body()).length;
          thumbnailBytesByUrl.set(response.url(), bytes);
          thumbnailResponses.push({
            pathname: url.pathname,
            bytes,
            cacheControl: response.headers()["cache-control"] || "",
          });
        }
        if (isOriginalImage && !imageOriginalBytesByUrl.has(response.url()) && response.ok()) {
          const bytes = (await response.body()).length;
          imageOriginalBytesByUrl.set(response.url(), bytes);
          imageOriginalResponses.push({
            pathname: url.pathname,
            bytes,
            cacheControl: response.headers()["cache-control"] || "",
          });
        }
      } catch {
        // ignore response body failures
      }
    });

    const readMediaSnapshot = () => {
      const originalUniqueRequestCount = new Set(imageOriginalRequests.map((entry) => entry.url)).size;
      const thumbnailUniqueResponseCount = new Set(thumbnailResponses.map((entry) => entry.pathname)).size;
      return {
        originalRequestCount: imageOriginalRequests.length,
        originalUniqueRequestCount,
        originalDuplicateRequestCount: Math.max(0, imageOriginalRequests.length - originalUniqueRequestCount),
        originalResponseCount: imageOriginalResponses.length,
        originalBytes: Array.from(imageOriginalBytesByUrl.values()).reduce((sum, value) => sum + value, 0),
        thumbnailResponseCount: thumbnailResponses.length,
        thumbnailUniqueResponseCount,
        thumbnailBytes: Array.from(thumbnailBytesByUrl.values()).reduce((sum, value) => sum + value, 0),
      };
    };

    const expectAssetCards = Number(process.env.MINFLOW_VERIFY_EXPECT_ASSET_COUNT || "0") > 0;
    const expectHistoryCards = Number(process.env.MINFLOW_VERIFY_EXPECT_HISTORY_COUNT || "0") > 0;
    const expectHistoryHasMore = process.env.MINFLOW_VERIFY_EXPECT_HISTORY_HAS_MORE === "true";
    const targetAssetName = process.env.MINFLOW_VERIFY_TARGET_ASSET_NAME || "";
    const targetAssetUrl = process.env.MINFLOW_VERIFY_TARGET_ASSET_URL || "";

    const pageEnterStartedAt = performance.now();
    await page.goto(`${baseUrl}${workflowPath}`, { waitUntil: "domcontentloaded" });
    try {
      await page.getByTestId("workflow-canvas-root").waitFor({ state: "visible", timeout: 30_000 });
    } catch (error) {
      const bodyText = await page.locator("body").innerText({ timeout: 1_000 }).catch(() => "");
      throw new Error(
        `workflow canvas root not visible at ${page.url()}: ${error instanceof Error ? error.message : String(error)}; diagnostics=${JSON.stringify({
          ...browserDiagnostics,
          bodyText: bodyText.slice(0, 500),
        })}`
      );
    }
    const pageEnterMs = Number((performance.now() - pageEnterStartedAt).toFixed(1));
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(1_000);

    const initialCanvasReady = await waitForCanvasNodesSettled(page);
    const closedAgentCanvas = await runCanvasInteractionSuite(page, "agent-closed", readMediaSnapshot);
    const agentOpenStartedAt = performance.now();
    const agentPanel = page.locator(".mf-agent-panel");
    const agentPanelAlreadyOpen = (await agentPanel.count()) > 0 && (await agentPanel.first().isVisible().catch(() => false));
    if (!agentPanelAlreadyOpen) {
      const agentTrigger = page.locator('button[aria-label*="Workflow Agent"]').first();
      await agentTrigger.waitFor({ state: "visible", timeout: 10_000 });
      await agentTrigger.click();
      await agentPanel.first().waitFor({ state: "visible", timeout: 10_000 });
    }
    const agentOpenMs = Number((performance.now() - agentOpenStartedAt).toFixed(1));
    await page.waitForTimeout(500);
    const openAgentCanvas = await runCanvasInteractionSuite(page, "agent-open", readMediaSnapshot);

    const openModal = async (dockTestId, modalTestId) => {
      const startedAt = performance.now();
      const dock = page.getByTestId(dockTestId);
      await dock.waitFor({ state: "visible", timeout: 10_000 });
      await dock.evaluate((element) => {
        if (element instanceof HTMLElement) element.click();
      });
      try {
        await page.getByTestId(modalTestId).waitFor({ state: "visible", timeout: 10_000 });
      } catch (error) {
        const dockCount = await page.getByTestId(dockTestId).count();
        const modalCount = await page.getByTestId(modalTestId).count();
        const bodyText = await page.locator("body").innerText({ timeout: 1_000 }).catch(() => "");
        throw new Error(
          `${modalTestId} not visible after ${dockTestId} click: ${error instanceof Error ? error.message : String(error)}; diagnostics=${JSON.stringify({
            dockCount,
            modalCount,
            ...browserDiagnostics,
            bodyText: bodyText.slice(0, 500),
          })}`
        );
      }
      return Number((performance.now() - startedAt).toFixed(1));
    };

    const closeModal = async (dockTestId, modalTestId) => {
      await page.getByTestId(dockTestId).evaluate((element) => {
        if (element instanceof HTMLElement) element.click();
      });
      await page.getByTestId(modalTestId).waitFor({ state: "hidden", timeout: 10_000 });
    };

    const assetsBefore = assetListRequests.length;
    const assetsFirstVisibleMs = await openModal("workflow-dock-assets", "workflow-assets-modal");
    if (expectAssetCards) {
      await page.getByTestId("workflow-asset-card").first().waitFor({ state: "visible", timeout: 10_000 });
    }
    const assetsFirstRequestDelta = assetListRequests.length - assetsBefore;
    await closeModal("workflow-dock-assets", "workflow-assets-modal");

    const assetsRepeatBefore = assetListRequests.length;
    const assetsRepeatVisibleMs = await openModal("workflow-dock-assets", "workflow-assets-modal");
    await page.waitForTimeout(400);
    const assetsRepeatRequestDelta = assetListRequests.length - assetsRepeatBefore;

    let assetPreview = {
      opened: false,
      hasImage: false,
      previewSrc: "",
      matchesOriginal: false,
    };

    if (expectAssetCards) {
      const namedCard = targetAssetName
        ? page.getByTestId("workflow-asset-card").filter({ hasText: targetAssetName }).first()
        : null;
      const targetCard =
        namedCard && (await namedCard.count()) > 0 ? namedCard : page.getByTestId("workflow-asset-card").first();
      await targetCard.scrollIntoViewIfNeeded();
      await targetCard.hover();
      await targetCard.getByTestId("workflow-asset-preview-trigger").click();
      await page.getByTestId("workflow-asset-preview").waitFor({ state: "visible", timeout: 10_000 });
      const previewImage = page.getByTestId("workflow-asset-preview").locator("img").first();
      const hasImage = (await previewImage.count()) > 0;
      const previewSrc = hasImage ? (await previewImage.getAttribute("src")) || "" : "";
      const originalPath = targetAssetUrl ? new URL(targetAssetUrl, baseUrl).pathname : "";
      const previewPath = previewSrc ? new URL(previewSrc, baseUrl).pathname : "";

      assetPreview = {
        opened: true,
        hasImage,
        previewSrc,
        matchesOriginal: Boolean(originalPath && previewPath && originalPath === previewPath),
      };

      await page.getByTestId("workflow-asset-preview").locator("button").first().click();
      await page.getByTestId("workflow-asset-preview").waitFor({ state: "hidden", timeout: 10_000 });
    }

    await closeModal("workflow-dock-assets", "workflow-assets-modal");

    const historyBefore = historyListRequests.length;
    const historyFirstVisibleMs = await openModal("workflow-dock-history", "workflow-history-modal");
    const historyCardLocator = page.getByTestId("workflow-history-card");
    if (expectHistoryCards) {
      await historyCardLocator.first().waitFor({ state: "visible", timeout: 10_000 });
    }
    const historyFirstRequestDelta = historyListRequests.length - historyBefore;
    await closeModal("workflow-dock-history", "workflow-history-modal");

    const historyRepeatBefore = historyListRequests.length;
    const historyRepeatVisibleMs = await openModal("workflow-dock-history", "workflow-history-modal");
    await page.waitForTimeout(400);
    const historyRepeatRequestDelta = historyListRequests.length - historyRepeatBefore;
    await closeModal("workflow-dock-history", "workflow-history-modal");

    const historyLoadMoreOpenMs = await openModal("workflow-dock-history", "workflow-history-modal");
    if (expectHistoryCards) {
      await historyCardLocator.first().waitFor({ state: "visible", timeout: 10_000 });
    }
    const historyLoadMoreBefore = historyListRequests.length;
    const historyCountBeforeLoadMore = await historyCardLocator.count();
    let historyLoadMoreRequestDelta = 0;
    let historyLoadMoreLastUrl = "";
    let historyCountAfterLoadMore = historyCountBeforeLoadMore;

    if (expectHistoryHasMore) {
      const scrollRegion = page.getByTestId("workflow-history-scroll");
      for (let attempt = 0; attempt < 6 && historyListRequests.length === historyLoadMoreBefore; attempt += 1) {
        await scrollRegion.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await page.waitForTimeout(500);
      }

      historyLoadMoreRequestDelta = historyListRequests.length - historyLoadMoreBefore;
      historyLoadMoreLastUrl = historyListRequests.at(-1)?.url || "";

      if (historyLoadMoreRequestDelta > 0) {
        await page.waitForTimeout(800);
        historyCountAfterLoadMore = await historyCardLocator.count();
      }
    }

    await closeModal("workflow-dock-history", "workflow-history-modal");

    const report = {
      pageUrl: `${baseUrl}${workflowPath}`,
      timings: {
        pageEnterMs,
        assetsFirstVisibleMs,
        assetsRepeatVisibleMs,
        historyFirstVisibleMs,
        historyRepeatVisibleMs,
        historyLoadMoreOpenMs,
      },
      requests: {
        assetListUrls: assetListRequests.map((entry) => entry.url),
        historyListUrls: historyListRequests.map((entry) => entry.url),
        assetsFirstRequestDelta,
        assetsRepeatRequestDelta,
        historyFirstRequestDelta,
        historyRepeatRequestDelta,
        historyLoadMoreRequestDelta,
        historyLoadMoreLastUrl,
      },
      thumbnails: {
        totalBytes: Array.from(thumbnailBytesByUrl.values()).reduce((sum, value) => sum + value, 0),
        responseCount: thumbnailResponses.length,
        items: thumbnailResponses,
      },
      assetPreview,
      historyLoadMore: {
        expectHistoryHasMore,
        cardCountBefore: historyCountBeforeLoadMore,
        cardCountAfter: historyCountAfterLoadMore,
      },
      canvasStress: {
        expectedImageNodes: CANVAS_STRESS_IMAGE_NODE_COUNT,
        fixtureAssetCount: CANVAS_STRESS_ASSET_COUNT,
        minimapVisibleOverride: options.minimapVisibleOverride ?? null,
        initialCanvasReady,
        agentOpenMs,
        closedAgent: closedAgentCanvas,
        openAgent: openAgentCanvas,
        mediaRequests: {
          originalRequestCount: imageOriginalRequests.length,
          originalUniqueRequestCount: new Set(imageOriginalRequests.map((entry) => entry.url)).size,
          originalDuplicateRequestCount: Math.max(0, imageOriginalRequests.length - new Set(imageOriginalRequests.map((entry) => entry.url)).size),
          originalResponseCount: imageOriginalResponses.length,
          originalBytes: Array.from(imageOriginalBytesByUrl.values()).reduce((sum, value) => sum + value, 0),
          thumbnailResponseCount: thumbnailResponses.length,
          thumbnailUniqueResponseCount: new Set(thumbnailResponses.map((entry) => entry.pathname)).size,
          thumbnailBytes: Array.from(thumbnailBytesByUrl.values()).reduce((sum, value) => sum + value, 0),
          originalRequestSample: imageOriginalRequests.slice(0, 12),
          originalSample: imageOriginalResponses.slice(0, 12),
        },
      },
    };

    if (reportFile) {
      await writeFile(reportFile, JSON.stringify(report, null, 2), "utf8");
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
}

async function runBrowserVerificationFromMain(baseUrl, apiSummary, recorder) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "minflow-workflow-perf-"));
  const reportFile = path.join(tempDir, "browser-report.json");
  const env = {
    ...process.env,
    MINFLOW_VERIFY_BASE_URL: baseUrl,
    MINFLOW_VERIFY_WORKFLOW_PATH: process.env.MINFLOW_VERIFY_WORKFLOW_PATH || getWorkflowBrowserPath(),
    MINFLOW_VERIFY_EXPECT_ASSET_COUNT: String(apiSummary.assets?.payload?.items?.length ?? 0),
    MINFLOW_VERIFY_EXPECT_HISTORY_COUNT: String(apiSummary.history?.payload?.items?.length ?? 0),
    MINFLOW_VERIFY_EXPECT_HISTORY_HAS_MORE: String(Boolean(apiSummary.history?.payload?.hasMore)),
    MINFLOW_VERIFY_TARGET_ASSET_NAME: apiSummary.firstImageAsset?.name ?? "",
    MINFLOW_VERIFY_TARGET_ASSET_URL: apiSummary.firstImageAsset?.url ?? "",
    ...(typeof minimapVisibleOverride === "boolean" ? { MINFLOW_VERIFY_MINIMAP_VISIBLE: String(minimapVisibleOverride) } : {}),
  };

  if (!hasLocalPlaywright()) {
    throw new Error("Playwright is not installed locally. Run `npm install --no-save --no-package-lock playwright` once, then rerun with --browser.");
  }

  await new Promise((resolve, reject) => {
    const child = spawnCommand(
      process.execPath,
      ["scripts/verify-workflow-performance.mjs", "--browser-run", `--report-file=${reportFile}`],
      {
        cwd: process.cwd(),
        env,
        stdio: "inherit",
        windowsHide: true,
      }
    );

    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`browser verification timed out after ${BROWSER_VERIFICATION_TIMEOUT_MS}ms`));
    }, BROWSER_VERIFICATION_TIMEOUT_MS);
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`browser verification exited with code ${code ?? "unknown"}`));
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });

  const report = JSON.parse(await readFile(reportFile, "utf8"));
  await rm(tempDir, { recursive: true, force: true });

  if (report.requests.assetsRepeatRequestDelta === 0) {
    recorder.pass("assets-ui:repeat-open-cache", { requestDelta: 0 });
  } else {
    recorder.fail("assets-ui:repeat-open-cache", { requestDelta: report.requests.assetsRepeatRequestDelta });
  }

  if (report.requests.historyRepeatRequestDelta === 0) {
    recorder.pass("history-ui:repeat-open-cache", { requestDelta: 0 });
  } else {
    recorder.fail("history-ui:repeat-open-cache", { requestDelta: report.requests.historyRepeatRequestDelta });
  }

  if (report.requests.assetsFirstRequestDelta <= 1) {
    recorder.pass("assets-ui:first-open-single-request", { requestDelta: report.requests.assetsFirstRequestDelta });
  } else {
    recorder.fail("assets-ui:first-open-single-request", { requestDelta: report.requests.assetsFirstRequestDelta });
  }

  if (report.requests.historyFirstRequestDelta <= 1) {
    recorder.pass("history-ui:first-open-single-request", { requestDelta: report.requests.historyFirstRequestDelta });
  } else {
    recorder.fail("history-ui:first-open-single-request", { requestDelta: report.requests.historyFirstRequestDelta });
  }

  if (report.thumbnails.totalBytes < BUDGETS.thumbnailBytes) {
    recorder.pass("thumbnail:budget", {
      bytes: report.thumbnails.totalBytes,
      budgetBytes: BUDGETS.thumbnailBytes,
      responseCount: report.thumbnails.responseCount,
    });
  } else {
    recorder.fail("thumbnail:budget", {
      bytes: report.thumbnails.totalBytes,
      budgetBytes: BUDGETS.thumbnailBytes,
      responseCount: report.thumbnails.responseCount,
    });
  }

  const historyLoadMoreUsesCursor =
    report.historyLoadMore.expectHistoryHasMore &&
    report.requests.historyLoadMoreRequestDelta === 1 &&
    /[?&]cursor=/.test(report.requests.historyLoadMoreLastUrl) &&
    /[?&]limit=30(?:&|$)/.test(report.requests.historyLoadMoreLastUrl);

  if (report.historyLoadMore.expectHistoryHasMore) {
    if (historyLoadMoreUsesCursor) {
      recorder.pass("history-ui:load-more-cursor", {
        url: summarizePathname(report.requests.historyLoadMoreLastUrl),
        cardsBefore: report.historyLoadMore.cardCountBefore,
        cardsAfter: report.historyLoadMore.cardCountAfter,
      });
    } else {
      recorder.fail("history-ui:load-more-cursor", {
        requestDelta: report.requests.historyLoadMoreRequestDelta,
        url: summarizePathname(report.requests.historyLoadMoreLastUrl),
        cardsBefore: report.historyLoadMore.cardCountBefore,
        cardsAfter: report.historyLoadMore.cardCountAfter,
      });
    }
  }

  const hasAssetSample = (apiSummary.assets?.payload?.items?.length ?? 0) > 0;
  if (!hasAssetSample) {
    recorder.pass("assets-ui:preview-original", { skipped: true, reason: "no-asset-sample" });
  } else if (report.assetPreview.opened && report.assetPreview.hasImage && report.assetPreview.matchesOriginal) {
    recorder.pass("assets-ui:preview-original", {
      previewPath: summarizePathname(report.assetPreview.previewSrc),
    });
  } else {
    recorder.fail("assets-ui:preview-original", {
      opened: report.assetPreview.opened,
      hasImage: report.assetPreview.hasImage,
      previewPath: summarizePathname(report.assetPreview.previewSrc),
      matchesOriginal: report.assetPreview.matchesOriginal,
    });
  }

  const canvasStress = report.canvasStress;
  const closedActions = canvasStress?.closedAgent?.actions ?? {};
  const openActions = canvasStress?.openAgent?.actions ?? {};
  const requiredCanvasActions = [closedActions.pan, closedActions.zoom, closedActions.drag, openActions.pan, openActions.zoom, openActions.drag];
  const failedCanvasActions = requiredCanvasActions.filter((action) => !action?.ok);
  const getSlowestLongTaskPhase = (frameProbe) => {
    const entries = Object.entries(frameProbe?.longTasksByPhase ?? {});
    if (entries.length === 0) return null;
    const [phase, stats] = entries.sort((a, b) => (b[1]?.totalMs ?? 0) - (a[1]?.totalMs ?? 0))[0];
    return {
      phase,
      count: stats?.count ?? 0,
      totalMs: stats?.totalMs ?? 0,
      maxMs: stats?.maxMs ?? 0,
    };
  };

  const summarizeCanvasAction = (action) =>
    action
      ? {
          ok: Boolean(action.ok),
          elapsedMs: action.elapsedMs,
          p95FrameGapMs: action.frameProbe?.p95FrameGapMs ?? null,
          maxFrameGapMs: action.frameProbe?.maxFrameGapMs ?? null,
          longTaskCount: action.frameProbe?.longTaskCount ?? null,
          longTaskTotalMs: action.frameProbe?.longTaskTotalMs ?? null,
          slowestLongTaskPhase: getSlowestLongTaskPhase(action.frameProbe),
          longTasksByPhase: action.frameProbe?.longTasksByPhase ?? null,
          originalRequestDelta: action.networkDelta?.originalRequestDelta ?? null,
          originalUniqueRequestDelta: action.networkDelta?.originalUniqueRequestDelta ?? null,
          originalDuplicateRequestDelta: action.networkDelta?.originalDuplicateRequestDelta ?? null,
          thumbnailResponseDelta: action.networkDelta?.thumbnailResponseDelta ?? null,
          imageElementDelta: action.domDelta?.imageElementDelta ?? null,
          visibleImageElementDelta: action.domDelta?.visibleImageElementDelta ?? null,
          originalImageElementDelta: action.domDelta?.originalImageElementDelta ?? null,
          thumbnailImageElementDelta: action.domDelta?.thumbnailImageElementDelta ?? null,
          backgroundImageElementDelta: action.domDelta?.backgroundImageElementDelta ?? null,
          interactionModeActivated: Boolean(action.interactionModeSamples?.some((sample) => sample.active)),
          interactionModeAfterSettled: action.interactionModeAfterSettled ?? null,
          interactionModeSamples: action.interactionModeSamples ?? null,
          skipped: action.skipped,
          skipReason: action.skipReason,
          error: action.error,
        }
      : null;

  if (canvasStress && failedCanvasActions.length === 0) {
    recorder.pass("canvas-ui:stress-collected", {
      expectedImageNodes: canvasStress.expectedImageNodes,
      closedRenderedNodes: canvasStress.closedAgent?.beforeStats?.allRenderedNodeCount ?? null,
      closedVisibleNodes: canvasStress.closedAgent?.beforeStats?.visibleRenderedNodeCount ?? null,
      closedImageElements: canvasStress.closedAgent?.beforeStats?.imageElementCount ?? null,
      closedOriginalImageElements: canvasStress.closedAgent?.beforeStats?.imageSourceCounts?.original ?? null,
      closedThumbnailImageElements: canvasStress.closedAgent?.beforeStats?.imageSourceCounts?.thumbnail ?? null,
      closedBackgroundImageElements: canvasStress.closedAgent?.beforeStats?.backgroundImageElementCount ?? null,
      openRenderedNodes: canvasStress.openAgent?.beforeStats?.allRenderedNodeCount ?? null,
      openVisibleNodes: canvasStress.openAgent?.beforeStats?.visibleRenderedNodeCount ?? null,
      openImageElements: canvasStress.openAgent?.beforeStats?.imageElementCount ?? null,
      openOriginalImageElements: canvasStress.openAgent?.beforeStats?.imageSourceCounts?.original ?? null,
      openThumbnailImageElements: canvasStress.openAgent?.beforeStats?.imageSourceCounts?.thumbnail ?? null,
      openBackgroundImageElements: canvasStress.openAgent?.beforeStats?.backgroundImageElementCount ?? null,
      agentOpenMs: canvasStress.agentOpenMs,
      initialCanvasReady: canvasStress.initialCanvasReady?.ok ?? null,
      initialRenderedNodes: canvasStress.initialCanvasReady?.stats?.allRenderedNodeCount ?? null,
    });
  } else {
    recorder.fail("canvas-ui:stress-collected", {
      hasCanvasStress: Boolean(canvasStress),
      failedActions: failedCanvasActions.map((action) => ({
        name: action?.name ?? "missing-action",
        error: action?.error ?? "missing-action",
      })),
    });
  }

  const closedOriginalImageElements = canvasStress?.closedAgent?.beforeStats?.imageSourceCounts?.original ?? 0;
  const closedThumbnailImageElements = canvasStress?.closedAgent?.beforeStats?.imageSourceCounts?.thumbnail ?? 0;
  const openOriginalImageElements = canvasStress?.openAgent?.beforeStats?.imageSourceCounts?.original ?? 0;
  const openThumbnailImageElements = canvasStress?.openAgent?.beforeStats?.imageSourceCounts?.thumbnail ?? 0;
  if (
    canvasStress &&
    closedThumbnailImageElements > 0 &&
    openThumbnailImageElements > 0 &&
    closedOriginalImageElements === 0 &&
    openOriginalImageElements === 0
  ) {
    recorder.pass("canvas-ui:node-thumbnail-display", {
      closedThumbnailImageElements,
      closedOriginalImageElements,
      openThumbnailImageElements,
      openOriginalImageElements,
    });
  } else {
    recorder.fail("canvas-ui:node-thumbnail-display", {
      hasCanvasStress: Boolean(canvasStress),
      closedThumbnailImageElements,
      closedOriginalImageElements,
      openThumbnailImageElements,
      openOriginalImageElements,
      closedImageSamples: canvasStress?.closedAgent?.beforeStats?.imageSamples ?? null,
      openImageSamples: canvasStress?.openAgent?.beforeStats?.imageSamples ?? null,
    });
  }

  const canvasInteractionModeActions = requiredCanvasActions.filter((action) => action && !action.skipped);
  const failedInteractionModeActions = canvasInteractionModeActions.filter(
    (action) => !action.interactionModeSamples?.some((sample) => sample.active) || action.interactionModeAfterSettled !== false
  );
  if (canvasStress && canvasInteractionModeActions.length > 0 && failedInteractionModeActions.length === 0) {
    recorder.pass("canvas-ui:interaction-mode", {
      checkedActions: canvasInteractionModeActions.map((action) => action.name),
      activatedActions: canvasInteractionModeActions.filter((action) => action.interactionModeSamples?.some((sample) => sample.active)).length,
    });
  } else {
    recorder.fail("canvas-ui:interaction-mode", {
      hasCanvasStress: Boolean(canvasStress),
      checkedActions: canvasInteractionModeActions.map((action) => action.name),
      failedActions: failedInteractionModeActions.map((action) => ({
        name: action.name,
        samples: action.interactionModeSamples ?? null,
        afterSettled: action.interactionModeAfterSettled ?? null,
      })),
    });
  }

  recorder.pass("canvas-ui:agent-closed-metrics", {
    pan: summarizeCanvasAction(closedActions.pan),
    zoom: summarizeCanvasAction(closedActions.zoom),
    drag: summarizeCanvasAction(closedActions.drag),
  });
  recorder.pass("canvas-ui:agent-open-metrics", {
    pan: summarizeCanvasAction(openActions.pan),
    zoom: summarizeCanvasAction(openActions.zoom),
    drag: summarizeCanvasAction(openActions.drag),
  });
  recorder.pass("canvas-ui:image-request-diagnostics", {
    originalRequestCount: canvasStress?.mediaRequests?.originalRequestCount ?? null,
    originalUniqueRequestCount: canvasStress?.mediaRequests?.originalUniqueRequestCount ?? null,
    originalDuplicateRequestCount: canvasStress?.mediaRequests?.originalDuplicateRequestCount ?? null,
    originalResponseCount: canvasStress?.mediaRequests?.originalResponseCount ?? null,
    originalBytes: canvasStress?.mediaRequests?.originalBytes ?? null,
    thumbnailResponseCount: canvasStress?.mediaRequests?.thumbnailResponseCount ?? null,
    thumbnailUniqueResponseCount: canvasStress?.mediaRequests?.thumbnailUniqueResponseCount ?? null,
    thumbnailBytes: canvasStress?.mediaRequests?.thumbnailBytes ?? null,
    closedAgentImageSourceCounts: canvasStress?.closedAgent?.beforeStats?.imageSourceCounts ?? null,
    openAgentImageSourceCounts: canvasStress?.openAgent?.beforeStats?.imageSourceCounts ?? null,
    closedAgentBackgroundImageSourceCounts: canvasStress?.closedAgent?.beforeStats?.backgroundImageSourceCounts ?? null,
    openAgentBackgroundImageSourceCounts: canvasStress?.openAgent?.beforeStats?.backgroundImageSourceCounts ?? null,
  });

  return report;
}

async function main() {
  if (hasArg("--browser-run")) {
    const baseUrl = getArgValue("--base-url") || process.env.MINFLOW_VERIFY_BASE_URL || DEFAULT_BASE_URL;
    await runBrowserVerification(baseUrl, {
      reportFile: getArgValue("--report-file"),
      workflowPath: getWorkflowBrowserPath(),
      minimapVisibleOverride,
    });
    return;
  }

  const recorder = createRecorder();
  const baseUrl = (getArgValue("--base-url") || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const shouldStartServer = hasArg("--start");
  let serverProcess = null;

  try {
    if (shouldStartServer) {
      serverProcess = startServer(baseUrl);
    }

    await waitForServer(baseUrl);

    const assetsUrl = `${baseUrl}${DEFAULT_ASSETS_PATH}`;
    const historyUrl = `${baseUrl}${DEFAULT_HISTORY_PATH}`;
    const assets = await assertListApi(recorder, { label: "assets-api", url: assetsUrl, budgetBytes: BUDGETS.assetsBytes });
    const history = await assertListApi(recorder, { label: "history-api", url: historyUrl, budgetBytes: BUDGETS.historyBytes });

    const assetItems = assets?.payload?.items ?? [];
    const historyItems = history?.payload?.items ?? [];
    const firstAssetThumbnail = assetItems.find((item) => item.thumbnailUrl)?.thumbnailUrl;
    const firstHistoryThumbnail = historyItems.find((item) => item.thumbnailUrl)?.thumbnailUrl;
    const firstImageAsset = assets?.payload?.items?.find((item) => item.mediaType === "image" && item.url) ?? null;

    await assertImmutableImage(recorder, "asset-thumbnail", baseUrl, firstAssetThumbnail, {
      skippable: assetItems.length === 0,
      skipReason: "no-asset-sample",
    });
    await assertImmutableImage(recorder, "history-thumbnail", baseUrl, firstHistoryThumbnail, {
      skippable: historyItems.length === 0,
      skipReason: "no-history-sample",
    });

    const bundle = await checkClientBundle(recorder);
    await assertWorkflowCacheSourceGuards(recorder);
    const thumbnails = await assertThumbnailBudget(recorder, baseUrl, assets, history);
    const historyNextPage = await assertHistoryNextPage(recorder, baseUrl, history);
    const assetOriginal = await assertAssetOriginalLoads(recorder, baseUrl, assets);
    let browser = null;

    if (shouldRunBrowserVerification()) {
      browser = await runBrowserVerificationFromMain(
        baseUrl,
        {
          assets,
          history,
          firstImageAsset,
        },
        recorder
      );
    } else {
      recorder.pass("browser:skipped", { reason: "run with --browser or MINFLOW_VERIFY_BROWSER=1 for UI interaction checks" });
    }

    const summary = {
      baseUrl,
      budgets: BUDGETS,
      assets: assets
        ? {
            elapsedMs: assets.elapsedMs,
            bytes: assets.bytes,
            total: assets.payload?.total ?? 0,
            itemCount: assets.payload?.items?.length ?? 0,
          }
        : null,
      history: history
        ? {
            elapsedMs: history.elapsedMs,
            bytes: history.bytes,
            total: history.payload?.total ?? 0,
            itemCount: history.payload?.items?.length ?? 0,
            hasMore: Boolean(history.payload?.hasMore),
            nextCursor: history.payload?.nextCursor ?? null,
          }
        : null,
      browser,
      thumbnails,
      historyNextPage,
      assetOriginal,
      bundle,
      checks: recorder.all(),
    };

    console.log(JSON.stringify(summary, null, 2));
    if (recorder.failed().length > 0) process.exitCode = 1;
  } finally {
    await stopServer(serverProcess);
  }
}

const runner = fixtureMode ? runFixtureMode : main;

runner().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
