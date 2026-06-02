import { existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const dataRoot = process.env.MINFLOW_ASSET_HISTORY_ROOT || path.join(appRoot, ".minflow-data", "asset-history");
const imageRoot = process.env.MINFLOW_IMAGE_ROOT || "D:\\AI\\Minflow-images";
const publicRoot = path.join(appRoot, "public");
const jsonLimitBytes = 5 * 1024 * 1024;
const thumbnailLimitBytes = 1024 * 1024;
const base64Pattern = /data:image\/[^"'\\\s]+;base64,|;base64,/gi;

const jsonFiles = {
  assets: path.join(dataRoot, "assets.json"),
  history: path.join(dataRoot, "history.json"),
};

function byteSize(value) {
  return `${value} bytes`;
}

async function readJsonWithRaw(filePath, fallback) {
  if (!existsSync(filePath)) return { raw: "", value: fallback, size: 0 };
  const raw = await readFile(filePath, "utf-8");
  return { raw, value: JSON.parse(raw), size: Buffer.byteLength(raw) };
}

async function walkFiles(root) {
  if (!existsSync(root)) return [];
  const results = [];
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(fullPath)));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function safeResolve(root, segments) {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, ...segments);
  return resolved === resolvedRoot || resolved.startsWith(resolvedRoot + path.sep) ? resolved : null;
}

function refToPath(ref) {
  if (!ref || typeof ref !== "string") return null;
  const cleanRef = ref.replace(/^\/+/, "");
  if (cleanRef.startsWith("api/history-media/")) {
    return safeResolve(imageRoot, cleanRef.slice("api/history-media/".length).split("/").map(decodeURIComponent));
  }
  if (cleanRef.startsWith("api/asset-media/")) {
    return safeResolve(imageRoot, cleanRef.slice("api/asset-media/".length).split("/").map(decodeURIComponent));
  }
  if (cleanRef.startsWith("history/") || cleanRef.startsWith("assets/")) {
    return safeResolve(imageRoot, cleanRef.split("/"));
  }
  if (cleanRef.startsWith("minflow-assets/")) {
    return safeResolve(publicRoot, cleanRef.split("/"));
  }
  return null;
}

function collectRefsFromRecord(record) {
  const archiveRefs = record?.metadata?.deletedMediaArchiveRefs;
  if (record?.isDeleted && archiveRefs && typeof archiveRefs === "object") {
    return Object.entries(archiveRefs).flatMap(([key, value]) =>
      typeof value === "string" ? [{ key: `metadata.deletedMediaArchiveRefs.${key}`, value }] : []
    );
  }

  const refs = [];
  for (const key of ["mediaRef", "thumbnailRef", "previewRef", "url", "thumbnailUrl", "previewUrl"]) {
    const value = record?.[key];
    if (typeof value === "string") refs.push({ key, value });
  }
  return refs;
}

async function main() {
  const assets = await readJsonWithRaw(jsonFiles.assets, []);
  const history = await readJsonWithRaw(jsonFiles.history, []);
  const allRecords = [
    ...assets.value.map((record, index) => ({ source: "assets", index, record })),
    ...history.value.map((record, index) => ({ source: "history", index, record })),
  ];

  const referencedPaths = new Set();
  const missingFiles = [];
  const checkedRefs = [];

  for (const item of allRecords) {
    for (const ref of collectRefsFromRecord(item.record)) {
      const filePath = refToPath(ref.value);
      if (!filePath) continue;
      checkedRefs.push({ ...ref, source: item.source, index: item.index, filePath });
      referencedPaths.add(path.resolve(filePath).toLowerCase());
      if (!existsSync(filePath)) {
        missingFiles.push({ source: item.source, index: item.index, key: ref.key, value: ref.value });
      }
    }
  }

  const mediaFiles = [
    ...(await walkFiles(path.join(imageRoot, "history"))),
    ...(await walkFiles(path.join(imageRoot, "assets"))),
  ];

  const orphanFiles = mediaFiles.filter((filePath) => !referencedPaths.has(path.resolve(filePath).toLowerCase()));
  const oversizedThumbnails = [];
  for (const filePath of mediaFiles.filter((candidate) => candidate.toLowerCase().includes(`${path.sep}thumbnails${path.sep}`))) {
    const info = await stat(filePath);
    if (info.size > thumbnailLimitBytes) {
      oversizedThumbnails.push({ file: path.relative(imageRoot, filePath), size: info.size });
    }
  }

  const base64FoundCount = (assets.raw.match(base64Pattern)?.length ?? 0) + (history.raw.match(base64Pattern)?.length ?? 0);
  const jsonSizes = {
    assets: assets.size,
    history: history.size,
  };
  const oversizedJson = Object.entries(jsonSizes)
    .filter(([, size]) => size > jsonLimitBytes)
    .map(([name, size]) => ({ name, size }));

  const output = {
    checkedRefs: checkedRefs.length,
    records: { assets: assets.value.length, history: history.value.length },
    missingFiles,
    orphanFiles: {
      count: orphanFiles.length,
      files: orphanFiles.slice(0, 50).map((filePath) => path.relative(imageRoot, filePath)),
    },
    oversizedThumbnails,
    base64FoundCount,
    jsonSizes: {
      assets: byteSize(jsonSizes.assets),
      history: byteSize(jsonSizes.history),
    },
    oversizedJson,
  };

  console.log(JSON.stringify(output, null, 2));
  if (base64FoundCount > 0 || missingFiles.length > 0 || oversizedJson.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
