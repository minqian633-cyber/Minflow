import { buildWorkflowDocument, normalizeWorkflowDocument } from "./workflow-data";
import type { WorkflowDocument } from "./workflow-types";

export type CanvasProjectMeta = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  coverUrl?: string;
};

const PROJECT_LIST_STORAGE_KEY = "minflow.projects.v1";
const PROJECT_DOCUMENT_STORAGE_PREFIX = "minflow.project.";
const PROJECT_DOCUMENT_STORAGE_SUFFIX = ".document.v1";

function clonePlain<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value) as T;
  return JSON.parse(JSON.stringify(value)) as T;
}

function createProjectId() {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `project_${Date.now()}_${randomId}`;
}

function getNowIso() {
  return new Date().toISOString();
}

function normalizeProjectMeta(value: unknown): CanvasProjectMeta | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<CanvasProjectMeta>;
  if (typeof candidate.id !== "string") return null;

  const now = getNowIso();
  return {
    id: candidate.id,
    name: typeof candidate.name === "string" && candidate.name.trim() ? candidate.name : "未命名项目",
    createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : now,
    updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : now,
    coverUrl: typeof candidate.coverUrl === "string" && candidate.coverUrl ? candidate.coverUrl : undefined,
  };
}

function normalizeProjectMetas(value: unknown): CanvasProjectMeta[] {
  if (!Array.isArray(value)) return [];

  return value
    .map(normalizeProjectMeta)
    .filter((meta): meta is CanvasProjectMeta => Boolean(meta))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function getProjectDocumentStorageKey(projectId: string) {
  return `${PROJECT_DOCUMENT_STORAGE_PREFIX}${projectId}${PROJECT_DOCUMENT_STORAGE_SUFFIX}`;
}

export function readCanvasProjects(): CanvasProjectMeta[] {
  if (typeof localStorage === "undefined") return [];

  try {
    return normalizeProjectMetas(JSON.parse(localStorage.getItem(PROJECT_LIST_STORAGE_KEY) ?? "[]"));
  } catch {
    localStorage.removeItem(PROJECT_LIST_STORAGE_KEY);
    return [];
  }
}

function writeCanvasProjects(projects: CanvasProjectMeta[]) {
  localStorage.setItem(PROJECT_LIST_STORAGE_KEY, JSON.stringify(normalizeProjectMetas(projects)));
}

export function readCanvasProjectMeta(projectId: string) {
  return readCanvasProjects().find((project) => project.id === projectId) ?? null;
}

function upsertCanvasProjectMeta(meta: CanvasProjectMeta) {
  const projects = readCanvasProjects();
  const nextProjects = [meta, ...projects.filter((project) => project.id !== meta.id)];
  writeCanvasProjects(nextProjects);
  return meta;
}

export function readProjectDocument(projectId: string): WorkflowDocument | null {
  if (typeof localStorage === "undefined") return null;

  const raw = localStorage.getItem(getProjectDocumentStorageKey(projectId));
  if (!raw) return null;

  try {
    return normalizeWorkflowDocument(JSON.parse(raw));
  } catch {
    localStorage.removeItem(getProjectDocumentStorageKey(projectId));
    return null;
  }
}

export function saveProjectDocument(projectId: string, document: WorkflowDocument) {
  localStorage.setItem(getProjectDocumentStorageKey(projectId), JSON.stringify(document));
  updateProjectMetaFromDocument(projectId, document);
}

export function createCanvasProject(name = "未命名项目") {
  const id = createProjectId();
  const now = getNowIso();
  const document = buildWorkflowDocument({
    id,
    name,
    nodes: [],
    edges: [],
    assets: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    history: { undoStack: [], redoStack: [] },
  });
  const meta: CanvasProjectMeta = {
    id,
    name,
    createdAt: now,
    updatedAt: document.updatedAt,
  };

  localStorage.setItem(getProjectDocumentStorageKey(id), JSON.stringify(document));
  upsertCanvasProjectMeta(meta);
  return meta;
}

export function updateProjectMetaFromDocument(projectId: string, document: WorkflowDocument) {
  const existing = readCanvasProjectMeta(projectId);
  const meta: CanvasProjectMeta = {
    id: projectId,
    name: document.name || existing?.name || "未命名项目",
    createdAt: existing?.createdAt ?? document.updatedAt,
    updatedAt: document.updatedAt,
    coverUrl: existing?.coverUrl,
  };

  upsertCanvasProjectMeta(meta);
  return meta;
}

export function renameCanvasProject(projectId: string, name: string) {
  const trimmedName = name.trim() || "未命名项目";
  const now = getNowIso();
  const currentMeta = readCanvasProjectMeta(projectId);
  const document = readProjectDocument(projectId);

  if (document) {
    const nextDocument = {
      ...document,
      id: projectId,
      name: trimmedName,
      updatedAt: now,
    };
    localStorage.setItem(getProjectDocumentStorageKey(projectId), JSON.stringify(nextDocument));
  }

  return upsertCanvasProjectMeta({
    id: projectId,
    name: trimmedName,
    createdAt: currentMeta?.createdAt ?? now,
    updatedAt: now,
    coverUrl: currentMeta?.coverUrl,
  });
}

export function updateCanvasProjectCover(projectId: string, coverUrl: string) {
  const currentMeta = readCanvasProjectMeta(projectId);
  if (!currentMeta) return null;

  return upsertCanvasProjectMeta({
    ...currentMeta,
    coverUrl,
    updatedAt: getNowIso(),
  });
}

export function duplicateCanvasProject(projectId: string) {
  const sourceMeta = readCanvasProjectMeta(projectId);
  const sourceDocument = readProjectDocument(projectId);
  const id = createProjectId();
  const now = getNowIso();
  const name = `${sourceMeta?.name || sourceDocument?.name || "未命名项目"} - 副本`;
  const document = sourceDocument
    ? {
        ...clonePlain(sourceDocument),
        id,
        name,
        updatedAt: now,
      }
    : buildWorkflowDocument({
        id,
        name,
        nodes: [],
        edges: [],
        assets: [],
        viewport: { x: 0, y: 0, zoom: 1 },
        history: { undoStack: [], redoStack: [] },
      });
  const meta: CanvasProjectMeta = {
    id,
    name,
    createdAt: now,
    updatedAt: document.updatedAt,
    coverUrl: sourceMeta?.coverUrl,
  };

  localStorage.setItem(getProjectDocumentStorageKey(id), JSON.stringify(document));
  upsertCanvasProjectMeta(meta);
  return meta;
}

export function deleteCanvasProject(projectId: string) {
  localStorage.removeItem(getProjectDocumentStorageKey(projectId));
  writeCanvasProjects(readCanvasProjects().filter((project) => project.id !== projectId));
}
