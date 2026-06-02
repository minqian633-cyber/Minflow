import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { cp, mkdir, mkdtemp, rm, stat, symlink, writeFile, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const baseUrl = (process.env.MINFLOW_VERIFY_BASE_URL || "http://127.0.0.1:3020").replace(/\/+$/, "");
const imageRoot = process.env.MINFLOW_IMAGE_ROOT || "D:\\AI\\Minflow-images";
const base64Pattern = /data:image\/[^"'\\\s]+;base64,|;base64,/i;
const verifyImageBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
  "base64"
);
const checks = [];
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = fileURLToPath(import.meta.url);
const fixtureMode = process.argv.includes("--fixture") || process.env.MINFLOW_VERIFY_MEDIA_FIXTURE === "1";

function pass(name, details = {}) {
  checks.push({ name, ok: true, ...details });
}

function fail(name, details = {}) {
  checks.push({ name, ok: false, ...details });
}

function readSource(relativePath) {
  return readFileSync(path.join(appRoot, relativePath), "utf8");
}

function assertLocalImagePublicPathGuard() {
  const files = [
    "src/lib/comfly.ts",
    "src/app/api/generate-screen/route.ts",
    "src/features/detail-page/services/longpage/LongPageStitcher.ts",
    "src/features/detail-page/services/longpage/stitch/JoinFeasibilityAnalyzer.ts",
  ];

  for (const file of files) {
    const source = readSource(file);
    const usesUnsafePrefixGuard = source.includes("publicPath.startsWith(publicRoot)") || source.includes("publicPath.startsWith(PUBLIC_ROOT)");
    if (usesUnsafePrefixGuard) {
      fail("local-image-public-path-guard", { file, reason: "unsafe-prefix-guard" });
      continue;
    }

    if (source.includes("isPathInsideDirectory") && source.includes("relative(") && source.includes("isAbsolute(")) {
      pass("local-image-public-path-guard", { file });
    } else {
      fail("local-image-public-path-guard", { file, reason: "missing-relative-path-guard" });
    }
  }
}

async function fetchText(url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  return { response, text };
}

async function assertListApi(pathname, name) {
  const first = await fetchText(`${baseUrl}${pathname}`);
  const etag = first.response.headers.get("etag");
  if (!first.response.ok) {
    fail(`${name}:200`, { status: first.response.status });
    return null;
  }
  if (base64Pattern.test(first.text)) {
    fail(`${name}:no-base64`);
  } else {
    pass(`${name}:no-base64`, { bytes: Buffer.byteLength(first.text) });
  }
  if (!etag) {
    fail(`${name}:etag`);
  } else {
    const second = await fetch(`${baseUrl}${pathname}`, { headers: { "If-None-Match": etag } });
    if (second.status === 304) pass(`${name}:304`);
    else fail(`${name}:304`, { status: second.status });
  }
  return JSON.parse(first.text);
}

async function assertImage(url, name) {
  const response = await fetch(`${baseUrl}${url}`);
  const contentType = response.headers.get("content-type") || "";
  const cacheControl = response.headers.get("cache-control") || "";
  if (response.status === 200 && contentType.startsWith("image/") && cacheControl.includes("immutable")) {
    pass(name, { contentType, cacheControl });
  } else {
    fail(name, { status: response.status, contentType, cacheControl });
  }
}

async function assertDownload(pathname, name) {
  const { response, text } = await fetchText(`${baseUrl}${pathname}`, { method: "POST" });
  const payload = text ? JSON.parse(text) : null;
  const filePath = typeof payload?.filePath === "string" ? payload.filePath : "";
  const fileInfo = filePath ? await stat(filePath).catch(() => null) : null;
  if (response.ok && payload?.ok === true && fileInfo?.isFile() && fileInfo.size > 0) {
    pass(name, { sizeBytes: fileInfo.size });
  } else {
    fail(name, {
      status: response.status,
      ok: payload?.ok,
      hasFilePath: Boolean(filePath),
      fileSize: fileInfo?.size,
      error: payload?.error,
    });
  }
}

async function assertNodeImageDownload() {
  const formData = new FormData();
  formData.set("file", new Blob([verifyImageBytes], { type: "image/png" }), "verify-node.png");
  formData.set("fileName", "verify-node.png");

  const { response, text } = await fetchText(`${baseUrl}/api/workflow/node-image-download`, {
    method: "POST",
    body: formData,
  });
  const payload = text ? JSON.parse(text) : null;
  const filePath = typeof payload?.filePath === "string" ? payload.filePath : "";
  const fileInfo = filePath ? await stat(filePath).catch(() => null) : null;
  if (response.ok && payload?.ok === true && fileInfo?.isFile() && fileInfo.size === verifyImageBytes.length) {
    pass("node-image-download", { sizeBytes: fileInfo.size });
  } else {
    fail("node-image-download", {
      status: response.status,
      ok: payload?.ok,
      hasFilePath: Boolean(filePath),
      fileSize: fileInfo?.size,
      error: payload?.error,
    });
  }
}

async function assertUseRecord(pathname, name, targetType, targetId) {
  const { response, text } = await fetchText(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ canvasId: "canvas_001", action: "click_use" }),
  });
  const payload = text ? JSON.parse(text) : null;
  const item = payload?.item;
  if (
    response.ok &&
    item?.targetType === targetType &&
    item?.targetId === targetId &&
    item?.canvasId === "canvas_001"
  ) {
    pass(name);
  } else {
    fail(name, {
      status: response.status,
      targetType: item?.targetType,
      targetId: item?.targetId,
      error: payload?.error,
    });
  }
}

