import { existsSync } from "node:fs";
import { readdir, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, "..");
const dataRoot = process.env.MINFLOW_ASSET_HISTORY_ROOT || path.join(appRoot, ".minflow-data", "asset-history");
const imageRoot = process.env.MINFLOW_IMAGE_ROOT || "D:\\AI\\Minflow-images";
const publicRoot = path.join(appRoot, "public");
const apply = process.argv.includes("--apply");

async function readJson(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  return JSON.parse(await readFile(filePath, "utf-8"));
}

async function walkFiles(root) {
  if (!existsSync(root)) return [];
  const results = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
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

function collectDeletedArchiveRefs(record) {
  const refs = record?.metadata?.deletedMediaArchiveRefs;
  if (!refs || typeof refs !== "object") return [];
  return Object.values(refs).filter((value) => typeof value === "string");
}

function collectRefs(record) {
  return [
    ...["mediaRef", "thumbnailRef", "previewRef", "url", "thumbnailUrl", "previewUrl"].map((key) => record?.[key]),
    ...collectDeletedArchiveRefs(record),
  ]
    .filter((value) => typeof value === "string")
    .map(refToPath)
    .filter(Boolean);
}

async function main() {
  const assets = await readJson(path.join(dataRoot, "assets.json"), []);
  const history = await readJson(path.join(dataRoot, "history.json"), []);
  const referenced = new Set([...assets, ...history].flatMap(collectRefs).map((filePath) => path.resolve(filePath).toLowerCase()));
  const mediaFiles = [
    ...(await walkFiles(path.join(imageRoot, "history"))),
    ...(await walkFiles(path.join(imageRoot, "assets"))),
  ];
  const orphans = mediaFiles.filter((filePath) => !referenced.has(path.resolve(filePath).toLowerCase()));
  let orphanBytes = 0;
  for (const filePath of orphans) orphanBytes += (await stat(filePath)).size;

  const deleted = [];
  if (apply) {
    const resolvedImageRoot = path.resolve(imageRoot);
    for (const filePath of orphans) {
      const resolved = path.resolve(filePath);
      if (resolved !== resolvedImageRoot && resolved.startsWith(resolvedImageRoot + path.sep)) {
        await unlink(filePath);
        deleted.push(path.relative(imageRoot, filePath));
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        orphanCount: orphans.length,
        orphanBytes,
        deletedCount: deleted.length,
        files: orphans.slice(0, 100).map((filePath) => path.relative(imageRoot, filePath)),
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
