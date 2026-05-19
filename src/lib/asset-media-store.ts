import "server-only";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import sharp from "sharp";
import type { Asset } from "@/components/workflow/asset-history-types";
import { DEFAULT_MINFLOW_IMAGE_ROOT, resolveHistoryMediaPath } from "@/lib/history-media-store";

function readRuntimeEnv(name: string) {
  return process.env[name];
}

export const ASSET_MEDIA_ROOT = readRuntimeEnv("MINFLOW_IMAGE_ROOT") || readRuntimeEnv("MINFLOW_ASSET_MEDIA_ROOT") || DEFAULT_MINFLOW_IMAGE_ROOT;

const ASSET_ORIGINAL_DIR = join(ASSET_MEDIA_ROOT, "assets", "originals");
const ASSET_THUMBNAIL_DIR = join(ASSET_MEDIA_ROOT, "assets", "thumbnails");
const ASSET_DELETED_DIR = join(ASSET_MEDIA_ROOT, "assets", "deleted");
const ASSET_DOWNLOAD_DIR = join(ASSET_MEDIA_ROOT, "downloads");
const ASSET_MEDIA_URL_PREFIX = "/api/asset-media";
const PUBLIC_ASSET_DIR = join(process.cwd(), "public", "minflow-assets");
const PUBLIC_ASSET_URL_PREFIX = "/minflow-assets/";
const ALLOWED_ROUTE_PREFIXES = ["assets/originals/", "assets/thumbnails/"];
const ARCHIVE_ROUTE_PREFIXES = ["assets/originals/", "assets/thumbnails/"];
const SAFE_IMAGE_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
};

const mimeExtension: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/avif": "avif",
};

const extensionMime: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  avif: "image/avif",
};

export type AssetMediaResult = {
  mediaRef?: string;
  thumbnailRef?: string;
  url?: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
};

export type AssetMediaPrepareResult<T extends Asset> = {
  asset: T;
  changed: boolean;
  warnings: string[];
};

export type AssetMediaArchiveResult = {
  refs: Record<string, string>;
  warnings: string[];
};

function isAssetDataUrl(value: unknown) {
  return typeof value === "string" && /^data:[^,]+,/i.test(value);
}

function normalizeRef(ref: string) {
  return ref.replace(/^\/+/, "");
}