async function assertPostBlocked(pathname, name) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ canvasId: "canvas_001" }),
  });
  if (response.status >= 400 && response.status !== 500) {
    pass(name, { status: response.status });
  } else {
    fail(name, { status: response.status });
  }
}

async function assertBlocked(pathname, name) {
  const response = await fetch(`${baseUrl}${pathname}`);
  if (response.status >= 400 && response.status !== 500) {
    pass(name, { status: response.status });
  } else {
    fail(name, { status: response.status });
  }
}

async function withTempNonImageFile(relativePath, callback) {
  const filePath = path.join(imageRoot, ...relativePath.split("/"));
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, "{}\n", "utf-8");
  try {
    await callback();
  } finally {
    await unlink(filePath).catch(() => undefined);
  }
}

function spawnCommand(command, args, options = {}) {
  return spawn(command, args, {
    ...options,
    shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(command),
  });
}

function fixtureNodeOptions() {
  return [process.env.NODE_OPTIONS, "--preserve-symlinks", "--preserve-symlinks-main"].filter(Boolean).join(" ");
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

function toEnvPath(value) {
  return value.replace(/\\/g, "/");
}

async function writeFixtureStore(dataRoot, fixtureImageRoot) {
  const assetOriginalRef = "assets/originals/verify-asset.png";
  const assetThumbRef = "assets/thumbnails/verify-asset.png";
  const historyOriginalRef = "history/originals/verify-history.png";
  const historyThumbRef = "history/thumbnails/verify-history.png";
  const imageBytes = verifyImageBytes;
  const now = createTimestamp(1);

  await mkdir(path.join(fixtureImageRoot, "assets", "originals"), { recursive: true });
  await mkdir(path.join(fixtureImageRoot, "assets", "thumbnails"), { recursive: true });
  await mkdir(path.join(fixtureImageRoot, "history", "originals"), { recursive: true });
  await mkdir(path.join(fixtureImageRoot, "history", "thumbnails"), { recursive: true });

  for (const ref of [assetOriginalRef, assetThumbRef, historyOriginalRef, historyThumbRef]) {
    await writeFile(path.join(fixtureImageRoot, ...ref.split("/")), imageBytes);
  }

  await mkdir(dataRoot, { recursive: true });
  await writeFile(
    path.join(dataRoot, "assets.json"),
    JSON.stringify(
      [
        {
          id: "asset_verify_001",
          userId: "user_001",
          projectId: null,
          canvasId: "canvas_001",
          name: "Verify Asset",
          description: "media route verification asset",
          mediaType: "image",
          category: "object",
          scope: "personal",
          source: "imported",
          url: "/api/asset-media/assets/originals/verify-asset.png",
          thumbnailUrl: "/api/asset-media/assets/thumbnails/verify-asset.png",
          previewUrl: "/api/asset-media/assets/originals/verify-asset.png",
          mediaRef: assetOriginalRef,
          thumbnailRef: assetThumbRef,
          previewRef: assetOriginalRef,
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
          usedCount: 0,
          lastUsedAt: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          metadata: { modelName: "verify" },
        },
      ],
      null,
      2
    ),
    "utf8"
  );
  await writeFile(
    path.join(dataRoot, "history.json"),
    JSON.stringify(
      [
        {
          id: "history_verify_001",
          userId: "user_001",
          projectId: null,
          canvasId: "canvas_001",
          mediaType: "image",
          status: "success",
          source: "text_to_image",
          title: "Verify History",
          url: "/api/history-media/history/originals/verify-history.png",
          thumbnailUrl: "/api/history-media/history/thumbnails/verify-history.png",
          previewUrl: "/api/history-media/history/originals/verify-history.png",
          mediaRef: historyOriginalRef,
          thumbnailRef: historyThumbRef,
          previewRef: historyOriginalRef,
          mimeType: "image/png",
          sizeBytes: imageBytes.length,
          nodeId: "node_verify",
          runId: "run_verify",
          assetId: null,
          prompt: "verify prompt",
          negativePrompt: "",
          modelName: "verify",
          modelVersion: "test",
          params: { ratio: "1:1" },
          width: 1,
          height: 1,
          durationMs: 1,
          seed: 1,
          costCredits: 0,
          isSavedToAsset: false,
          savedAssetId: null,
          isDeleted: false,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        },
      ],
      null,
      2
    ),
    "utf8"
  );
  await writeFile(path.join(dataRoot, "usage.json"), "[]\n", "utf8");
}

async function copyProjectForFixture(tempProject) {
  await mkdir(tempProject, { recursive: true });
  await cp(path.join(appRoot, "src"), path.join(tempProject, "src"), { recursive: true });
  await mkdir(path.join(tempProject, "public"), { recursive: true });

  for (const file of ["next.config.ts", "tsconfig.json", "package.json", "package-lock.json", "postcss.config.mjs", "next-env.d.ts"]) {
    await cp(path.join(appRoot, file), path.join(tempProject, file), { force: true }).catch(() => undefined);
  }

  await symlink(path.join(appRoot, "node_modules"), path.join(tempProject, "node_modules"), "junction");
}

async function writeFixtureEnv(tempProject, dataRoot, fixtureImageRoot) {
  await writeFile(
    path.join(tempProject, ".env.local"),
    [
      `MINFLOW_ASSET_HISTORY_ROOT=${toEnvPath(dataRoot)}`,
      `MINFLOW_IMAGE_ROOT=${toEnvPath(fixtureImageRoot)}`,
      `MINFLOW_HISTORY_MEDIA_ROOT=${toEnvPath(fixtureImageRoot)}`,
      `MINFLOW_ASSET_MEDIA_ROOT=${toEnvPath(fixtureImageRoot)}`,
      "",
    ].join("\n"),
    "utf8"
  );
}

function startFixtureServer(tempProject, port) {
  const nextBin = path.join(tempProject, "node_modules", "next", "dist", "bin", "next");
  return spawnCommand(process.execPath, [nextBin, "dev", "--webpack", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: tempProject,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: fixtureNodeOptions(),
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
      const response = await fetch(`${fixtureBaseUrl}/api/assets?limit=1`);
      const payload = response.ok ? await response.json() : null;
      if (response.status < 500 && payload?.total === 1) return;
      lastError = `status=${response.status} total=${payload?.total ?? "unknown"}`;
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

async function removeFixtureProject(tempRoot, tempProject) {
  const nodeModulesLink = path.join(tempProject, "node_modules");
  try {
    await rm(nodeModulesLink, { force: true });
  } catch (error) {
    console.warn(`[verify-media] temp node_modules junction cleanup skipped: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  await rm(tempRoot, { recursive: true, force: true });
}

async function runFixtureMode() {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "minflow-verify-media-"));
  const tempProject = path.join(tempRoot, "project");
  const dataRoot = path.join(tempRoot, "asset-history");
  const fixtureImageRoot = path.join(tempRoot, "images");
  const port = await findFreePort();
  const fixtureBaseUrl = `http://127.0.0.1:${port}`;
  let server = null;

  try {
    await writeFixtureStore(dataRoot, fixtureImageRoot);
    await copyProjectForFixture(tempProject);
    await writeFixtureEnv(tempProject, dataRoot, fixtureImageRoot);
    server = startFixtureServer(tempProject, port);
    const getServerLog = collectChildLogs(server);
    await waitForFixtureServer(fixtureBaseUrl, getServerLog);

    const env = {
      ...process.env,
      MINFLOW_VERIFY_BASE_URL: fixtureBaseUrl,
      MINFLOW_IMAGE_ROOT: fixtureImageRoot,
      MINFLOW_VERIFY_MEDIA_FIXTURE: "0",
    };
    const child = spawnCommand(process.execPath, [scriptPath], {
      cwd: appRoot,
      env,
      stdio: "inherit",
      windowsHide: true,
    });
    const exitCode = await new Promise((resolve) => {
      child.once("exit", (code) => resolve(code ?? 1));
    });
    process.exitCode = exitCode;
  } finally {
    await stopServer(server);
    await removeFixtureProject(tempRoot, tempProject);
  }
}

async function main() {
  assertLocalImagePublicPathGuard();

  const assets = await assertListApi("/api/assets?limit=5", "assets-api");
  const history = await assertListApi("/api/canvases/canvas_001/history?mediaType=image&limit=5", "history-api");

  const assetItems = assets?.items ?? [];
  const historyItems = history?.items ?? [];
  const assetThumb = assetItems.find((item) => item.thumbnailUrl)?.thumbnailUrl;
  if (assetThumb) await assertImage(assetThumb, "asset-thumbnail");
  else if (assetItems.length === 0) pass("asset-thumbnail", { skipped: true, reason: "no-asset-sample" });
  else fail("asset-thumbnail", { reason: "no-thumbnail-url" });

  const historyThumb = historyItems.find((item) => item.thumbnailUrl)?.thumbnailUrl;
  if (historyThumb) await assertImage(historyThumb, "history-thumbnail");
  else if (historyItems.length === 0) pass("history-thumbnail", { skipped: true, reason: "no-history-sample" });
  else fail("history-thumbnail", { reason: "no-thumbnail-url" });

  if (assetItems[0]?.id) await assertDownload(`/api/assets/${encodeURIComponent(assetItems[0].id)}/download`, "asset-download");
  else pass("asset-download", { skipped: true, reason: "no-asset-sample" });

  if (historyItems[0]?.id) await assertDownload(`/api/history/${encodeURIComponent(historyItems[0].id)}/download`, "history-download");
  else pass("history-download", { skipped: true, reason: "no-history-sample" });

  await assertNodeImageDownload();

  if (assetItems[0]?.id) {
    await assertUseRecord(`/api/assets/${encodeURIComponent(assetItems[0].id)}/use`, "asset-use-record", "asset", assetItems[0].id);
  } else {
    pass("asset-use-record", { skipped: true, reason: "no-asset-sample" });
  }

  if (historyItems[0]?.id) {
    await assertUseRecord(`/api/history/${encodeURIComponent(historyItems[0].id)}/use`, "history-use-record", "history", historyItems[0].id);
  } else {
    pass("history-use-record", { skipped: true, reason: "no-history-sample" });
  }

  await assertPostBlocked("/api/assets/missing-asset/use", "asset-use-missing");
  await assertPostBlocked("/api/history/missing-history/use", "history-use-missing");

  await assertBlocked("/api/asset-media/assets/thumbnails/%2e%2e/%2e%2e/package.json", "asset-traversal-dotdot");
  await assertBlocked("/api/history-media/history/thumbnails/%2e%2e/%2e%2e/package.json", "history-traversal-dotdot");
  await assertBlocked("/api/asset-media/assets/thumbnails/..%5C..%5Cpackage.json", "asset-traversal-backslash");
  await assertBlocked("/api/history-media/history/thumbnails/..%5C..%5Cpackage.json", "history-traversal-backslash");

  await withTempNonImageFile("assets/thumbnails/verify-non-image.json", async () => {
    await assertBlocked("/api/asset-media/assets/thumbnails/verify-non-image.json", "asset-non-image-json");
  });
  await withTempNonImageFile("history/thumbnails/verify-non-image.env", async () => {
    await assertBlocked("/api/history-media/history/thumbnails/verify-non-image.env", "history-non-image-env");
  });
  await withTempNonImageFile("assets/thumbnails/verify-non-image.ts", async () => {
    await assertBlocked("/api/asset-media/assets/thumbnails/verify-non-image.ts", "asset-non-image-ts");
  });

  console.log(JSON.stringify({ baseUrl, checks }, null, 2));
  if (checks.some((check) => !check.ok)) process.exitCode = 1;
}

const runner = fixtureMode ? runFixtureMode : main;

runner().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
