import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import sharp from "sharp";

const appRoot = process.cwd();
const imageRoot = process.env.MINFLOW_IMAGE_ROOT || process.env.MINFLOW_ASSET_MEDIA_ROOT || "D:\\AI\\Minflow-images";
const dataRoot = process.env.MINFLOW_ASSET_HISTORY_ROOT || join(appRoot, ".minflow-data", "asset-history");
const assetsPath = join(dataRoot, "assets.json");
const backupPath = join(dataRoot, "assets.backup.json");
const publicAssetDir = join(appRoot, "public", "minflow-assets");
const originalsDir = join(imageRoot, "assets", "originals");
const thumbnailsDir = join(imageRoot, "assets", "thumbnails");

const assetMediaPrefix = "/api/asset-media";
const historyMediaPrefix = "/api/history-media";
const publicAssetPrefix = "/minflow-assets/";

const extensionMime = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

function isDataUrl(value) {
  return typeof value === "string" && /^data:[^,]+,/i.test(value);
}

function parseDataUrl(dataUrl) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) throw new Error("invalid-data-url");
  const header = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);
  const mimeType = /^data:([^;,]+)/i.exec(header)?.[1] ?? "application/octet-stream";
  const buffer = /;base64/i.test(header) ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload));
  return { buffer, mimeType };
}

