import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";

const baseUrl = (process.env.MINFLOW_VERIFY_BASE_URL || "http://127.0.0.1:3020").replace(/\/+$/, "");
const imageRoot = process.env.MINFLOW_IMAGE_ROOT || "D:\\AI\\Minflow-images";
const base64Pattern = /data:image\/[^"'\\\s]+;base64,|;base64,/i;
const checks = [];

function pass(name, details = {}) {
  checks.push({ name, ok: true, ...details });
}

function fail(name, details = {}) {
  checks.push({ name, ok: false, ...details });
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

async function main() {
  const assets = await assertListApi("/api/assets?limit=5", "assets-api");
  const history = await assertListApi("/api/canvases/canvas_001/history?mediaType=image&limit=5", "history-api");

  const assetThumb = assets?.items?.find((item) => item.thumbnailUrl)?.thumbnailUrl;
  if (assetThumb) await assertImage(assetThumb, "asset-thumbnail");
  else fail("asset-thumbnail", { reason: "no-thumbnail-url" });

  const historyThumb = history?.items?.find((item) => item.thumbnailUrl)?.thumbnailUrl;
  if (historyThumb) await assertImage(historyThumb, "history-thumbnail");
  else fail("history-thumbnail", { reason: "no-thumbnail-url" });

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

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
