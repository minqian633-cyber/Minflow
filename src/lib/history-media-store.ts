import "server-only";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve, sep } from "node:path";
import sharp from "sharp";

export const DEFAULT_MINFLOW_IMAGE_ROOT = "D:\\AI\\Minflow-images";

function readRuntimeEnv(name: string) {
  return process.env[name];
}

export const HISTORY_MEDIA_ROOT = readRuntimeEnv("MINFLOW_IMAGE_ROOT") || readRuntimeEnv("MINFLOW_HISTORY_MEDIA_ROOT") || DEFAULT_MINFLOW_IMAGE_ROOT;

const HISTORY_ORIGINAL_DIR = join(HISTORY_MEDIA_ROOT, "history", "originals");
const HISTORY_THUMBNAIL_DIR = join(HISTORY_MEDIA_ROOT, "history", "thumbnails");
const HISTORY_DOWNLOAD_DIR = join(HISTORY_MEDIA_ROOT, "downloads");
const HISTORY_MEDIA_URL_PREFIX = "/api/history-media";
const ALLOWED_ROUTE_PREFIXES = ["history/originals/", "history/thumbnails/"];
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
  "video/mp4": "mp4",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
};

export type StoredHistoryMedia = {
  mediaRef: string;
  thumbnailRef?: string;
  url: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  mimeType: string;
  sizeBytes: number;
};

export type HistorySanitizeReport = {
  changed: boolean;
  warnings: string[];
};

export type SanitizedHistoryEntry<T extends Record<string, unknown>> = {
  entry: T;
  report: HistorySanitizeReport;
};