function refToUrl(prefix, ref) {
  return `${prefix}/${ref
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

function refFromApiUrl(url, prefix) {
  if (!url.startsWith(`${prefix}/`)) return null;
  return url
    .slice(prefix.length + 1)
    .split("/")
    .map((segment) => decodeURIComponent(segment))
    .join("/");
}

function mimeForPath(path) {
  const extension = extname(path).replace(".", "").toLowerCase();
  return extensionMime[extension] ?? "application/octet-stream";
}

function pathForUrl(url) {
  if (url.startsWith(publicAssetPrefix)) return resolve(publicAssetDir, ...url.slice(publicAssetPrefix.length).split("/"));

  const assetRef = refFromApiUrl(url, assetMediaPrefix);
  if (assetRef?.startsWith("assets/")) return resolve(imageRoot, ...assetRef.split("/"));

  const historyRef = refFromApiUrl(url, historyMediaPrefix);
  if (historyRef?.startsWith("history/")) return resolve(imageRoot, ...historyRef.split("/"));

  if (/^[a-zA-Z]:[\\/]/.test(url)) return resolve(url);
  return null;
}

async function readSource(url) {
  if (isDataUrl(url)) {
    const parsed = parseDataUrl(url);
    return { buffer: parsed.buffer, mimeType: parsed.mimeType, sizeBytes: parsed.buffer.length };
  }

  const filePath = pathForUrl(url);
  if (!filePath) return null;
  const buffer = await readFile(filePath).catch(() => null);
  if (!buffer) return null;
  const info = await stat(filePath).catch(() => null);
  return { buffer, mimeType: mimeForPath(filePath), sizeBytes: info?.size ?? buffer.length };
}

async function ensureDirs() {
  await mkdir(dataRoot, { recursive: true });
  await mkdir(originalsDir, { recursive: true });
  await mkdir(thumbnailsDir, { recursive: true });
}

async function makeThumbnail(buffer, outputPath) {
  await sharp(buffer)
    .rotate()
    .resize({ width: 384, height: 384, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toFile(outputPath);
}

async function prepareAsset(asset) {
  if (asset.mediaType !== "image" || asset.isDeleted) return { asset, status: "skipped" };

  const existingRef = typeof asset.thumbnailRef === "string" ? asset.thumbnailRef : refFromApiUrl(asset.thumbnailUrl ?? "", assetMediaPrefix);
  if (existingRef?.startsWith("assets/thumbnails/") && existsSync(join(imageRoot, ...existingRef.split("/")))) {
    return { asset, status: "skipped" };
  }

  const source = await readSource(asset.url);
  if (!source) return { asset, status: "failed", warning: "source-not-found" };

  const hash = createHash("sha256").update(source.buffer).digest("hex");
  const thumbnailRef = `assets/thumbnails/${hash}.webp`;
  const thumbnailPath = join(imageRoot, ...thumbnailRef.split("/"));
  const thumbnailExisted = existsSync(thumbnailPath);

  try {
    if (!thumbnailExisted) await makeThumbnail(source.buffer, thumbnailPath);
  } catch (error) {
    return { asset, status: "failed", warning: error instanceof Error ? error.message : "thumbnail-failed" };
  }

  const metadata = await sharp(source.buffer).metadata().catch(() => ({}));
  const next = {
    ...asset,
    thumbnailRef,
    thumbnailUrl: refToUrl(assetMediaPrefix, thumbnailRef),
    previewUrl: asset.previewUrl && !isDataUrl(asset.previewUrl) ? asset.previewUrl : asset.url,
    mimeType: asset.mimeType ?? source.mimeType,
    sizeBytes: asset.sizeBytes ?? source.sizeBytes,
    width: asset.width ?? metadata.width,
    height: asset.height ?? metadata.height,
  };

  return { asset: next, status: thumbnailExisted ? "reused" : "generated" };
}

function assetOriginalBytes(asset) {
  const path = typeof asset.url === "string" ? pathForUrl(asset.url) : null;
  if (!path || !existsSync(path)) return 0;
  return stat(path).then((info) => info.size).catch(() => 0);
}

function assetThumbnailBytes(asset) {
  const ref = typeof asset.thumbnailRef === "string" ? asset.thumbnailRef : refFromApiUrl(asset.thumbnailUrl ?? "", assetMediaPrefix);
  if (!ref) return Promise.resolve(0);
  const path = join(imageRoot, ...ref.split("/"));
  if (!existsSync(path)) return Promise.resolve(0);
  return stat(path).then((info) => info.size).catch(() => 0);
}

async function sumBytes(assets, reader) {
  let total = 0;
  for (const asset of assets) total += await reader(asset);
  return total;
}

async function main() {
  await ensureDirs();

  if (!existsSync(assetsPath)) {
    console.log(JSON.stringify({ migrated: 0, changed: 0, generated: 0, reused: 0, skipped: 0, failed: 0, warnings: ["assets.json not found"] }, null, 2));
    return;
  }

  if (!existsSync(backupPath)) await copyFile(assetsPath, backupPath);

  const beforeBytes = (await readFile(assetsPath)).byteLength;
  const assets = JSON.parse(await readFile(assetsPath, "utf-8"));
  const activeImagesBefore = assets.filter((asset) => asset.mediaType === "image" && !asset.isDeleted);
  const activeOriginalBytesBefore = await sumBytes(activeImagesBefore, assetOriginalBytes);

  let changed = 0;
  let generated = 0;
  let reused = 0;
  let skipped = 0;
  let failed = 0;
  const warnings = [];
  const nextAssets = [];

  for (const asset of assets) {
    const result = await prepareAsset(asset);
    nextAssets.push(result.asset);
    if (result.asset !== asset) changed += 1;
    if (result.status === "generated") generated += 1;
    if (result.status === "reused") reused += 1;
    if (result.status === "skipped") skipped += 1;
    if (result.status === "failed") {
      failed += 1;
      warnings.push({ id: asset.id, warning: result.warning });
    }
  }

  await writeFile(assetsPath, JSON.stringify(nextAssets, null, 2), "utf-8");

  const afterBytes = (await readFile(assetsPath)).byteLength;
  const activeImagesAfter = nextAssets.filter((asset) => asset.mediaType === "image" && !asset.isDeleted);
  const activeThumbnailBytesAfter = await sumBytes(activeImagesAfter, assetThumbnailBytes);

  console.log(
    JSON.stringify(
      {
        migrated: assets.length,
        changed,
        generated,
        reused,
        skipped,
        failed,
        beforeBytes,
        afterBytes,
        activeImageAssets: activeImagesAfter.length,
        activeOriginalBytesBefore,
        activeThumbnailBytesAfter,
        backupPath,
        imageRoot,
        warningCount: warnings.length,
        warnings: warnings.slice(0, 20),
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
