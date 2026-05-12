import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const DEFAULT_BASE_URL = (process.env.MINFLOW_VERIFY_BASE_URL || "http://127.0.0.1:3020").replace(/\/+$/, "");
const DEFAULT_WORKFLOW_PATH = "/studio/workflow";
const DEFAULT_ASSETS_PATH = "/api/assets?scope=personal&limit=30";
const DEFAULT_HISTORY_PATH = "/api/canvases/canvas_001/history?mediaType=image&sort=desc&limit=30";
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

  while (Date.now() < deadline) {
    try {
      const response = await fetch(baseUrl, { redirect: "manual" });
      if (response.status < 500) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(
    `workflow server not reachable at ${baseUrl}${lastError instanceof Error ? ` (${lastError.message})` : ""}`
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

async function assertImmutableImage(recorder, label, baseUrl, imageUrl) {
  if (!imageUrl) {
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
  const asset = assets?.payload?.items?.find((item) => item.mediaType === "image" && item.url);
  if (!asset) {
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
  const chunkRoot = path.join(process.cwd(), ".next", "static", "chunks");
  if (!existsSync(chunkRoot)) {
    recorder.fail("bundle:exists", { chunkRoot });
    return { chunkRoot, findings: [] };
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
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  const baseOrigin = new URL(baseUrl).origin;
  const assetListRequests = [];
  const historyListRequests = [];
  const thumbnailResponses = [];
  const thumbnailBytesByUrl = new Map();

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
      if (url.pathname === "/api/canvases/canvas_001/history") {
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
  await page.goto(`${baseUrl}${DEFAULT_WORKFLOW_PATH}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("workflow-canvas-root").waitFor({ state: "visible", timeout: 15_000 });
  const pageEnterMs = Number((performance.now() - pageEnterStartedAt).toFixed(1));

  const openModal = async (dockTestId, modalTestId) => {
    const startedAt = performance.now();
    await page.getByTestId(dockTestId).click();
    await page.getByTestId(modalTestId).waitFor({ state: "visible", timeout: 10_000 });
    return Number((performance.now() - startedAt).toFixed(1));
  };

  const closeModal = async (dockTestId, modalTestId) => {
    await page.getByTestId(dockTestId).click();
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
  await browser.close();

  const report = {
    pageUrl: `${baseUrl}${DEFAULT_WORKFLOW_PATH}`,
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
}

async function runBrowserVerificationFromMain(baseUrl, apiSummary, recorder) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "minflow-workflow-perf-"));
  const reportFile = path.join(tempDir, "browser-report.json");
  const env = {
    ...process.env,
    MINFLOW_VERIFY_BASE_URL: baseUrl,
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

  if (report.assetPreview.opened && report.assetPreview.hasImage && report.assetPreview.matchesOriginal) {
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
    await runBrowserVerification(baseUrl, { reportFile: getArgValue("--report-file") });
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

    const firstAssetThumbnail = assets?.payload?.items?.find((item) => item.thumbnailUrl)?.thumbnailUrl;
    const firstHistoryThumbnail = history?.payload?.items?.find((item) => item.thumbnailUrl)?.thumbnailUrl;
    const firstImageAsset = assets?.payload?.items?.find((item) => item.mediaType === "image" && item.url) ?? null;

    await assertImmutableImage(recorder, "asset-thumbnail", baseUrl, firstAssetThumbnail);
    await assertImmutableImage(recorder, "history-thumbnail", baseUrl, firstHistoryThumbnail);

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

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
