import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const repoRoot = process.cwd();
const SERVER_WORKFLOW_DOCUMENT_HISTORY_UNDO_LIMIT = 10;
const SERVER_WORKFLOW_DOCUMENT_HISTORY_REDO_LIMIT = 3;
const SERVER_WORKFLOW_DOCUMENT_HISTORY_BYTE_LIMIT = 3 * 1024 * 1024;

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

function createHeavyHistoryDocument(projectId, name, updatedAt) {
  const document = createTestDocument(projectId, name, updatedAt);
  const node = {
    id: "node-heavy-history",
    type: "workflowNode",
    position: { x: 24, y: 48 },
    data: {
      kind: "image",
      title: "Heavy History Node",
      eyebrow: "Image",
      suggestions: [],
      references: [],
      inputs: [],
      outputs: [],
      artifacts: [],
      history: [],
      params: {
        prompt: "Prompt",
        model: "gpt-image-2",
        aspectRatio: "1:1",
        quality: "medium",
        resolution: "1k",
      },
      status: "idle",
    },
  };
  const heavyText = "x".repeat(420_000);

  document.nodes = [node];
  document.history = {
    undoStack: Array.from({ length: 80 }, (_, index) => ({
      type: "SNAPSHOT",
      label: `Heavy history action ${index}`,
      before: {
        nodes: [
          {
            ...node,
            data: {
              ...node.data,
              params: {
                ...node.data.params,
                prompt: `${heavyText}-before-${index}`,
              },
            },
          },
        ],
        edges: [],
        selection: { selectedNodeId: null, selectedNodeIds: [], selectedEdgeIds: [] },
      },
      after: {
        nodes: [
          {
            ...node,
            data: {
              ...node.data,
              params: {
                ...node.data.params,
                prompt: `${heavyText}-after-${index}`,
              },
            },
          },
        ],
        edges: [],
        selection: { selectedNodeId: null, selectedNodeIds: [], selectedEdgeIds: [] },
      },
    })),
    redoStack: [],
  };

  return document;
}

function stripVolatileHistoryForLocalStorageVerification(document) {
  return {
    ...document,
    history: { undoStack: [], redoStack: [] },
  };
}

function trimWorkflowDocumentHistoryForServerStorageVerification(document) {
  const history = {
    undoStack: document.history.undoStack.slice(-SERVER_WORKFLOW_DOCUMENT_HISTORY_UNDO_LIMIT),
    redoStack: document.history.redoStack.slice(-SERVER_WORKFLOW_DOCUMENT_HISTORY_REDO_LIMIT),
  };
  let undoStack = history.undoStack.map((action) => ({ action, bytes: getJsonBytes(action) }));
  let redoStack = history.redoStack.map((action) => ({ action, bytes: getJsonBytes(action) }));
  let historyBytes = getHistoryEntryBytes(undoStack, redoStack);

  while (historyBytes > SERVER_WORKFLOW_DOCUMENT_HISTORY_BYTE_LIMIT) {
    if (redoStack.length > 1) {
      const [removed] = redoStack.splice(0, 1);
      historyBytes -= removed.bytes + 1;
      continue;
    }

    if (undoStack.length > 1) {
      const [removed] = undoStack.splice(0, 1);
      historyBytes -= removed.bytes + 1;
      continue;
    }

    break;
  }

  return {
    ...document,
    history: {
      undoStack: undoStack.map((item) => item.action),
      redoStack: redoStack.map((item) => item.action),
    },
  };
}