function decodePathSegment(segment: string) {
  let decoded = segment;
  for (let index = 0; index < 3; index += 1) {
    const next = decodeURIComponent(decoded);
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

function normalizeSafeMediaRef(ref: string, allowedPrefixes: string[]) {
  if (!ref || ref.startsWith("/") || ref.startsWith("\\") || ref.includes("\\") || ref.includes("\0") || /^[a-zA-Z]:/.test(ref)) {
    return null;
  }

  const segments: string[] = [];
  for (const rawSegment of ref.split("/")) {
    let segment: string;
    try {
      segment = decodePathSegment(rawSegment);
    } catch {
      return null;
    }

    if (!segment || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\") || segment.includes("\0")) {
      return null;
    }
    if (/^[a-zA-Z]:/.test(segment)) return null;
    segments.push(segment);
  }

  const normalized = segments.join("/");
  return allowedPrefixes.some((prefix) => normalized.startsWith(prefix)) ? normalized : null;
}

function contentTypeForSafeImageRef(ref: string) {
  const extension = extname(ref).replace(".", "").toLowerCase();
  return SAFE_IMAGE_TYPES[extension] ?? null;
}

function refToUrl(prefix: string, ref: string) {
  return `${prefix}/${normalizeRef(ref)
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

export function assetMediaRefToUrl(ref?: string | null) {
  if (!ref) return undefined;
  return refToUrl(ASSET_MEDIA_URL_PREFIX, ref);
}

export function assetMediaUrlToRef(url?: string | null) {
  if (!url || !url.startsWith(`${ASSET_MEDIA_URL_PREFIX}/`)) return null;

  try {
    return url
      .slice(ASSET_MEDIA_URL_PREFIX.length + 1)
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");
  } catch {
    return null;
  }
}

export function assetMediaContentType(ref: string) {
  const normalized = normalizeSafeMediaRef(ref, ALLOWED_ROUTE_PREFIXES);
  return normalized ? contentTypeForSafeImageRef(normalized) : null;
}

export function resolveAssetMediaPath(ref: string, options: { imageOnly?: boolean } = {}) {
  const normalized = normalizeSafeMediaRef(normalizeRef(ref), ALLOWED_ROUTE_PREFIXES);
  if (!normalized) return null;
  if (options.imageOnly && !contentTypeForSafeImageRef(normalized)) return null;

  const root = resolve(ASSET_MEDIA_ROOT);
  const mediaPath = resolve(root, ...normalized.split("/"));
  if (mediaPath !== root && !mediaPath.startsWith(root + sep)) return null;
  return mediaPath;
}

function parseDataUrl(dataUrl: string) {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) throw new Error("invalid-data-url");
  const header = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);
  const mimeType = /^data:([^;,]+)/i.exec(header)?.[1] ?? "application/octet-stream";
  const buffer = /;base64/i.test(header) ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload));
  return { buffer, mimeType };
}

function extensionForMime(mimeType: string) {
  return mimeExtension[mimeType.toLowerCase()] ?? "bin";
}

function mimeForPath(path: string) {
  const extension = extname(path).replace(".", "").toLowerCase();
  return extensionMime[extension] ?? "application/octet-stream";
}

async function ensureAssetMediaDirs() {
  await mkdir(ASSET_ORIGINAL_DIR, { recursive: true });
  await mkdir(ASSET_THUMBNAIL_DIR, { recursive: true });
  await mkdir(ASSET_DELETED_DIR, { recursive: true });
}

async function createThumbnail(buffer: Buffer, outputPath: string) {
  await sharp(buffer)
    .rotate()
    .resize({ width: 384, height: 384, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toFile(outputPath);
}

async function imageDimensions(buffer: Buffer) {
  const metadata = await sharp(buffer).metadata();
  return {
    width: metadata.width,
    height: metadata.height,
  };
}

function refFromApiUrl(url: string, prefix: string) {
  if (!url.startsWith(`${prefix}/`)) return null;
  return url
    .slice(prefix.length + 1)
    .split("/")
    .map((segment) => decodeURIComponent(segment))
    .join("/");
}

async function readAssetSource(url: string, options: { allowRemote?: boolean } = {}) {
  if (isAssetDataUrl(url)) {
    const { buffer, mimeType } = parseDataUrl(url);
    return { buffer, mimeType, sizeBytes: buffer.length };
  }

  if (options.allowRemote && /^https?:\/\//i.test(url)) {
    const response = await fetch(url).catch(() => null);
    if (!response?.ok) return null;
    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim() || "application/octet-stream";
    if (!contentType.startsWith("image/")) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return { buffer: bytes, mimeType: contentType, sizeBytes: bytes.length };
  }

  let filePath: string | null = null;
  const assetRef = refFromApiUrl(url, ASSET_MEDIA_URL_PREFIX);
  const historyRef = refFromApiUrl(url, "/api/history-media");

  if (url.startsWith(PUBLIC_ASSET_URL_PREFIX)) {
    filePath = resolve(PUBLIC_ASSET_DIR, ...url.slice(PUBLIC_ASSET_URL_PREFIX.length).split("/"));
  } else if (assetRef) {
    filePath = resolveAssetMediaPath(assetRef);
  } else if (historyRef) {
    filePath = resolveHistoryMediaPath(historyRef);
  } else if (/^[a-zA-Z]:[\\/]/.test(url)) {
    filePath = resolve(url);
  }

  if (!filePath) return null;
  const bytes = await readFile(filePath).catch(() => null);
  if (!bytes) return null;
  const info = await stat(filePath).catch(() => null);
  return { buffer: bytes, mimeType: mimeForPath(filePath), sizeBytes: info?.size ?? bytes.length };
}

function isAssetOriginalMedia(asset: Pick<Asset, "url" | "mediaRef">) {
  if (typeof asset.mediaRef === "string" && asset.mediaRef.startsWith("assets/originals/")) return true;
  const urlRef = assetMediaUrlToRef(asset.url);
  return Boolean(urlRef?.startsWith("assets/originals/"));
}

async function archiveAssetMediaRef(ref: string, protectedRefs: ReadonlySet<string>, warnings: string[]) {
  const normalized = normalizeSafeMediaRef(normalizeRef(ref), ARCHIVE_ROUTE_PREFIXES);
  if (!normalized || protectedRefs.has(normalized)) return null;

  const sourcePath = resolveAssetMediaPath(normalized);
  if (!sourcePath || !existsSync(sourcePath)) return null;

  const archiveRef = `assets/deleted/${normalized.slice("assets/".length)}`;
  const archivePath = join(ASSET_MEDIA_ROOT, ...archiveRef.split("/"));
  try {
    await mkdir(dirname(archivePath), { recursive: true });
    if (!existsSync(archivePath)) {
      await rename(sourcePath, archivePath);
    }
    return archiveRef;
  } catch (error) {
    warnings.push(`asset-archive-failed:${normalized}:${error instanceof Error ? error.message : "unknown"}`);
    return null;
  }
}

export async function archiveAssetMediaForDelete(asset: Asset, protectedRefs: ReadonlySet<string> = new Set()): Promise<AssetMediaArchiveResult> {
  const warnings: string[] = [];
  const refs: Record<string, string> = {};
  const entries: Array<[keyof Asset, string | undefined]> = [
    ["mediaRef", asset.mediaRef],
    ["thumbnailRef", asset.thumbnailRef],
    ["previewRef", asset.previewRef],
  ];

  for (const [field, ref] of entries) {
    if (!ref) continue;
    const archivedRef = await archiveAssetMediaRef(ref, protectedRefs, warnings);
    if (archivedRef) refs[field] = archivedRef;
  }

  return { refs, warnings };
}

async function createThumbnailForBuffer(buffer: Buffer, warnings: string[]) {
  await ensureAssetMediaDirs();
  const hash = createHash("sha256").update(buffer).digest("hex");
  const thumbnailRef = `assets/thumbnails/${hash}.webp`;
  const thumbnailPath = join(ASSET_MEDIA_ROOT, ...thumbnailRef.split("/"));

  try {
    if (!existsSync(thumbnailPath)) await createThumbnail(buffer, thumbnailPath);
  } catch (error) {
    warnings.push(`thumbnail-failed:${error instanceof Error ? error.message : "unknown"}`);
    return {};
  }

  return {
    thumbnailRef,
    thumbnailUrl: assetMediaRefToUrl(thumbnailRef),
  };
}

export async function storeAssetOriginal(buffer: Buffer, mimeType: string): Promise<AssetMediaResult> {
  await ensureAssetMediaDirs();
  const hash = createHash("sha256").update(buffer).digest("hex");
  const originalRef = `assets/originals/${hash}.${extensionForMime(mimeType)}`;
  const originalPath = join(ASSET_MEDIA_ROOT, ...originalRef.split("/"));
  if (!existsSync(originalPath)) await writeFile(originalPath, buffer);

  const warnings: string[] = [];
  const thumbnail = mimeType.startsWith("image/") ? await createThumbnailForBuffer(buffer, warnings) : {};
  const dimensions = mimeType.startsWith("image/") ? await imageDimensions(buffer).catch(() => ({})) : {};

  return {
    mediaRef: originalRef,
    url: assetMediaRefToUrl(originalRef),
    previewUrl: assetMediaRefToUrl(originalRef),
    ...thumbnail,
    ...dimensions,
    mimeType,
    sizeBytes: buffer.length,
  };
}

export async function prepareAssetMediaForWrite<T extends Asset>(asset: T): Promise<AssetMediaPrepareResult<T>> {
  const warnings: string[] = [];
  const next = { ...asset };
  let changed = false;

  if (isAssetDataUrl(next.url)) {
    try {
      const { buffer, mimeType } = parseDataUrl(next.url);
      const stored = await storeAssetOriginal(buffer, mimeType);
      next.url = stored.url ?? next.url;
      next.mediaRef = stored.mediaRef;
      next.previewUrl = stored.previewUrl ?? next.url;
      next.previewRef = stored.mediaRef;
      next.thumbnailUrl = stored.thumbnailUrl ?? (isAssetDataUrl(next.thumbnailUrl) ? undefined : next.thumbnailUrl);
      next.thumbnailRef = stored.thumbnailRef ?? next.thumbnailRef;
      next.mimeType = next.mimeType ?? stored.mimeType;
      next.sizeBytes = next.sizeBytes ?? stored.sizeBytes;
      next.width = next.width ?? stored.width;
      next.height = next.height ?? stored.height;
      changed = true;
    } catch (error) {
      warnings.push(`asset-data-url-store-failed:${error instanceof Error ? error.message : "unknown"}`);
    }
  }

  if (next.mediaType !== "image") {
    return { asset: next, changed, warnings };
  }

  const hasUsableThumbnail = Boolean(
    next.thumbnailUrl &&
      next.thumbnailUrl !== next.url &&
      (next.thumbnailRef || next.thumbnailUrl.startsWith(`${ASSET_MEDIA_URL_PREFIX}/assets/thumbnails/`))
  );
  const needsSvgRefMigration = next.mimeType === "image/svg+xml" && typeof next.mediaRef === "string" && next.mediaRef.endsWith(".bin");
  const needsMetadata = !next.width || !next.height || !next.mimeType || !next.sizeBytes;
  const shouldCopySavedCanvasOriginal = next.source === "saved_from_canvas" && !isAssetOriginalMedia(next);
  if (hasUsableThumbnail && !needsMetadata && !needsSvgRefMigration && !shouldCopySavedCanvasOriginal) return { asset: next, changed, warnings };

  const source = await readAssetSource(next.url, { allowRemote: shouldCopySavedCanvasOriginal });
  if (!source) {
    warnings.push("asset-source-not-found");
    return { asset: next, changed, warnings };
  }

  if (shouldCopySavedCanvasOriginal || needsSvgRefMigration) {
    const stored = await storeAssetOriginal(source.buffer, next.mimeType ?? source.mimeType);
    next.url = stored.url ?? next.url;
    next.mediaRef = stored.mediaRef;
    next.previewUrl = stored.previewUrl ?? next.url;
    next.previewRef = stored.mediaRef;
    next.thumbnailUrl = stored.thumbnailUrl ?? next.thumbnailUrl;
    next.thumbnailRef = stored.thumbnailRef ?? next.thumbnailRef;
    next.mimeType = next.mimeType ?? stored.mimeType;
    next.sizeBytes = next.sizeBytes ?? stored.sizeBytes;
    next.width = next.width ?? stored.width;
    next.height = next.height ?? stored.height;
    changed = true;
    if (shouldCopySavedCanvasOriginal) return { asset: next, changed, warnings };
  }

  if (!hasUsableThumbnail) {
    const thumbnail = await createThumbnailForBuffer(source.buffer, warnings);
    if (thumbnail.thumbnailUrl) {
      next.thumbnailUrl = thumbnail.thumbnailUrl;
      next.thumbnailRef = thumbnail.thumbnailRef;
      changed = true;
    }
  }

  const dimensions: { width?: number; height?: number } = await imageDimensions(source.buffer).catch(() => ({}));
  if (!next.width && dimensions.width) {
    next.width = dimensions.width;
    changed = true;
  }
  if (!next.height && dimensions.height) {
    next.height = dimensions.height;
    changed = true;
  }
  if (!next.mimeType && source.mimeType) {
    next.mimeType = source.mimeType;
    changed = true;
  }
  if (!next.sizeBytes && source.sizeBytes) {
    next.sizeBytes = source.sizeBytes;
    changed = true;
  }
  if (!next.previewUrl) {
    next.previewUrl = next.url;
    changed = true;
  }
  if (isAssetDataUrl(next.thumbnailUrl)) {
    next.thumbnailUrl = undefined;
    changed = true;
  }
  if (isAssetDataUrl(next.previewUrl)) {
    next.previewUrl = next.url;
    changed = true;
  }

  return { asset: next, changed, warnings };
}

function stripDataUrlsFromValue(value: unknown): unknown {
  if (isAssetDataUrl(value)) return undefined;
  if (Array.isArray(value)) return value.map(stripDataUrlsFromValue).filter((item) => item !== undefined);
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      const sanitized = stripDataUrlsFromValue(nestedValue);
      if (sanitized !== undefined) next[key] = sanitized;
    }
    return next;
  }
  return value;
}

export function stripDataUrlsFromAsset<T extends Record<string, unknown>>(asset: T): T {
  return stripDataUrlsFromValue(asset) as T;
}

export async function readAssetMediaFile(ref: string) {
  const mediaPath = resolveAssetMediaPath(ref, { imageOnly: true });
  if (!mediaPath) return null;
  const bytes = await readFile(mediaPath).catch(() => null);
  if (!bytes) return null;
  const info = await stat(mediaPath).catch(() => null);
  const contentType = assetMediaContentType(ref);
  if (!contentType) return null;
  const etag = createHash("sha1").update(`${info?.mtimeMs ?? 0}:${info?.size ?? bytes.length}`).digest("hex");
  return { bytes, mediaPath, contentType, mtime: info?.mtime, etag };
}

function formatDownloadTimestamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

function sanitizeDownloadStem(value?: string | null) {
  const stem = basename(value || "asset-image", extname(value || ""))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 80);

  return stem || "asset-image";
}

export async function copyAssetMediaToDownloads(ref: string, suggestedName?: string | null) {
  const mediaPath = resolveAssetMediaPath(ref, { imageOnly: true });
  if (!mediaPath) return null;

  const info = await stat(mediaPath).catch(() => null);
  if (!info?.isFile()) return null;

  await mkdir(ASSET_DOWNLOAD_DIR, { recursive: true });

  const extension = extname(mediaPath) || ".bin";
  const fileName = `${formatDownloadTimestamp()}-${sanitizeDownloadStem(suggestedName)}${extension}`;
  const downloadRoot = resolve(ASSET_DOWNLOAD_DIR);
  const outputPath = resolve(downloadRoot, fileName);

  if (outputPath !== downloadRoot && !outputPath.startsWith(downloadRoot + sep)) return null;

  await copyFile(mediaPath, outputPath);
  return {
    fileName,
    filePath: outputPath,
    sizeBytes: info.size,
  };
}
