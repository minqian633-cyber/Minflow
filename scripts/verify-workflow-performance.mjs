import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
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
  const assetCount = 12;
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

function createFixtureWorkflowNode(index) {
  const nodeId = `text-perf-${index}`;
  const prompt = `workflow performance text node ${index}`;

  return {
    id: nodeId,
    type: "workflowNode",
    position: {
      x: (index % 3) * 320,
      y: Math.floor(index / 3) * 220,
    },
    data: {
      kind: "text",
      title: `Perf Text ${index + 1}`,
      eyebrow: "Text",
      status: "idle",
      params: {
        prompt,
        model: "verify",
        mode: "script",
      },
      references: [],
      suggestions: [{ icon: "pen", label: "Write" }],
      inputs: [{ id: "text", label: "Input", kind: "text", multiple: true, required: false, sourceNodeIds: [] }],
      outputs: [{ id: "text", label: "Text", kind: "text", artifactIds: [`artifact-${nodeId}-text-current`] }],
      artifacts: [
        {
          id: `artifact-${nodeId}-text-current`,
          kind: "text",
          label: `Perf Text ${index + 1}`,
          createdAt: createTimestamp(index + 1),
          sourceNodeId: nodeId,
          sourceOutputId: "text",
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
    nodes: Array.from({ length: 3 }, (_, index) => createFixtureWorkflowNode(index)),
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
      if (assetsResponse.status < 500 && assetsPayload?.total === 12 && historyResponse.status < 500 && historyPayload?.total === 36) return;
      lastError = `assets=${assetsResponse.status}/${assetsPayload?.total ?? "unknown"} history=${historyResponse.status}/${
        historyPayload?.total ?? "unknown"
      }`;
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
  let server = null;

  try {
    await writeFixtureStore(dataRoot, fixtureImageRoot);
    await writeFixtureProject(dataRoot);
    server = startFixtureServer(port, dataRoot, fixtureImageRoot);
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
  const canvasPath = path.join(process.cwd(), "src", "components", "workflow", "WorkflowCanvas.tsx");
  const content = await readFile(canvasPath, "utf8");
  const checks = [
    { name: "source:45s-cache-ttl", ok: /ASSET_HISTORY_LIST_CACHE_TTL_MS\s*=\s*45_000/.test(content) },
    { name: "source:asset-cache-fresh-return", ok: /!options\.force\s*&&\s*isFresh\)\s*return/.test(content) },
    { name: "source:asset-inflight-dedupe", ok: /cached\?\.isFetching\s*&&\s*cached\.inFlightPromise/.test(content) },
    { name: "source:history-load-more-cursor", ok: /cursor,\s*\n\s*}\);/.test(content) && /limit:\s*ASSET_HISTORY_PAGE_LIMIT/.test(content) },
    { name: "source:workflow-visible-render-window", ok: /<ReactFlow[\s\S]*onlyRenderVisibleElements/.test(content) },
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

async function runBrowserVerification(baseUrl, options) {
  const reportFile = options.reportFile;
  const workflowPath = options.workflowPath || getWorkflowBrowserPath();
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const page = await context.newPage();
    const baseOrigin = new URL(baseUrl).origin;
    const assetListRequests = [];
    const historyListRequests = [];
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

        if (!isThumbnail || thumbnailBytesByUrl.has(response.url()) || !response.ok()) return;
        const bytes = (await response.body()).length;
        thumbnailBytesByUrl.set(response.url(), bytes);
        thumbnailResponses.push({
          pathname: url.pathname,
          bytes,
          cacheControl: response.headers()["cache-control"] || "",
        });
      } catch {
        // ignore response body failures
      }
    });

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
      reject(new Error("browser verification timed out after 60s"));
    }, 60_000);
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

  return report;
}

async function main() {
  if (hasArg("--browser-run")) {
    const baseUrl = getArgValue("--base-url") || process.env.MINFLOW_VERIFY_BASE_URL || DEFAULT_BASE_URL;
    await runBrowserVerification(baseUrl, { reportFile: getArgValue("--report-file"), workflowPath: getWorkflowBrowserPath() });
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