function decodePathSegment(segment: string) {
  let decoded = segment;
  for (let index = 0; index < 3; index += 1) {
    const next = decodeURIComponent(decoded);
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

function normalizeRef(ref: string) {
  return ref.replace(/^\/+/, "");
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

export function historyMediaRefToUrl(ref?: string | null) {
  if (!ref) return undefined;
  return `${HISTORY_MEDIA_URL_PREFIX}/${normalizeRef(ref)
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

export function historyMediaUrlToRef(url?: string | null) {
  if (!url || !url.startsWith(`${HISTORY_MEDIA_URL_PREFIX}/`)) return null;

  try {
    return url
      .slice(HISTORY_MEDIA_URL_PREFIX.length + 1)
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");
  } catch {
    return null;
  }
}

export function historyMediaContentType(ref: string) {
  const normalized = normalizeSafeMediaRef(ref, ALLOWED_ROUTE_PREFIXES);
  return normalized ? contentTypeForSafeImageRef(normalized) : null;
}

export function resolveHistoryMediaPath(ref: string, options: { imageOnly?: boolean } = {}) {
  const normalized = normalizeSafeMediaRef(normalizeRef(ref), ALLOWED_ROUTE_PREFIXES);
  if (!normalized) return null;
  if (options.imageOnly && !contentTypeForSafeImageRef(normalized)) return null;

  const root = resolve(HISTORY_MEDIA_ROOT);
  const mediaPath = resolve(root, ...normalized.split("/"));
  if (mediaPath !== root && !mediaPath.startsWith(root + sep)) return null;
  return mediaPath;
}

export function isDataUrl(value: unknown): value is string {
  return typeof value === "string" && /^data:[^,]+,/i.test(value);
}

export function containsBase64DataUrl(value: unknown) {
  return typeof value === "string" && /data:[^,]+;base64,/i.test(value);
}

export function historyItemContainsBase64(value: unknown): boolean {
  if (containsBase64DataUrl(value)) return true;
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((item) => historyItemContainsBase64(item));
  return Object.values(value).some((item) => historyItemContainsBase64(item));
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
  return mimeExtension[mimeType.toLowerCase()] ?? (extname(mimeType).replace(".", "") || "bin");
}

async function ensureHistoryMediaDirs() {
  await mkdir(HISTORY_ORIGINAL_DIR, { recursive: true });
  await mkdir(HISTORY_THUMBNAIL_DIR, { recursive: true });
}

async function createThumbnail(buffer: Buffer, outputPath: string) {
  await sharp(buffer)
    .rotate()
    .resize({ width: 360, height: 360, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 76 })
    .toFile(outputPath);
}

export async function storeDataUrlAsHistoryMedia(dataUrl: string): Promise<StoredHistoryMedia> {
  await ensureHistoryMediaDirs();
  const { buffer, mimeType } = parseDataUrl(dataUrl);
  const hash = createHash("sha256").update(buffer).digest("hex");
  const originalRef = `history/originals/${hash}.${extensionForMime(mimeType)}`;
  const originalPath = join(HISTORY_MEDIA_ROOT, ...originalRef.split("/"));

  if (!existsSync(originalPath)) {
    await writeFile(originalPath, buffer);
  }

  let thumbnailRef: string | undefined;
  if (mimeType.startsWith("image/")) {
    const candidateRef = `history/thumbnails/${hash}.webp`;
    const thumbnailPath = join(HISTORY_MEDIA_ROOT, ...candidateRef.split("/"));
    try {
      if (!existsSync(thumbnailPath)) await createThumbnail(buffer, thumbnailPath);
      thumbnailRef = candidateRef;
    } catch {
      thumbnailRef = originalRef;
    }
  }

  return {
    mediaRef: originalRef,
    thumbnailRef,
    url: historyMediaRefToUrl(originalRef) ?? "",
    thumbnailUrl: historyMediaRefToUrl(thumbnailRef ?? originalRef),
    previewUrl: historyMediaRefToUrl(originalRef),
    mimeType,
    sizeBytes: buffer.length,
  };
}

async function sanitizeNestedValue(value: unknown, report: HistorySanitizeReport): Promise<unknown> {
  if (isDataUrl(value)) {
    try {
      const media = await storeDataUrlAsHistoryMedia(value);
      report.changed = true;
      return media.url;
    } catch (error) {
      report.changed = true;
      report.warnings.push(error instanceof Error ? error.message : "failed-to-store-nested-data-url");
      return undefined;
    }
  }

  if (containsBase64DataUrl(value)) {
    report.changed = true;
    report.warnings.push("removed-embedded-data-url");
    return "[data-url-removed]";
  }

  if (Array.isArray(value)) {
    const next = await Promise.all(value.map((item) => sanitizeNestedValue(item, report)));
    return next.filter((item) => item !== undefined);
  }

  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      const sanitizedValue = await sanitizeNestedValue(nestedValue, report);
      if (sanitizedValue !== undefined) next[key] = sanitizedValue;
    }
    return next;
  }

  return value;
}

async function sanitizeMediaField(
  entry: Record<string, unknown>,
  field: "url" | "thumbnailUrl" | "previewUrl",
  refField: "mediaRef" | "thumbnailRef" | "previewRef",
  report: HistorySanitizeReport
) {
  const value = entry[field];
  if (!isDataUrl(value)) {
    if (containsBase64DataUrl(value)) {
      delete entry[field];
      report.changed = true;
      report.warnings.push(`removed-embedded-data-url:${field}`);
    }
    return;
  }

  try {
    const media = await storeDataUrlAsHistoryMedia(value);
    report.changed = true;

    if (field === "thumbnailUrl") {
      entry.thumbnailUrl = media.thumbnailUrl ?? media.url;
      entry.thumbnailRef = media.thumbnailRef ?? media.mediaRef;
    } else if (field === "previewUrl") {
      entry.previewUrl = media.previewUrl ?? media.url;
      entry.previewRef = media.mediaRef;
    } else {
      entry.url = media.url;
      entry.mediaRef = media.mediaRef;
      entry.previewUrl = typeof entry.previewUrl === "string" && !isDataUrl(entry.previewUrl) ? entry.previewUrl : media.previewUrl ?? media.url;
      entry.previewRef = typeof entry.previewRef === "string" ? entry.previewRef : media.mediaRef;
      entry.thumbnailUrl =
        typeof entry.thumbnailUrl === "string" && !isDataUrl(entry.thumbnailUrl) ? entry.thumbnailUrl : media.thumbnailUrl ?? media.url;
      entry.thumbnailRef = typeof entry.thumbnailRef === "string" ? entry.thumbnailRef : media.thumbnailRef ?? media.mediaRef;
      entry.mimeType = typeof entry.mimeType === "string" ? entry.mimeType : media.mimeType;
      entry.sizeBytes = typeof entry.sizeBytes === "number" ? entry.sizeBytes : media.sizeBytes;
    }

    if (refField !== "mediaRef" && typeof entry[refField] !== "string") {
      entry[refField] = media.mediaRef;
    }
  } catch (error) {
    delete entry[field];
    report.changed = true;
    report.warnings.push(error instanceof Error ? `${field}:${error.message}` : `${field}:failed-to-store-data-url`);
  }
}

export async function sanitizeHistoryEntry<T extends Record<string, unknown>>(entry: T): Promise<SanitizedHistoryEntry<T>> {
  const report: HistorySanitizeReport = { changed: false, warnings: [] };
  const next = { ...entry } as Record<string, unknown>;

  await sanitizeMediaField(next, "url", "mediaRef", report);
  await sanitizeMediaField(next, "thumbnailUrl", "thumbnailRef", report);
  await sanitizeMediaField(next, "previewUrl", "previewRef", report);

  for (const [key, value] of Object.entries(next)) {
    if (key === "url" || key === "thumbnailUrl" || key === "previewUrl") continue;
    const sanitizedValue = await sanitizeNestedValue(value, report);
    if (sanitizedValue === undefined) {
      delete next[key];
    } else {
      next[key] = sanitizedValue;
    }
  }

  return { entry: next as T, report };
}

function stripDataUrlsFromValue(value: unknown): unknown {
  if (isDataUrl(value)) return undefined;
  if (containsBase64DataUrl(value)) return "[data-url-removed]";
  if (Array.isArray(value)) return value.map(stripDataUrlsFromValue).filter((item) => item !== undefined);
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(value)) {
      const sanitizedValue = stripDataUrlsFromValue(nestedValue);
      if (sanitizedValue !== undefined) next[key] = sanitizedValue;
    }
    return next;
  }
  return value;
}

export function stripDataUrlsFromHistoryEntry<T extends Record<string, unknown>>(entry: T): T {
  return stripDataUrlsFromValue(entry) as T;
}

export async function readHistoryMediaFile(ref: string, options: { imageOnly?: boolean } = {}) {
  const mediaPath = resolveHistoryMediaPath(ref, options);
  if (!mediaPath) return null;
  const bytes = await readFile(mediaPath).catch(() => null);
  if (!bytes) return null;
  const info = await stat(mediaPath).catch(() => null);
  const contentType = historyMediaContentType(ref);
  if (options.imageOnly && !contentType) return null;
  const etag = createHash("sha1").update(`${info?.mtimeMs ?? 0}:${info?.size ?? bytes.length}`).digest("hex");
  return { bytes, mediaPath, contentType: contentType ?? "application/octet-stream", mtime: info?.mtime, etag };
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
  const stem = basename(value || "history-image", extname(value || ""))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 80);

  return stem || "history-image";
}

export async function copyHistoryMediaToDownloads(ref: string, suggestedName?: string | null) {
  const mediaPath = resolveHistoryMediaPath(ref, { imageOnly: true });
  if (!mediaPath) return null;

  const info = await stat(mediaPath).catch(() => null);
  if (!info?.isFile()) return null;

  await mkdir(HISTORY_DOWNLOAD_DIR, { recursive: true });

  const extension = extname(mediaPath) || ".bin";
  const fileName = `${formatDownloadTimestamp()}-${sanitizeDownloadStem(suggestedName)}${extension}`;
  const downloadRoot = resolve(HISTORY_DOWNLOAD_DIR);
  const outputPath = resolve(downloadRoot, fileName);

  if (outputPath !== downloadRoot && !outputPath.startsWith(downloadRoot + sep)) return null;

  await copyFile(mediaPath, outputPath);
  return {
    fileName,
    filePath: outputPath,
    sizeBytes: info.size,
  };
}
