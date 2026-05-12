import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const appRoot = process.cwd();
const imageRoot = process.env.MINFLOW_IMAGE_ROOT || process.env.MINFLOW_HISTORY_MEDIA_ROOT || "D:\\AI\\Minflow-images";
const dataRoot = process.env.MINFLOW_ASSET_HISTORY_ROOT || join(appRoot, ".minflow-data", "asset-history");
const historyPath = join(dataRoot, "history.json");
const backupPath = join(dataRoot, "history.backup.json");
const originalsDir = join(imageRoot, "history", "originals");
const thumbnailsDir = join(imageRoot, "history", "thumbnails");

const mimeExtension = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
};

function isDataUrl(value) {
  return typeof value === "string" && /^data:[^,]+,/i.test(value);
}

function containsBase64DataUrl(value) {
  return typeof value === "string" && /data:[^,]+;base64,/i.test(value);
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

function extensionForMime(mimeType) {
  return mimeExtension[mimeType.toLowerCase()] ?? "bin";
}

function refToUrl(ref) {
  return `/api/history-media/${ref
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

async function ensureDirs() {
  await mkdir(dataRoot, { recursive: true });
  await mkdir(originalsDir, { recursive: true });
  await mkdir(thumbnailsDir, { recursive: true });
}

async function createThumbnail(buffer, outputPath) {
  await sharp(buffer)
    .rotate()
    .resize({ width: 360, height: 360, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toFile(outputPath);
}

async function storeDataUrl(dataUrl, warnings) {
  const { buffer, mimeType } = parseDataUrl(dataUrl);
  const hash = createHash("sha256").update(buffer).digest("hex");
  const originalRef = `history/originals/${hash}.${extensionForMime(mimeType)}`;
  const originalPath = join(imageRoot, ...originalRef.split("/"));

  if (!existsSync(originalPath)) await writeFile(originalPath, buffer);

  let thumbnailRef;
  if (mimeType.startsWith("image/")) {
    const candidateRef = `history/thumbnails/${hash}.webp`;
    const thumbnailPath = join(imageRoot, ...candidateRef.split("/"));
    try {
      if (!existsSync(thumbnailPath)) await createThumbnail(buffer, thumbnailPath);
      thumbnailRef = candidateRef;
    } catch (error) {
      warnings.push(`thumbnail-failed:${error instanceof Error ? error.message : "unknown"}`);
      thumbnailRef = originalRef;
    }
  }

  return {
    mediaRef: originalRef,
    thumbnailRef,
    url: refToUrl(originalRef),
    thumbnailUrl: refToUrl(thumbnailRef ?? originalRef),
    previewUrl: refToUrl(originalRef),
    mimeType,
    sizeBytes: buffer.length,
  };
}

async function sanitizeNested(value, warnings) {
  if (isDataUrl(value)) {
    try {
      const media = await storeDataUrl(value, warnings);
      return media.url;
    } catch (error) {
      warnings.push(`nested-store-failed:${error instanceof Error ? error.message : "unknown"}`);
      return undefined;
    }
  }
  if (containsBase64DataUrl(value)) {
    warnings.push("removed-embedded-data-url");
    return "[data-url-removed]";
  }
  if (Array.isArray(value)) {
    const next = await Promise.all(value.map((item) => sanitizeNested(item, warnings)));
    return next.filter((item) => item !== undefined);
  }
  if (value && typeof value === "object") {
    const next = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      const sanitized = await sanitizeNested(nestedValue, warnings);
      if (sanitized !== undefined) next[key] = sanitized;
    }
    return next;
  }
  return value;
}

async function sanitizeMediaField(item, field, refField, warnings) {
  const value = item[field];
  if (!isDataUrl(value)) {
    if (containsBase64DataUrl(value)) {
      delete item[field];
      warnings.push(`removed-embedded-data-url:${field}`);
    }
    return false;
  }

  try {
    const media = await storeDataUrl(value, warnings);
    if (field === "thumbnailUrl") {
      item.thumbnailUrl = media.thumbnailUrl ?? media.url;
      item.thumbnailRef = media.thumbnailRef ?? media.mediaRef;
    } else if (field === "previewUrl") {
      item.previewUrl = media.previewUrl ?? media.url;
      item.previewRef = media.mediaRef;
    } else {
      item.url = media.url;
      item.mediaRef = media.mediaRef;
      item.thumbnailUrl = isDataUrl(item.thumbnailUrl) ? media.thumbnailUrl ?? media.url : item.thumbnailUrl ?? media.thumbnailUrl ?? media.url;
      item.thumbnailRef = item.thumbnailRef ?? media.thumbnailRef ?? media.mediaRef;
      item.previewUrl = isDataUrl(item.previewUrl) ? media.previewUrl ?? media.url : item.previewUrl ?? media.previewUrl ?? media.url;
      item.previewRef = item.previewRef ?? media.mediaRef;
      item.mimeType = item.mimeType ?? media.mimeType;
      item.sizeBytes = item.sizeBytes ?? media.sizeBytes;
    }
    if (refField !== "mediaRef") item[refField] = item[refField] ?? media.mediaRef;
    return true;
  } catch (error) {
    delete item[field];
    warnings.push(`${field}-store-failed:${error instanceof Error ? error.message : "unknown"}`);
    return true;
  }
}

async function sanitizeItem(item) {
  const warnings = [];
  const next = { ...item };
  let changed = false;
  changed = (await sanitizeMediaField(next, "url", "mediaRef", warnings)) || changed;
  changed = (await sanitizeMediaField(next, "thumbnailUrl", "thumbnailRef", warnings)) || changed;
  changed = (await sanitizeMediaField(next, "previewUrl", "previewRef", warnings)) || changed;

  for (const [key, value] of Object.entries(next)) {
    if (key === "url" || key === "thumbnailUrl" || key === "previewUrl") continue;
    if (!containsBase64DataUrl(value)) continue;
    const sanitized = await sanitizeNested(value, warnings);
    if (sanitized === undefined) {
      delete next[key];
    } else {
      next[key] = sanitized;
    }
    changed = true;
  }

  return { item: next, changed, warnings };
}

async function main() {
  await ensureDirs();

  if (!existsSync(historyPath)) {
    console.log(JSON.stringify({ migrated: 0, changed: 0, beforeBytes: 0, afterBytes: 0, warnings: ["history.json not found"] }, null, 2));
    return;
  }

  if (!existsSync(backupPath)) await copyFile(historyPath, backupPath);

  const beforeBytes = (await readFile(historyPath)).byteLength;
  const history = JSON.parse(await readFile(historyPath, "utf-8"));
  const warnings = [];
  let changedCount = 0;
  const nextHistory = [];

  for (const item of history) {
    const result = await sanitizeItem(item);
    if (result.changed) changedCount += 1;
    if (result.warnings.length) warnings.push({ id: item.id, warnings: result.warnings });
    nextHistory.push(result.item);
  }

  await writeFile(historyPath, JSON.stringify(nextHistory, null, 2), "utf-8");
  const afterBytes = (await readFile(historyPath)).byteLength;
  const hasBase64 = /data:[^,]+;base64,/i.test(await readFile(historyPath, "utf-8"));

  console.log(
    JSON.stringify(
      {
        migrated: history.length,
        changed: changedCount,
        beforeBytes,
        afterBytes,
        backupPath,
        imageRoot,
        hasBase64,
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
