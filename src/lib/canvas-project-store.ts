import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildWorkflowDocument,
  normalizeWorkflowDocument,
  trimWorkflowDocumentHistoryForServerStorage,
} from "../components/workflow/workflow-data";
import type { WorkflowDocument } from "../components/workflow/workflow-types";
import { getMinflowProjectStoreDir } from "./minflow-data-root";

export type CanvasProjectMeta = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  coverUrl?: string;
};

export type StoredCanvasProject = {
  meta: CanvasProjectMeta;
  document: WorkflowDocument;
};

const SAFE_PROJECT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const FILE_REPLACE_RETRY_DELAYS_MS = [25, 75, 150, 300, 600];
const PROJECT_FILE_SIZE_DIAGNOSTIC_BYTES = 10 * 1024 * 1024;
const PROJECT_FILE_WRITE_DIAGNOSTIC_MS = 1500;
const projectWriteQueues = new Map<string, Promise<StoredCanvasProject>>();

function getNowIso() {
  return new Date().toISOString();
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function roundDiagnosticMs(value: number) {
  return Math.round(value * 10) / 10;
}

function isRetriableFileReplaceError(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EPERM" || code === "EACCES" || code === "EBUSY";
}

async function renameProjectFileWithRetry(sourcePath: string, targetPath: string) {
  for (let attempt = 0; attempt <= FILE_REPLACE_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await rename(sourcePath, targetPath);
      return;
    } catch (error) {
      if (!isRetriableFileReplaceError(error) || attempt === FILE_REPLACE_RETRY_DELAYS_MS.length) {
        throw error;
      }

      await wait(FILE_REPLACE_RETRY_DELAYS_MS[attempt]);
    }
  }
}

export function assertSafeCanvasProjectId(projectId: string) {
  const normalized = projectId.trim();
  if (
    !SAFE_PROJECT_ID_PATTERN.test(normalized) ||
    normalized.includes("..") ||
    normalized.includes("/") ||
    normalized.includes("\\")
  ) {
    throw new Error("Invalid canvas project id.");
  }

  return normalized;
}

export function getCanvasProjectStoreDir() {
  return getMinflowProjectStoreDir();
}

function normalizeProjectName(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "未命名项目";
}

function normalizeProjectMeta(
  value: unknown,
  document: WorkflowDocument,
  projectId: string
): CanvasProjectMeta {
  const candidate = value && typeof value === "object" ? (value as Partial<CanvasProjectMeta>) : {};
  const updatedAt = typeof candidate.updatedAt === "string" ? candidate.updatedAt : document.updatedAt;

  return {
    id: projectId,
    name: normalizeProjectName(candidate.name || document.name),
    createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : updatedAt,
    updatedAt,
    coverUrl: typeof candidate.coverUrl === "string" && candidate.coverUrl ? candidate.coverUrl : undefined,
  };
}

function buildProjectFilePath(projectId: string) {
  const safeProjectId = assertSafeCanvasProjectId(projectId);
  const storeDir = path.resolve(getCanvasProjectStoreDir());
  const filePath = path.resolve(storeDir, `${safeProjectId}.json`);

  if (!filePath.startsWith(`${storeDir}${path.sep}`)) {
    throw new Error("Invalid canvas project path.");
  }

  return { projectId: safeProjectId, storeDir, filePath };
}

async function ensureProjectStoreDir(storeDir: string) {
  await mkdir(storeDir, { recursive: true });
}

function normalizeStoredCanvasProject(projectId: string, value: unknown): StoredCanvasProject | null {
  const candidate = value && typeof value === "object" ? (value as { meta?: unknown; document?: unknown }) : {};
  const rawDocument = candidate.document ?? value;
  const normalizedDocument = normalizeWorkflowDocument(rawDocument);
  if (!normalizedDocument) return null;

  const document: WorkflowDocument = {
    ...normalizedDocument,
    id: projectId,
  };
  const meta = normalizeProjectMeta(candidate.meta, document, projectId);

  return {
    meta,
    document: {
      ...document,
      name: meta.name,
    },
  };
}

