import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const repoRoot = process.cwd();
const standaloneRoot = path.join(repoRoot, ".next", "standalone");

const runtimeDirectories = [
  ".codex-runlogs",
  ".minflow-data",
  "Minflow-portable",
  "data",
  "dist-electron",
  "logs",
  "release",
];

const generatedPublicDirectories = [
  "minflow-assets",
  "minflow-detail-reference-slices",
  "minflow-detail-results",
  "minflow-detail-longpages",
  "minflow-jobs",
];

const tracedRuntimeCopies = [
  {
    source: path.join(repoRoot, "node_modules", "next"),
    target: path.join("node_modules", "next"),
  },
];

const runtimeTracePathMarkers = [
  ".codex-runlogs/",
  ".minflow-data/",
  "Minflow-portable/",
  "data/",
  "dist-electron/",
  "logs/",
  "release/",
  "public/minflow-assets/",
  "public/minflow-detail-reference-slices/",
  "public/minflow-detail-results/",
  "public/minflow-detail-longpages/",
  "public/minflow-jobs/",
];

function ensureInsideStandalone(targetPath) {
  const resolvedStandaloneRoot = path.resolve(standaloneRoot);
  const resolvedTargetPath = path.resolve(targetPath);
  if (
    resolvedTargetPath !== resolvedStandaloneRoot &&
    !resolvedTargetPath.startsWith(`${resolvedStandaloneRoot}${path.sep}`)
  ) {
    throw new Error(`Refusing to remove path outside .next/standalone: ${resolvedTargetPath}`);
  }

  return resolvedTargetPath;
}

async function removeStandalonePath(relativePath, removed) {
  const targetPath = ensureInsideStandalone(path.join(standaloneRoot, relativePath));
  if (!existsSync(targetPath)) return;

  await rm(targetPath, { recursive: true, force: true });
  removed.push(relativePath);
}

async function removeMatchingRootFiles(removed) {
  if (!existsSync(standaloneRoot)) return;

  const entries = await readdir(standaloneRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.startsWith(".env") && !entry.name.toLowerCase().endsWith(".zip")) continue;

    await removeStandalonePath(entry.name, removed);
  }
}

async function copyMissingRuntimeDependencies(copied) {
  for (const runtimeCopy of tracedRuntimeCopies) {
    if (!existsSync(runtimeCopy.source)) {
      throw new Error(`Missing required Next runtime dependency: ${runtimeCopy.source}`);
    }

    const targetPath = ensureInsideStandalone(path.join(standaloneRoot, runtimeCopy.target));
    await mkdir(path.dirname(targetPath), { recursive: true });
    await rm(targetPath, { recursive: true, force: true });
    await cp(runtimeCopy.source, targetPath, { recursive: true });
    copied.push(runtimeCopy.target);
  }
}

function normalizeTraceEntry(value) {
  return String(value).replace(/\\/g, "/");
}

function isRuntimeTraceEntry(value) {
  const normalized = normalizeTraceEntry(value);
  if (runtimeTracePathMarkers.some((marker) => normalized.includes(marker))) return true;
  if (/[A-Z]:\/Users\/[^/]+\//i.test(normalized)) return true;
  if (/(^|\/)Users\/[^/]+\//.test(normalized)) return true;
  if (/(^|\/)home\/[^/]+\//.test(normalized)) return true;
  if (/(^|\/)\.env[^/]*$/.test(normalized)) return true;
  if (/\.zip$/i.test(normalized)) return true;
  return false;
}

async function collectTraceFiles(dir, files = []) {
  if (!existsSync(dir)) return files;

  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectTraceFiles(entryPath, files);
    } else if (entry.isFile() && entry.name.endsWith(".nft.json")) {
      files.push(entryPath);
    }
  }

  return files;
}

async function sanitizeTraceFiles() {
  const traceRoots = [path.join(repoRoot, ".next")];
  const traceFiles = [];
  for (const traceRoot of traceRoots) {
    await collectTraceFiles(traceRoot, traceFiles);
  }

  let changedFiles = 0;
  let removedEntries = 0;

  for (const traceFile of traceFiles) {
    const raw = await readFile(traceFile, "utf8").catch(() => null);
    if (!raw) continue;

    let trace;
    try {
      trace = JSON.parse(raw);
    } catch {
      continue;
    }

    if (!Array.isArray(trace.files)) continue;

    const files = trace.files.filter((entry) => typeof entry === "string" && !isRuntimeTraceEntry(entry));
    const removed = trace.files.length - files.length;
    if (removed <= 0) continue;

    removedEntries += removed;
    changedFiles += 1;
    await writeFile(traceFile, JSON.stringify({ ...trace, files }, null, 0));
  }

  return { changedFiles, removedEntries };
}

if (!existsSync(standaloneRoot)) {
  console.log("No .next/standalone output found; skipping standalone sanitization.");
  process.exit(0);
}

const removed = [];
const copied = [];

for (const directory of runtimeDirectories) {
  await removeStandalonePath(directory, removed);
}

for (const directory of generatedPublicDirectories) {
  await removeStandalonePath(path.join("public", directory), removed);
}

await removeMatchingRootFiles(removed);
await copyMissingRuntimeDependencies(copied);
const sanitizedTraces = await sanitizeTraceFiles();

if (removed.length > 0) {
  console.log(`Sanitized .next/standalone runtime data copies: ${removed.join(", ")}`);
} else {
  console.log("No runtime data copies found in .next/standalone.");
}

if (copied.length > 0) {
  console.log(`Restored traced Next runtime dependencies: ${copied.join(", ")}`);
}

if (sanitizedTraces.removedEntries > 0) {
  console.log(`Sanitized .next trace runtime references: ${sanitizedTraces.removedEntries} entries from ${sanitizedTraces.changedFiles} trace files`);
} else {
  console.log("No runtime data references found in .next traces.");
}
