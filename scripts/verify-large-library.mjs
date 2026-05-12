import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const HISTORY_COUNT = 500;
const ASSET_COUNT = 200;
const LARGE_HISTORY_COUNT = 2000;
const CANVAS_ID = "canvas_001";
const PAGE_LIMIT = 30;
const ASSETS_BUDGET_BYTES = 100 * 1024;
const HISTORY_BUDGET_BYTES = 150 * 1024;
const BASE64_PATTERN = /data:image\/[^"'\\\s]+;base64,|;base64,/i;

const checks = [];

function pass(name, details = {}) {
  checks.push({ name, ok: true, ...details });
}

function fail(name, details = {}) {
  checks.push({ name, ok: false, ...details });
}

function bytesOf(text) {
  return Buffer.byteLength(text, "utf8");
}

function spawnCommand(command, args, options = {}) {
  return spawn(command, args, {
    ...options,
    shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(command),
  });
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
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

function createAssets(count) {
  return Array.from({ length: count }, (_, index) => {
    const hash = `asset-${String(index).padStart(4, "0")}`;
    const createdAt = createTimestamp(count - index);
    return {
      id: `asset_large_${index}`,
      userId: "user_001",
      projectId: null,
      canvasId: CANVAS_ID,
      name: `Large Asset ${index + 1}`,
      description: "large library verification asset",
      mediaType: "image",
      category: index % 2 === 0 ? "object" : "style",
      scope: "personal",
      source: "generated",
      url: `/api/asset-media/assets/originals/${hash}.webp`,
      thumbnailUrl: `/api/asset-media/assets/thumbnails/${hash}.webp`,
      previewUrl: `/api/asset-media/assets/originals/${hash}.webp`,
      mediaRef: `assets/originals/${hash}.webp`,
      thumbnailRef: `assets/thumbnails/${hash}.webp`,
      previewRef: `assets/originals/${hash}.webp`,
      mimeType: "image/webp",
      fileExt: "webp",
      sizeBytes: 4096 + index,
      width: 1024,
      height: 1024,
      tags: ["verify", "large-library"],
      isFavorite: false,
      isDeleted: false,
      sourceHistoryId: null,
      sourceRunId: null,
      sourceNodeId: null,
      sourceAssetId: null,
      usedCount: index % 7,
      lastUsedAt: index % 3 === 0 ? createdAt : null,
      createdAt,
      updatedAt: createdAt,
      deletedAt: null,
      metadata: {
        prompt: `Lightweight prompt ${index + 1}`,
        modelName: "verify-model",
      },
    };
  });
}

function createHistory(count) {
  return Array.from({ length: count }, (_, index) => {
    const hash = `history-${String(index).padStart(5, "0")}`;
    const createdAt = createTimestamp(count - index);
    return {
      id: `history_large_${index}`,
      userId: "user_001",
      projectId: null,
      canvasId: CANVAS_ID,
      mediaType: "image",
      status: "success",
      source: index % 2 === 0 ? "text_to_image" : "image_to_image",
      title: `Large History ${index + 1}`,
      url: `/api/history-media/history/originals/${hash}.webp`,
      thumbnailUrl: `/api/history-media/history/thumbnails/${hash}.webp`,
      previewUrl: `/api/history-media/history/originals/${hash}.webp`,
      mediaRef: `history/originals/${hash}.webp`,
      thumbnailRef: `history/thumbnails/${hash}.webp`,
      previewRef: `history/originals/${hash}.webp`,
      mimeType: "image/webp",
      sizeBytes: 8192 + index,
      nodeId: `node_${index % 20}`,
      runId: `run_${index}`,
      assetId: null,
      prompt: `Large library prompt ${index + 1}`,
      negativePrompt: "",
      modelName: "verify-model",
      modelVersion: "test",
      params: {
        ratio: "1:1",
        resolution: "1k",
      },
      width: 1024,
      height: 1024,
      durationMs: 1000 + index,
      seed: index,
      costCredits: 0,
      isSavedToAsset: false,
      savedAssetId: null,
      isDeleted: false,
      createdAt,
      updatedAt: createdAt,
      deletedAt: null,
    };
  });
}

async function seedStore(dataRoot, { assetCount, historyCount }) {
  await mkdir(dataRoot, { recursive: true });
  await writeFile(path.join(dataRoot, "assets.json"), JSON.stringify(createAssets(assetCount), null, 2), "utf8");
  await writeFile(path.join(dataRoot, "history.json"), JSON.stringify(createHistory(historyCount), null, 2), "utf8");
  await writeFile(path.join(dataRoot, "usage.json"), "[]\n", "utf8");
}

async function fetchText(baseUrl, pathname, init) {
  const startedAt = performance.now();
  const response = await fetch(`${baseUrl}${pathname}`, init);
  const text = await response.text();
  return {
    response,
    text,
    bytes: bytesOf(text),
    elapsedMs: Number((performance.now() - startedAt).toFixed(1)),
    payload: text ? JSON.parse(text) : null,
  };
}

async function assertEtag304(baseUrl, pathname, label, first) {
  const etag = first.response.headers.get("etag");
  if (!etag) {
    fail(`${label}:etag`, { reason: "missing-etag" });
    return;
  }

  const second = await fetch(`${baseUrl}${pathname}`, { headers: { "If-None-Match": etag } });
  if (second.status === 304) pass(`${label}:304`, { etagLength: etag.length });
  else fail(`${label}:304`, { status: second.status, etagLength: etag.length });
}

async function assertListPage(baseUrl, options) {
  const first = await fetchText(baseUrl, options.pathname);
  const items = first.payload?.items ?? [];
  const ids = new Set(items.map((item) => item.id));

  if (first.response.ok) pass(`${options.label}:status`, { status: first.response.status });
  else fail(`${options.label}:status`, { status: first.response.status });

  if (items.length === PAGE_LIMIT) pass(`${options.label}:limit`, { itemCount: items.length });
  else fail(`${options.label}:limit`, { itemCount: items.length, expected: PAGE_LIMIT });

  if (first.payload?.total === options.expectedTotal) pass(`${options.label}:total`, { total: first.payload.total });
  else fail(`${options.label}:total`, { total: first.payload?.total, expected: options.expectedTotal });

  if (first.payload?.hasMore === true) pass(`${options.label}:hasMore`, { hasMore: first.payload.hasMore });
  else fail(`${options.label}:hasMore`, { hasMore: first.payload?.hasMore });

  if (first.payload?.nextCursor === String(PAGE_LIMIT)) pass(`${options.label}:nextCursor`, { nextCursor: first.payload.nextCursor });
  else fail(`${options.label}:nextCursor`, { nextCursor: first.payload?.nextCursor, expected: String(PAGE_LIMIT) });

  if (items.length < options.expectedTotal) pass(`${options.label}:not-full-list`, { itemCount: items.length, total: options.expectedTotal });
  else fail(`${options.label}:not-full-list`, { itemCount: items.length, total: options.expectedTotal });

  if (first.bytes < options.budgetBytes) pass(`${options.label}:budget`, { bytes: first.bytes, budgetBytes: options.budgetBytes, elapsedMs: first.elapsedMs });
  else fail(`${options.label}:budget`, { bytes: first.bytes, budgetBytes: options.budgetBytes, elapsedMs: first.elapsedMs });

  if (BASE64_PATTERN.test(first.text)) fail(`${options.label}:no-base64`, { bytes: first.bytes });
  else pass(`${options.label}:no-base64`, { bytes: first.bytes });

  const nextPath = `${options.pathname}&cursor=${encodeURIComponent(first.payload?.nextCursor ?? "")}`;
  const second = await fetchText(baseUrl, nextPath);
  const secondItems = second.payload?.items ?? [];
  const overlap = secondItems.filter((item) => ids.has(item.id)).map((item) => item.id);

  if (secondItems.length === PAGE_LIMIT) pass(`${options.label}:next-page-limit`, { itemCount: secondItems.length });
  else fail(`${options.label}:next-page-limit`, { itemCount: secondItems.length, expected: PAGE_LIMIT });

  if (overlap.length === 0) pass(`${options.label}:next-page-no-overlap`, { cursor: first.payload?.nextCursor });
  else fail(`${options.label}:next-page-no-overlap`, { overlap });

  await assertEtag304(baseUrl, options.pathname, options.label, first);
  return {
    firstBytes: first.bytes,
    firstElapsedMs: first.elapsedMs,
    secondBytes: second.bytes,
    secondElapsedMs: second.elapsedMs,
    firstItemCount: items.length,
    secondItemCount: secondItems.length,
    total: first.payload?.total,
    hasMore: first.payload?.hasMore,
    nextCursor: first.payload?.nextCursor,
    overlapCount: overlap.length,
  };
}

async function assertLargeHistoryFirstPage(baseUrl) {
  const pathname = `/api/canvases/${CANVAS_ID}/history?mediaType=image&sort=desc&limit=${PAGE_LIMIT}`;
  const first = await fetchText(baseUrl, pathname);
  const items = first.payload?.items ?? [];

  if (items.length === PAGE_LIMIT) pass("history-2000:limit", { itemCount: items.length });
  else fail("history-2000:limit", { itemCount: items.length, expected: PAGE_LIMIT });

  if (first.payload?.total === LARGE_HISTORY_COUNT) pass("history-2000:total", { total: first.payload.total });
  else fail("history-2000:total", { total: first.payload?.total, expected: LARGE_HISTORY_COUNT });

  if (first.bytes < HISTORY_BUDGET_BYTES) pass("history-2000:budget", { bytes: first.bytes, budgetBytes: HISTORY_BUDGET_BYTES, elapsedMs: first.elapsedMs });
  else fail("history-2000:budget", { bytes: first.bytes, budgetBytes: HISTORY_BUDGET_BYTES, elapsedMs: first.elapsedMs });

  if (BASE64_PATTERN.test(first.text)) fail("history-2000:no-base64", { bytes: first.bytes });
  else pass("history-2000:no-base64", { bytes: first.bytes });

  await assertEtag304(baseUrl, pathname, "history-2000", first);
  return {
    firstBytes: first.bytes,
    firstElapsedMs: first.elapsedMs,
    itemCount: items.length,
    total: first.payload?.total,
    hasMore: first.payload?.hasMore,
    nextCursor: first.payload?.nextCursor,
  };
}

function startServer({ port, dataRoot, imageRoot }) {
  const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
  return spawnCommand(process.execPath, [nextBin, "start"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      MINFLOW_ASSET_HISTORY_ROOT: dataRoot,
      MINFLOW_IMAGE_ROOT: imageRoot,
      MINFLOW_HISTORY_MEDIA_ROOT: imageRoot,
      MINFLOW_ASSET_MEDIA_ROOT: imageRoot,
    },
    stdio: "pipe",
    windowsHide: true,
  });
}

async function waitForServer(baseUrl, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/assets?limit=1`);
      if (response.status < 500) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`test server not ready at ${baseUrl}${lastError instanceof Error ? ` (${lastError.message})` : ""}`);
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

async function main() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "minflow-large-library-"));
  const dataRoot = path.join(tempRoot, "asset-history");
  const imageRoot = path.join(tempRoot, "images");
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let server = null;
  const summary = {
    tempRoot,
    dataRoot,
    imageRoot,
    realDataTouched: false,
    cleaned: false,
    baseUrl,
    checks,
  };

  try {
    await mkdir(imageRoot, { recursive: true });
    await seedStore(dataRoot, { assetCount: ASSET_COUNT, historyCount: HISTORY_COUNT });
    server = startServer({ port, dataRoot, imageRoot });
    server.stdout?.on("data", () => undefined);
    server.stderr?.on("data", () => undefined);
    await waitForServer(baseUrl);

    summary.assets200 = await assertListPage(baseUrl, {
      label: "assets-200",
      pathname: `/api/assets?scope=personal&limit=${PAGE_LIMIT}`,
      expectedTotal: ASSET_COUNT,
      budgetBytes: ASSETS_BUDGET_BYTES,
    });
    summary.history500 = await assertListPage(baseUrl, {
      label: "history-500",
      pathname: `/api/canvases/${CANVAS_ID}/history?mediaType=image&sort=desc&limit=${PAGE_LIMIT}`,
      expectedTotal: HISTORY_COUNT,
      budgetBytes: HISTORY_BUDGET_BYTES,
    });

    await seedStore(dataRoot, { assetCount: ASSET_COUNT, historyCount: LARGE_HISTORY_COUNT });
    summary.history2000 = await assertLargeHistoryFirstPage(baseUrl);
  } finally {
    await stopServer(server);
    await rm(tempRoot, { recursive: true, force: true });
    summary.cleaned = true;
  }

  console.log(JSON.stringify(summary, null, 2));
  if (checks.some((check) => !check.ok)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
