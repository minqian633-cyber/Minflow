import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

function read(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertIncludes(source, needle, label) {
  assert(source.includes(needle), `${label} is missing: ${needle}`);
}

function assertNotIncludes(source, needle, label) {
  assert(!source.includes(needle), `${label} must not include: ${needle}`);
}

const packageJson = readJson("package.json");
const nextConfig = read("next.config.ts");
const gitignore = read(".gitignore");
const electronMain = read("electron/main.cjs");
const electronPreload = read("electron/preload.cjs");
const dataRoot = read("src/lib/minflow-data-root.ts");
const projectStore = read("src/lib/canvas-project-store.ts");
const listRoute = read("src/app/api/canvas-projects/route.ts");
const itemRoute = read("src/app/api/canvas-projects/[projectId]/route.ts");
const agentChatRoute = read("src/app/api/canvas-projects/[projectId]/agent-chat/route.ts");
const portableScript = read("scripts/make-portable-package.mjs");
const standaloneSanitizer = read("scripts/sanitize-next-standalone.mjs");

assert(existsSync(path.join(repoRoot, "electron", "main.cjs")), "electron/main.cjs is missing.");
assert(existsSync(path.join(repoRoot, "electron", "preload.cjs")), "electron/preload.cjs is missing.");

for (const scriptName of ["desktop:dev", "desktop:build", "desktop:dist", "desktop:pack", "dist:win:folder", "verify:desktop"]) {
  assert(packageJson.scripts?.[scriptName], `package.json script is missing: ${scriptName}`);
}
assertIncludes(packageJson.scripts.build, "sanitize-next-standalone.mjs", "build standalone sanitization");

assert(packageJson.main === "electron/main.cjs", "package.json main must point to electron/main.cjs.");
assert(packageJson.build?.appId === "com.minflow.desktop", "electron-builder appId is missing.");
assert(packageJson.build?.productName === "Minflow", "electron-builder productName is missing.");
assert(packageJson.build?.win, "electron-builder Windows config is missing.");
assert(
  JSON.stringify(packageJson.build.win).includes("portable"),
  "electron-builder Windows portable target is missing."
);
assert(
  JSON.stringify(packageJson.build.extraResources ?? []).includes(".next/standalone"),
  "electron-builder must include .next/standalone as an extraResource."
);
assert(
  JSON.stringify(packageJson.build.extraResources ?? []).includes(".next/standalone/node_modules"),
  "electron-builder must explicitly include standalone node_modules."
);
assert(
  packageJson.build.win.signAndEditExecutable === false,
  "electron-builder must skip Windows executable resource editing to avoid rcedit hangs."
);

const extraResourcesConfig = JSON.stringify(packageJson.build.extraResources ?? []);
for (const excludedResource of [
  "!.minflow-data/**",
  "!.codex-runlogs/**",
  "!release/**",
  "!Minflow-portable/**",
  "!data/**",
  "!*.zip",
]) {
  assert(extraResourcesConfig.includes(excludedResource), `desktop extraResources must exclude ${excludedResource}`);
}

assertIncludes(nextConfig, 'output: "standalone"', "Next standalone config");
assertIncludes(nextConfig, "outputFileTracingExcludes", "Next runtime data tracing excludes");
for (const excludedTrace of [".minflow-data/**/*", ".codex-runlogs/**/*", "release/**/*", "Minflow-portable/**/*"]) {
  assertIncludes(nextConfig, excludedTrace, "Next standalone trace exclusion");
}
assertIncludes(dataRoot, "MINFLOW_PROJECT_STORE_DIR", "project store env compatibility");
assertIncludes(dataRoot, "MINFLOW_DATA_ROOT", "desktop data root env");
assertIncludes(dataRoot, ".minflow-data", "development data root fallback");
assertIncludes(projectStore, "getMinflowProjectStoreDir", "project store data root helper");
assertNotIncludes(projectStore, 'path.join(process.cwd(), ".minflow-data", "projects")', "project store hardcoded path");

for (const [label, source] of [
  ["canvas project list API", listRoute],
  ["canvas project item API", itemRoute],
  ["canvas project agent chat API", agentChatRoute],
]) {
  assertNotIncludes(source, ".minflow-data", label);
  assertNotIncludes(source, "app.getPath", label);
  assertNotIncludes(source, "electron", label);
}

for (const requiredIgnore of [
  "release/",
  "dist-electron/",
  "Minflow-portable/",
  "*.zip",
  "data/",
  ".minflow-data/",
  ".env",
  ".next",
  "node_modules",
]) {
  assertIncludes(gitignore, requiredIgnore, ".gitignore");
}

for (const [label, source] of [
  ["electron main", electronMain],
  ["electron preload", electronPreload],
]) {
  assertNotIncludes(source, "COMFLY_API_KEY", label);
  assertNotIncludes(source, "sk-", label);
  assertNotIncludes(source, "apiKey:", label);
  assertNotIncludes(source, "token:", label);
}
assertIncludes(electronMain, 'path.dirname(process.execPath), "data"', "electron adjacent portable data root");
assertIncludes(electronMain, "fs.existsSync(adjacentDataRoot)", "electron adjacent data root guard");

for (const [label, source] of [
  ["electron main", electronMain],
  ["portable package script", portableScript],
  ["data root helper", dataRoot],
  ["project store", projectStore],
]) {
  assert(!/rm\s*\([^)]*\.minflow-data/.test(source), `${label} must not delete .minflow-data.`);
  assert(!/rm\s*\([^)]*data[\\/]+projects/.test(source), `${label} must not delete data/projects.`);
  assert(!/Remove-Item[^\n]*(\.minflow-data|data[\\/]+projects)/.test(source), `${label} must not delete data projects.`);
}

assertIncludes(portableScript, "data\", \"projects", "portable empty projects directory");
assertIncludes(portableScript, "Refusing to package existing project data", "portable data safety guard");
assertIncludes(portableScript, "win-unpacked", "portable folder package source");
assertIncludes(portableScript, "Copied unpacked app from", "portable folder package log");
assertNotIncludes(portableScript, 'path.join(repoRoot, ".minflow-data"', "portable script development data copy");
assertIncludes(standaloneSanitizer, ".next\", \"standalone", "standalone sanitizer target root");
assertIncludes(standaloneSanitizer, ".minflow-data", "standalone sanitizer runtime data exclusion");
assertIncludes(standaloneSanitizer, "Refusing to remove path outside .next/standalone", "standalone sanitizer path guard");
assertIncludes(standaloneSanitizer, "node_modules\", \"next", "standalone sanitizer full Next runtime copy");

console.log("Desktop build verification passed.");
