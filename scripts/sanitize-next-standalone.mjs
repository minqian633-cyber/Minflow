import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rm } from "node:fs/promises";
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

if (removed.length > 0) {
  console.log(`Sanitized .next/standalone runtime data copies: ${removed.join(", ")}`);
} else {
  console.log("No runtime data copies found in .next/standalone.");
}

if (copied.length > 0) {
  console.log(`Restored traced Next runtime dependencies: ${copied.join(", ")}`);
}