function getJsonBytes(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function getHistoryEntryBytes(undoStack, redoStack) {
  return (
    getJsonBytes({ undoStack: [], redoStack: [] }) +
    undoStack.reduce((total, item) => total + item.bytes, 0) +
    redoStack.reduce((total, item) => total + item.bytes, 0) +
    (undoStack.length > 1 ? undoStack.length - 1 : 0) +
    (redoStack.length > 1 ? redoStack.length - 1 : 0)
  );
}

function getHistoryBytes(history) {
  return getJsonBytes(history);
}

function createServerSaveRequestPayloadVerification(document, project) {
  return {
    document: trimWorkflowDocumentHistoryForServerStorageVerification(document),
    ...(project ? { project } : {}),
  };
}

function stripProjectCoverForLocalBackupVerification(meta) {
  if (typeof meta.coverUrl !== "string" || !meta.coverUrl.startsWith("data:")) return meta;
  return {
    ...meta,
    coverUrl: undefined,
  };
}

async function writeProject(projectsDir, project) {
  const projectId = assertSafeProjectId(project.meta.id);
  const serverProject = {
    ...project,
    document: trimWorkflowDocumentHistoryForServerStorageVerification(project.document),
  };
  await mkdir(projectsDir, { recursive: true });
  const filePath = path.join(projectsDir, `${projectId}.json`);
  const tempPath = path.join(projectsDir, `${projectId}.${process.pid}.${Date.now()}.tmp`);
  await writeFile(tempPath, `${JSON.stringify(serverProject, null, 2)}\n`, "utf8");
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
const dataRootSource = readSource("src/lib/minflow-data-root.ts");
const projectStorageSource = readSource("src/components/workflow/project-storage.ts");
const workflowCanvasSource = readSource("src/components/workflow/WorkflowCanvas.tsx");
const canvasPersistenceSource = readSource("src/components/workflow/canvas-persistence/use-canvas-persistence.ts");
const canvasProjectActionsSource = readSource("src/components/workflow/canvas-persistence/use-canvas-project-actions.ts");
const workflowTypesSource = readSource("src/components/workflow/workflow-types.ts");
const workflowDataSource = readSource("src/components/workflow/workflow-data.ts");
const workflowRuntimePersistenceSource = `${workflowCanvasSource}\n${canvasPersistenceSource}\n${canvasProjectActionsSource}`;

assertIncludes(storeSource, "assertSafeCanvasProjectId", "project id safety guard");
assertIncludes(storeSource, "writeFile(tempFilePath", "atomic temp write");
assertIncludes(storeSource, "renameProjectFileWithRetry", "atomic rename retry");
assertIncludes(storeSource, "projectWriteQueues", "per-project write queue");
assertIncludes(storeSource, "const storageDocument = buildWorkflowDocument", "server project writes storage-sanitized documents");
assertIncludes(storeSource, "trimWorkflowDocumentHistoryForServerStorage", "server project writes trim persisted history");
assertIncludes(storeSource, ".agent-chat.json", "project list ignores agent chat files");
assertIncludes(storeSource, "getMinflowProjectStoreDir", "project storage directory helper");
assertIncludes(dataRootSource, ".minflow-data", "development project storage directory");
assertIncludes(dataRootSource, "MINFLOW_PROJECT_STORE_DIR", "project store dir env compatibility");
assertIncludes(listRouteSource, "listCanvasProjectFiles", "project list API");
assertIncludes(itemRouteSource, "readCanvasProjectFile", "project detail API");
assertIncludes(itemRouteSource, "writeCanvasProjectFile", "project save API");
assertIncludes(itemRouteSource, "deleteCanvasProjectFile", "project delete API");
assertIncludes(projectStorageSource, "migrateLocalCanvasProjectsToServer", "localStorage migration helper");
assertIncludes(projectStorageSource, "stripVolatileHistoryForLocalStorage", "localStorage lightweight backup helper");
assertIncludes(projectStorageSource, "history: { undoStack: [], redoStack: [] }", "localStorage history stripping");
assertIncludes(projectStorageSource, "buildServerWorkflowDocument(document)", "server save request trims persisted history");
assertIncludes(projectStorageSource, "stripProjectCoverForLocalBackup", "localStorage project cover stripping");
assertIncludes(projectStorageSource, "updateProjectMetaOnServer", "metadata updates preserve server document");
assertIncludes(canvasPersistenceSource, "readProjectDocumentFromServer", "server project load");
assertIncludes(canvasPersistenceSource, "saveProjectDocumentToServer", "server project save");
assertIncludes(canvasPersistenceSource, "queuedProjectSaveRef", "client project save coalescing queue");
assertIncludes(canvasPersistenceSource, "requestWorkflowIdleCallback", "idle-scheduled workflow autosave");
assertIncludes(workflowTypesSource, "canvasGroups: WorkflowCanvasGroup[]", "canvas group document field");
assertIncludes(workflowTypesSource, "canvasAssetRefs: WorkflowCanvasAssetRef[]", "canvas asset ref document field");
assertIncludes(workflowDataSource, "normalizeWorkflowCanvasGroups(candidate.canvasGroups)", "canvas group document normalization");
assertIncludes(workflowDataSource, "normalizeCanvasAssetRefs(candidate.canvasAssetRefs)", "canvas asset ref document normalization");
assertIncludes(workflowDataSource, "SERVER_WORKFLOW_DOCUMENT_HISTORY_UNDO_LIMIT = 10", "server persisted undo history limit");
assertIncludes(workflowDataSource, "SERVER_WORKFLOW_DOCUMENT_HISTORY_REDO_LIMIT = 3", "server persisted redo history limit");
assertIncludes(workflowDataSource, "SERVER_WORKFLOW_DOCUMENT_HISTORY_BYTE_LIMIT = 3 * 1024 * 1024", "server persisted history byte limit");
assertIncludes(workflowDataSource, "trimWorkflowDocumentHistoryByByteLimit", "server persisted history byte-budget helper");
assertIncludes(workflowDataSource, "export function buildServerWorkflowDocument", "server workflow document builder");
assertIncludes(canvasPersistenceSource, "const serverDocument = buildServerWorkflowDocument(document)", "project persistence signature uses server document");
assertIncludes(workflowRuntimePersistenceSource, "canvasGroups: document.canvasGroups", "canvas group import persistence");
assertIncludes(workflowRuntimePersistenceSource, "canvasAssetRefs: document.canvasAssetRefs", "canvas asset ref import persistence");
assertIncludes(canvasPersistenceSource, "浏览器兼容备份空间不足", "localStorage quota notice");
assertIncludes(canvasPersistenceSource, "localFallbackDocumentForServerBackfill", "local fallback server backfill marker");
assertIncludes(canvasPersistenceSource, "nodes: restoredNodes", "local fallback backfill uses cleaned restored nodes");

const fallbackMarkerIndex = canvasPersistenceSource.indexOf("localFallbackDocumentForServerBackfill = document");
const clearInterruptedIndex = canvasPersistenceSource.indexOf("const restoredNodes = hydratedNodes.map");
const fallbackBackfillBuildIndex = canvasPersistenceSource.indexOf("const localFallbackBackfillDocument = buildWorkflowDocument");
const fallbackBackfillPersistIndex = canvasPersistenceSource.indexOf("persistProjectDocumentToServer(", fallbackBackfillBuildIndex);
assert.ok(fallbackMarkerIndex > 0, "local fallback document should be captured before restore");
assert.ok(clearInterruptedIndex > fallbackMarkerIndex, "interrupted generation cleanup should happen after local fallback capture");
assert.ok(fallbackBackfillBuildIndex > clearInterruptedIndex, "local fallback server backfill should be built after interrupted generation cleanup");
assert.ok(fallbackBackfillPersistIndex > fallbackBackfillBuildIndex, "local fallback server backfill should persist the cleaned document");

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

  const heavyUpdatedAt = "2026-01-01T00:00:03.000Z";
  const heavyDocument = createHeavyHistoryDocument(projectId, "Persistence Test Heavy", heavyUpdatedAt);
  const untrimmedSavePayloadBytes = Buffer.byteLength(JSON.stringify({ document: heavyDocument }), "utf8");
  const serverSavePayload = createServerSaveRequestPayloadVerification(heavyDocument);
  const serverSavePayloadBytes = Buffer.byteLength(JSON.stringify(serverSavePayload), "utf8");

  assert.ok(serverSavePayload.document.history.undoStack.length >= 1);
  assert.ok(serverSavePayload.document.history.undoStack.length < 10);
  assert.equal(serverSavePayload.document.history.undoStack.at(-1).label, "Heavy history action 79");
  assert.ok(
    getHistoryBytes(serverSavePayload.document.history) <= SERVER_WORKFLOW_DOCUMENT_HISTORY_BYTE_LIMIT,
    `Expected server save request history to fit byte budget (${getHistoryBytes(serverSavePayload.document.history)})`
  );
  assert.ok(
    serverSavePayloadBytes < untrimmedSavePayloadBytes / 4,
    `Expected server save request payload to trim heavy history (${serverSavePayloadBytes} vs ${untrimmedSavePayloadBytes})`
  );

  await writeProject(projectsDir, {
    meta: {
      id: projectId,
      name: "Persistence Test Heavy",
      createdAt,
      updatedAt: heavyUpdatedAt,
    },
    document: heavyDocument,
  });

  const heavyRead = await readProject(projectsDir, projectId);
  assert.equal(heavyDocument.history.undoStack.length, 80);
  assert.ok(heavyRead.document.history.undoStack.length >= 1);
  assert.ok(heavyRead.document.history.undoStack.length < 10);
  assert.equal(heavyRead.document.history.undoStack.at(-1).label, "Heavy history action 79");
  assert.ok(
    getHistoryBytes(heavyRead.document.history) <= SERVER_WORKFLOW_DOCUMENT_HISTORY_BYTE_LIMIT,
    `Expected stored project history to fit byte budget (${getHistoryBytes(heavyRead.document.history)})`
  );

  const untrimmedDocumentBytes = Buffer.byteLength(JSON.stringify(heavyDocument), "utf8");
  const fullDocumentBytes = Buffer.byteLength(JSON.stringify(heavyRead.document), "utf8");
  const localBackupDocument = stripVolatileHistoryForLocalStorageVerification(heavyRead.document);
  const localBackupBytes = Buffer.byteLength(JSON.stringify(localBackupDocument), "utf8");

  assert.ok(
    fullDocumentBytes < untrimmedDocumentBytes / 4,
    `Expected server project history trim to reduce heavy document size (${fullDocumentBytes} vs ${untrimmedDocumentBytes})`
  );
  assert.equal(localBackupDocument.history.undoStack.length, 0);
  assert.equal(localBackupDocument.history.redoStack.length, 0);
  assert.ok(
    localBackupBytes < fullDocumentBytes / 4,
    `Expected localStorage backup to be much smaller than full project (${localBackupBytes} vs ${fullDocumentBytes})`
  );

  const largeCoverMeta = {
    id: projectId,
    name: "Persistence Test Heavy",
    createdAt,
    updatedAt: heavyUpdatedAt,
    coverUrl: `data:image/png;base64,${"a".repeat(1_500_000)}`,
  };
  const lightweightCoverMeta = stripProjectCoverForLocalBackupVerification(largeCoverMeta);
  assert.equal(lightweightCoverMeta.coverUrl, undefined);
  assert.ok(
    Buffer.byteLength(JSON.stringify(lightweightCoverMeta), "utf8") <
      Buffer.byteLength(JSON.stringify(largeCoverMeta), "utf8") / 100,
    "Expected localStorage project list backup to strip large cover data URLs"
  );

  await rm(path.join(projectsDir, `${projectId}.json`), { force: true });
  const finalList = await listProjects(projectsDir);
  assert.equal(finalList.length, 0);

  console.log("Canvas project persistence verification passed.");
} finally {
  await rm(tempRoot, { recursive: true, force: true });
}
