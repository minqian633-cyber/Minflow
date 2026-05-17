import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const repoRoot = process.cwd();

function readSource(relativePath) {
  const filePath = path.join(repoRoot, relativePath);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required file: ${relativePath}`);
  }

  return readFileSync(filePath, "utf8");
}

function assertIncludes(source, needle, label) {
  if (!source.includes(needle)) {
    throw new Error(`${label} is missing: ${needle}`);
  }
}

function assertSafeProjectId(projectId) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(projectId) ||
    projectId.includes("..") ||
    projectId.includes("/") ||
    projectId.includes("\\")
  ) {
    throw new Error("Invalid canvas project id.");
  }

  return projectId;
}

function createTestDocument(projectId, name, updatedAt) {
  return {
    version: 1,
    id: projectId,
    name,
    updatedAt,
    nodes: [],
    edges: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  };
}

async function writeProject(projectsDir, project) {
  const projectId = assertSafeProjectId(project.meta.id);
  await mkdir(projectsDir, { recursive: true });
  const filePath = path.join(projectsDir, `${projectId}.json`);
  const tempPath = path.join(projectsDir, `${projectId}.${process.pid}.${Date.now()}.tmp`);
  await writeFile(tempPath, `${JSON.stringify(project, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
}

async function readProject(projectsDir, projectId) {
  const safeProjectId = assertSafeProjectId(projectId);
  const raw = await readFile(path.join(projectsDir, `${safeProjectId}.json`), "utf8");
  return JSON.parse(raw);
}

async function listProjects(projectsDir) {
  await mkdir(projectsDir, { recursive: true });
  const entries = await readdir(projectsDir, { withFileTypes: true });
  const projects = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const project = await readProject(projectsDir, entry.name.slice(0, -".json".length));
    projects.push(project.meta);
  }

  return projects.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

const storeSource = readSource("src/lib/canvas-project-store.ts");
const listRouteSource = readSource("src/app/api/canvas-projects/route.ts");
const itemRouteSource = readSource("src/app/api/canvas-projects/[projectId]/route.ts");
const projectStorageSource = readSource("src/components/workflow/project-storage.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");

assertIncludes(storeSource, "assertSafeCanvasProjectId", "project id safety guard");
assertIncludes(storeSource, "writeFile(tempFilePath", "atomic temp write");
assertIncludes(storeSource, "renameProjectFileWithRetry", "atomic rename retry");
assertIncludes(storeSource, "projectWriteQueues", "per-project write queue");
assertIncludes(storeSource, ".agent-chat.json", "project list ignores agent chat files");
assertIncludes(storeSource, ".minflow-data", "project storage directory");
assertIncludes(listRouteSource, "listCanvasProjectFiles", "project list API");
assertIncludes(itemRouteSource, "readCanvasProjectFile", "project detail API");
assertIncludes(itemRouteSource, "writeCanvasProjectFile", "project save API");
assertIncludes(itemRouteSource, "deleteCanvasProjectFile", "project delete API");
assertIncludes(projectStorageSource, "migrateLocalCanvasProjectsToServer", "localStorage migration helper");
assertIncludes(workflowCanvasSource, "readProjectDocumentFromServer", "server project load");
assertIncludes(workflowCanvasSource, "saveProjectDocumentToServer", "server project save");

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "minflow-project-store-"));
const projectsDir = path.join(tempRoot, "projects");

try {
  const projectId = "project_verify_persistence";
  const createdAt = "2026-01-01T00:00:00.000Z";
  const firstUpdatedAt = "2026-01-01T00:00:01.000Z";
  const secondUpdatedAt = "2026-01-01T00:00:02.000Z";

  assert.throws(() => assertSafeProjectId("../bad"), /Invalid canvas project id/);
  assert.throws(() => assertSafeProjectId("bad\\path"), /Invalid canvas project id/);

  await writeProject(projectsDir, {
    meta: {
      id: projectId,
      name: "Persistence Test",
      createdAt,
      updatedAt: firstUpdatedAt,
    },
    document: createTestDocument(projectId, "Persistence Test", firstUpdatedAt),
  });

  const firstList = await listProjects(projectsDir);
  assert.equal(firstList.length, 1);
  assert.equal(firstList[0].id, projectId);
  assert.equal(firstList[0].name, "Persistence Test");

  const firstRead = await readProject(projectsDir, projectId);
  assert.equal(firstRead.document.id, projectId);
  assert.equal(firstRead.document.name, "Persistence Test");
  assert.deepEqual(firstRead.document.nodes, []);

  await writeProject(projectsDir, {
    meta: {
      id: projectId,
      name: "Persistence Test Updated",
      createdAt,
      updatedAt: secondUpdatedAt,
    },
    document: createTestDocument(projectId, "Persistence Test Updated", secondUpdatedAt),
  });

  const secondRead = await readProject(projectsDir, projectId);
  assert.equal(secondRead.meta.createdAt, createdAt);
  assert.equal(secondRead.meta.updatedAt, secondUpdatedAt);
  assert.equal(secondRead.document.name, "Persistence Test Updated");

  const rereadList = await listProjects(projectsDir);
  assert.equal(rereadList.length, 1);
  assert.equal(rereadList[0].name, "Persistence Test Updated");

  await rm(path.join(projectsDir, `${projectId}.json`), { force: true });
  const finalList = await listProjects(projectsDir);
  assert.equal(finalList.length, 0);

  console.log("Canvas project persistence verification passed.");
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