export async function readCanvasProjectFile(projectId: string): Promise<StoredCanvasProject | null> {
  const projectPath = buildProjectFilePath(projectId);

  try {
    const raw = await readFile(projectPath.filePath, "utf8");
    return normalizeStoredCanvasProject(projectPath.projectId, JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function listCanvasProjectFiles(): Promise<CanvasProjectMeta[]> {
  const storeDir = path.resolve(getCanvasProjectStoreDir());
  await ensureProjectStoreDir(storeDir);

  const entries = await readdir(storeDir, { withFileTypes: true });
  const projects: CanvasProjectMeta[] = [];

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    if (entry.name.endsWith(".agent-chat.json") || entry.name.endsWith(".codex-agent-chat.json")) continue;
    const projectId = entry.name.slice(0, -".json".length);

    try {
      const storedProject = await readCanvasProjectFile(projectId);
      if (storedProject) projects.push(storedProject.meta);
    } catch (error) {
      console.warn("[canvas-project-store] failed to read project file", {
        projectId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return projects.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

async function writeCanvasProjectFileNow(input: {
  projectId: string;
  document: WorkflowDocument;
  meta?: Partial<CanvasProjectMeta>;
}): Promise<StoredCanvasProject> {
  const writeStartedAt = performance.now();
  const projectPath = buildProjectFilePath(input.projectId);
  await ensureProjectStoreDir(projectPath.storeDir);

  const existing = await readCanvasProjectFile(projectPath.projectId).catch(() => null);
  const normalizedDocument = normalizeWorkflowDocument({
    ...input.document,
    id: projectPath.projectId,
  });

  if (!normalizedDocument) {
    throw new Error("Invalid canvas project document.");
  }

  const updatedAt = input.meta?.updatedAt ?? normalizedDocument.updatedAt ?? getNowIso();
  const meta: CanvasProjectMeta = {
    id: projectPath.projectId,
    name: normalizeProjectName(input.meta?.name ?? normalizedDocument.name),
    createdAt: input.meta?.createdAt ?? existing?.meta.createdAt ?? updatedAt,
    updatedAt,
    coverUrl: input.meta?.coverUrl ?? existing?.meta.coverUrl,
  };
  const storageDocument = buildWorkflowDocument({
    id: projectPath.projectId,
    name: meta.name,
    nodes: normalizedDocument.nodes,
    edges: normalizedDocument.edges,
    canvasGroups: normalizedDocument.canvasGroups,
    canvasAssetRefs: normalizedDocument.canvasAssetRefs,
    viewport: normalizedDocument.viewport,
    history: trimWorkflowDocumentHistoryForServerStorage(normalizedDocument.history),
  });
  const document: WorkflowDocument = {
    ...storageDocument,
    id: projectPath.projectId,
    name: meta.name,
    updatedAt,
  };
  const storedProject: StoredCanvasProject = { meta, document };
  const tempFilePath = path.join(
    projectPath.storeDir,
    `${projectPath.projectId}.${process.pid}.${Date.now()}.tmp`
  );

  const stringifyStartedAt = performance.now();
  const serializedProject = `${JSON.stringify(storedProject, null, 2)}\n`;
  const stringifyDurationMs = performance.now() - stringifyStartedAt;
  const fileBytes = Buffer.byteLength(serializedProject, "utf8");
  const fileWriteStartedAt = performance.now();
  await writeFile(tempFilePath, serializedProject, "utf8");
  await renameProjectFileWithRetry(tempFilePath, projectPath.filePath);
  const writeDurationMs = performance.now() - writeStartedAt;
  const fileWriteDurationMs = performance.now() - fileWriteStartedAt;

  if (fileBytes >= PROJECT_FILE_SIZE_DIAGNOSTIC_BYTES || writeDurationMs >= PROJECT_FILE_WRITE_DIAGNOSTIC_MS) {
    console.warn("[canvas-project-store] project file write diagnostic", {
      projectId: projectPath.projectId,
      fileBytes,
      nodeCount: document.nodes.length,
      edgeCount: document.edges.length,
      historyUndoCount: document.history.undoStack.length,
      historyRedoCount: document.history.redoStack.length,
      stringifyDurationMs: roundDiagnosticMs(stringifyDurationMs),
      fileWriteDurationMs: roundDiagnosticMs(fileWriteDurationMs),
      writeDurationMs: roundDiagnosticMs(writeDurationMs),
    });
  }

  return storedProject;
}

export async function writeCanvasProjectFile(input: {
  projectId: string;
  document: WorkflowDocument;
  meta?: Partial<CanvasProjectMeta>;
}): Promise<StoredCanvasProject> {
  const projectId = assertSafeCanvasProjectId(input.projectId);
  const previousWrite = projectWriteQueues.get(projectId) ?? Promise.resolve(null);
  const nextWrite = previousWrite
    .catch(() => null)
    .then(() =>
      writeCanvasProjectFileNow({
        ...input,
        projectId,
      })
    );

  projectWriteQueues.set(projectId, nextWrite);

  try {
    return await nextWrite;
  } finally {
    if (projectWriteQueues.get(projectId) === nextWrite) {
      projectWriteQueues.delete(projectId);
    }
  }
}

export async function createCanvasProjectFile(name = "未命名项目"): Promise<StoredCanvasProject> {
  const randomId = crypto.randomUUID();
  const projectId = `project_${Date.now()}_${randomId}`;
  const document = buildWorkflowDocument({
    id: projectId,
    name,
    nodes: [],
    edges: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  });

  return writeCanvasProjectFile({
    projectId,
    document,
    meta: {
      id: projectId,
      name,
      createdAt: document.updatedAt,
      updatedAt: document.updatedAt,
    },
  });
}

export async function deleteCanvasProjectFile(projectId: string) {
  const projectPath = buildProjectFilePath(projectId);
  await rm(projectPath.filePath, { force: true });
}
