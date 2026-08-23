import {
  buildServerWorkflowDocument,
  buildWorkflowDocument,
  getWorkflowArtifactMediaRef,
  normalizeWorkflowDocument,
  shouldStripWorkflowAssetUrlForStorage,
} from "./workflow-data";
import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowDocument, WorkflowImageParams } from "./workflow-types";
import type { AgentMessage } from "./agent/agent-types";
import {
  createEmptyAgentChatSession,
  deriveAgentChatSessionTitle,
  type AgentChatSession,
  type ProjectAgentChatState,
} from "@/lib/workflow-agent/agent-chat-sessions";
import {
  parseAgentActiveTaskContext,
  parseAgentTaskCheckpoint,
} from "@/lib/workflow-agent/agent-task-context";
import {
  canUseDesktopProjectStorage,
  deleteDesktopCanvasProject,
  readDesktopCanvasProject,
  readDesktopCanvasProjects,
  readDesktopProjectAgentChat,
  writeDesktopCanvasProject,
  writeDesktopProjectAgentChat,
} from "./desktop-project-storage";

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
const PROJECT_SAVE_PAYLOAD_DIAGNOSTIC_BYTES = 5 * 1024 * 1024;
const PROJECT_SAVE_DURATION_DIAGNOSTIC_MS = 1500;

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

function isLargeLocalWorkflowUrl(value: unknown) {
  return typeof value === "string" && (value.startsWith("data:") || value.startsWith("blob:"));
}

function collectLocalBackupArtifactMediaRefs(nodes: readonly WorkflowCanvasNode[]) {
  const refs = new Map<string, string>();

  for (const node of nodes) {
    for (const artifact of node.data.artifacts ?? []) {
      const mediaRef = getWorkflowArtifactMediaRef(artifact);
      if (artifact.id && mediaRef) refs.set(artifact.id, mediaRef);
    }
  }

  return refs;
}

function getUtf8ByteLength(value: string) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value).length;
  }

  return value.length;
}

function getPerformanceNow() {
  return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
}

function roundDiagnosticMs(value: number) {
  return Math.round(value * 10) / 10;
}

function logProjectSaveDiagnostic(input: {
  projectId: string;
  payloadBytes: number;
  nodeCount: number;
  edgeCount: number;
  historyUndoCount: number;
  historyRedoCount: number;
  durationMs: number;
  status?: number;
  ok?: boolean;
  failed?: boolean;
}) {
  if (
    !input.failed &&
    input.ok !== false &&
    input.payloadBytes < PROJECT_SAVE_PAYLOAD_DIAGNOSTIC_BYTES &&
    input.durationMs < PROJECT_SAVE_DURATION_DIAGNOSTIC_MS
  ) {
    return;
  }

  console.warn("[canvas-projects] project save diagnostic", input);
}

function stripProjectCoverForLocalBackup(meta: CanvasProjectMeta): CanvasProjectMeta {
  if (!isLargeLocalWorkflowUrl(meta.coverUrl)) return meta;

  return {
    ...meta,
    coverUrl: undefined,
  };
}

function sanitizeArtifactsForLocalBackup(artifacts: WorkflowArtifact[]) {
  return artifacts.map((artifact) => ({
    ...artifact,
    url: shouldStripWorkflowAssetUrlForStorage(artifact.url, Boolean(getWorkflowArtifactMediaRef(artifact)))
      ? undefined
      : artifact.url,
  }));
}

function sanitizeNodeForLocalBackup(
  node: WorkflowCanvasNode,
  artifactMediaRefs: ReadonlyMap<string, string>
): WorkflowCanvasNode {
  let params = node.data.params;

  if (node.data.kind === "image") {
    const imageParams = node.data.params as WorkflowImageParams;
    const hasPersistentMediaRef = Boolean(
      imageParams.sourceImageArtifactId && artifactMediaRefs.get(imageParams.sourceImageArtifactId)
    );
    params = {
      ...imageParams,
      sourceImageUrl: shouldStripWorkflowAssetUrlForStorage(imageParams.sourceImageUrl, hasPersistentMediaRef)
        ? ""
        : imageParams.sourceImageUrl,
    };
  }

  return {
    ...node,
    data: {
      ...node.data,
      params,
      references: (node.data.references ?? []).map((reference) => ({
        ...reference,
        imageUrl: shouldStripWorkflowAssetUrlForStorage(
          reference.imageUrl,
          Boolean(reference.imageArtifactId && artifactMediaRefs.get(reference.imageArtifactId))
        )
          ? undefined
          : reference.imageUrl,
      })),
      artifacts: sanitizeArtifactsForLocalBackup(node.data.artifacts ?? []),
    },
  };
}

export function stripVolatileHistoryForLocalStorage(document: WorkflowDocument): WorkflowDocument {
  const artifactMediaRefs = collectLocalBackupArtifactMediaRefs(document.nodes);

  return {
    ...document,
    nodes: document.nodes.map((node) => sanitizeNodeForLocalBackup(node, artifactMediaRefs)),
    history: { undoStack: [], redoStack: [] },
  };
}

function writeProjectDocumentLocalBackup(projectId: string, document: WorkflowDocument) {
  localStorage.setItem(
    getProjectDocumentStorageKey(projectId),
    JSON.stringify(stripVolatileHistoryForLocalStorage(document))
  );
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
  try {
    localStorage.setItem(
      PROJECT_LIST_STORAGE_KEY,
      JSON.stringify(normalizeProjectMetas(projects).map(stripProjectCoverForLocalBackup))
    );
  } catch (error) {
    console.warn("[canvas-projects] failed to save local project list backup", error);
  }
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
  writeProjectDocumentLocalBackup(projectId, document);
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

  writeProjectDocumentLocalBackup(id, document);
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
    writeProjectDocumentLocalBackup(projectId, nextDocument);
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

  writeProjectDocumentLocalBackup(id, document);
  upsertCanvasProjectMeta(meta);
  return meta;
}

export function deleteCanvasProject(projectId: string) {
  localStorage.removeItem(getProjectDocumentStorageKey(projectId));
  writeCanvasProjects(readCanvasProjects().filter((project) => project.id !== projectId));
}

type CanvasProjectServerPayload = {
  project?: CanvasProjectMeta;
  projects?: CanvasProjectMeta[];
  document?: WorkflowDocument;
  error?: string;
};

type CanvasProjectAgentChatPayload = {
  agentChat?: ProjectAgentChatState;
  error?: string;
};

function encodeProjectId(projectId: string) {
  return encodeURIComponent(projectId);
}

function normalizeServerProjectPayload(value: unknown): CanvasProjectServerPayload {
  const payload = value && typeof value === "object" ? (value as CanvasProjectServerPayload) : {};
  return payload;
}

async function readProjectApiJson(response: Response): Promise<CanvasProjectServerPayload> {
  const payload = normalizeServerProjectPayload(await response.json().catch(() => ({})));
  if (!response.ok) {
    throw new Error(payload.error || "Canvas project request failed.");
  }

  return payload;
}

function normalizeAgentChatPayload(value: unknown): CanvasProjectAgentChatPayload {
  const payload = value && typeof value === "object" ? (value as CanvasProjectAgentChatPayload) : {};
  return payload;
}

async function readAgentChatApiJson(response: Response): Promise<CanvasProjectAgentChatPayload> {
  const payload = normalizeAgentChatPayload(await response.json().catch(() => ({})));
  if (!response.ok) {
    throw new Error(payload.error || "Canvas project agent chat request failed.");
  }

  return payload;
}

function normalizeProjectAgentChatFromPayload(projectId: string, value: unknown): ProjectAgentChatState {
  const candidate = value && typeof value === "object" ? (value as Partial<ProjectAgentChatState>) : {};
  const now = getNowIso();
  const sessions = Array.isArray(candidate.sessions)
    ? candidate.sessions
        .map((session, index): AgentChatSession | null => {
          if (!session || typeof session !== "object") return null;
          const item = session as Partial<AgentChatSession>;
          const messages = Array.isArray(item.messages) ? item.messages : [];
          const createdAt = typeof item.createdAt === "string" ? item.createdAt : now;
          const activeTaskContext = parseAgentActiveTaskContext(item.activeTaskContext);
          const taskCheckpoint = parseAgentTaskCheckpoint(item.taskCheckpoint);
          return {
            id: typeof item.id === "string" && item.id ? item.id : `agent_session_${Date.now()}_${index}`,
            title:
              typeof item.title === "string" && item.title.trim()
                ? item.title
                : deriveAgentChatSessionTitle(messages, index === 0 ? "新会话" : `会话 ${index + 1}`),
            createdAt,
            updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : createdAt,
            messages,
            ...(activeTaskContext ? { activeTaskContext } : {}),
            ...(taskCheckpoint ? { taskCheckpoint } : {}),
          };
        })
        .filter((session): session is AgentChatSession => Boolean(session))
    : [];
  const legacyMessages = Array.isArray(candidate.messages) ? candidate.messages : [];
  const nextSessions =
    sessions.length > 0
      ? sessions
      : legacyMessages.length > 0
        ? [
            {
              ...createEmptyAgentChatSession(now),
              title: deriveAgentChatSessionTitle(legacyMessages, "历史会话"),
              messages: legacyMessages,
            },
          ]
        : [createEmptyAgentChatSession(now)];
  const requestedActiveSessionId = typeof candidate.activeSessionId === "string" ? candidate.activeSessionId : "";
  const activeSession =
    nextSessions.find((session) => session.id === requestedActiveSessionId) ??
    nextSessions.find((session) => session.messages.length > 0) ??
    nextSessions[0];

  return {
    version: 2,
    projectId,
    updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : now,
    activeSessionId: activeSession.id,
    sessions: nextSessions,
    messages: activeSession.messages,
  };
}

export async function readCanvasProjectsFromServer(): Promise<CanvasProjectMeta[]> {
  if (canUseDesktopProjectStorage()) {
    return readDesktopCanvasProjects();
  }

  const response = await fetch("/api/canvas-projects", { cache: "no-store" });
  const payload = await readProjectApiJson(response);
  return normalizeProjectMetas(payload.projects ?? []);
}

export async function readProjectDocumentFromServer(projectId: string): Promise<WorkflowDocument | null> {
  if (canUseDesktopProjectStorage()) {
    const project = await readDesktopCanvasProject(projectId);
    if (!project) return null;

    try {
      saveProjectDocument(projectId, project.document);
    } catch (error) {
      console.warn("[canvas-projects] failed to save desktop project backup", error);
    }
    upsertCanvasProjectMeta(project.meta);
    return project.document;
  }

  const response = await fetch(`/api/canvas-projects/${encodeProjectId(projectId)}`, { cache: "no-store" });
  if (response.status === 404) return null;

  const payload = await readProjectApiJson(response);
  const document = normalizeWorkflowDocument(payload.document);
  if (!document) return null;

  try {
    saveProjectDocument(projectId, document);
  } catch (error) {
    console.warn("[canvas-projects] failed to save local project backup", error);
  }
  if (payload.project) upsertCanvasProjectMeta(payload.project);
  return document;
}

export async function saveProjectDocumentToServer(
  projectId: string,
  document: WorkflowDocument,
  project?: Partial<CanvasProjectMeta>,
  options?: { serverDocument?: WorkflowDocument }
): Promise<CanvasProjectMeta> {
  const serverDocument = options?.serverDocument ?? buildServerWorkflowDocument(document);
  if (canUseDesktopProjectStorage()) {
    const storedProject = await writeDesktopCanvasProject({
      projectId,
      document: serverDocument,
      meta: project,
    });

    upsertCanvasProjectMeta(storedProject.meta);
    return storedProject.meta;
  }

  const requestBody = JSON.stringify({
    document: serverDocument,
    ...(project ? { project } : {}),
  });
  const payloadBytes = getUtf8ByteLength(requestBody);
  const startedAt = getPerformanceNow();
  let response: Response;

  try {
    response = await fetch(`/api/canvas-projects/${encodeProjectId(projectId)}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: requestBody,
    });
  } catch (error) {
    logProjectSaveDiagnostic({
      projectId,
      payloadBytes,
      nodeCount: serverDocument.nodes.length,
      edgeCount: serverDocument.edges.length,
      historyUndoCount: serverDocument.history.undoStack.length,
      historyRedoCount: serverDocument.history.redoStack.length,
      durationMs: roundDiagnosticMs(getPerformanceNow() - startedAt),
      failed: true,
    });
    throw error;
  }

  logProjectSaveDiagnostic({
    projectId,
    payloadBytes,
    nodeCount: serverDocument.nodes.length,
    edgeCount: serverDocument.edges.length,
    historyUndoCount: serverDocument.history.undoStack.length,
    historyRedoCount: serverDocument.history.redoStack.length,
    durationMs: roundDiagnosticMs(getPerformanceNow() - startedAt),
    status: response.status,
    ok: response.ok,
  });
  const payload = await readProjectApiJson(response);

  if (!payload.project) {
    throw new Error("Canvas project save response is missing project metadata.");
  }

  upsertCanvasProjectMeta(payload.project);
  return payload.project;
}

async function updateProjectMetaOnServer(
  projectId: string,
  project: Partial<CanvasProjectMeta>
): Promise<CanvasProjectMeta> {
  if (canUseDesktopProjectStorage()) {
    const existingDesktopProject = await readDesktopCanvasProject(projectId);
    const document = existingDesktopProject?.document ?? readProjectDocument(projectId);
    if (!document) {
      throw new Error("Canvas project document is required.");
    }

    const storedProject = await writeDesktopCanvasProject({
      projectId,
      document,
      meta: project,
    });

    try {
      saveProjectDocument(projectId, storedProject.document);
    } catch (error) {
      console.warn("[canvas-projects] failed to save desktop project backup", error);
    }
    upsertCanvasProjectMeta(storedProject.meta);
    return storedProject.meta;
  }

  const response = await fetch(`/api/canvas-projects/${encodeProjectId(projectId)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ project }),
  });
  const payload = await readProjectApiJson(response);

  if (!payload.project) {
    throw new Error("Canvas project save response is missing project metadata.");
  }

  if (payload.document) {
    const document = normalizeWorkflowDocument(payload.document);
    if (document) {
      try {
        saveProjectDocument(projectId, document);
      } catch (error) {
        console.warn("[canvas-projects] failed to save local project backup", error);
      }
    }
  }

  upsertCanvasProjectMeta(payload.project);
  return payload.project;
}

export async function readProjectAgentChatFromServer(projectId: string): Promise<ProjectAgentChatState> {
  if (canUseDesktopProjectStorage()) {
    const agentChat = await readDesktopProjectAgentChat(projectId);
    return normalizeProjectAgentChatFromPayload(projectId, agentChat);
  }

  const response = await fetch(`/api/canvas-projects/${encodeProjectId(projectId)}/agent-chat`, { cache: "no-store" });
  if (response.status === 404) return normalizeProjectAgentChatFromPayload(projectId, {});

  const payload = await readAgentChatApiJson(response);
  return normalizeProjectAgentChatFromPayload(projectId, payload.agentChat);
}

export async function saveProjectAgentChatToServer(
  projectId: string,
  agentChat: Pick<ProjectAgentChatState, "activeSessionId" | "sessions"> | { messages: AgentMessage[] }
) {
  if (canUseDesktopProjectStorage()) {
    const savedAgentChat = await writeDesktopProjectAgentChat(projectId, agentChat);
    normalizeProjectAgentChatFromPayload(projectId, savedAgentChat);
    return;
  }

  const response = await fetch(`/api/canvas-projects/${encodeProjectId(projectId)}/agent-chat`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(agentChat),
  });
  await readAgentChatApiJson(response);
}

export async function readProjectAgentMessagesFromServer(projectId: string): Promise<AgentMessage[]> {
  const agentChat = await readProjectAgentChatFromServer(projectId);
  return agentChat.messages;
}

export async function saveProjectAgentMessagesToServer(projectId: string, messages: AgentMessage[]) {
  await saveProjectAgentChatToServer(projectId, { messages });
}

export async function createCanvasProjectWithServer(name = "未命名项目") {
  const project = createCanvasProject(name);
  const document = readProjectDocument(project.id);

  if (document) {
    await saveProjectDocumentToServer(project.id, document, project);
  }

  return project;
}

export async function renameCanvasProjectOnServer(projectId: string, name: string) {
  const meta = renameCanvasProject(projectId, name);
  return updateProjectMetaOnServer(projectId, meta);
}

export async function updateCanvasProjectCoverOnServer(projectId: string, coverUrl: string) {
  const meta = updateCanvasProjectCover(projectId, coverUrl);
  if (!meta) return null;

  return updateProjectMetaOnServer(projectId, meta);
}

export async function duplicateCanvasProjectWithServer(projectId: string) {
  const meta = duplicateCanvasProject(projectId);
  const document = readProjectDocument(meta.id);

  if (document) {
    await saveProjectDocumentToServer(meta.id, document, meta);
  }

  return meta;
}

export async function deleteCanvasProjectFromServer(projectId: string) {
  if (canUseDesktopProjectStorage()) {
    await deleteDesktopCanvasProject(projectId);
    deleteCanvasProject(projectId);
    return;
  }

  const response = await fetch(`/api/canvas-projects/${encodeProjectId(projectId)}`, {
    method: "DELETE",
  });
  await readProjectApiJson(response);
  deleteCanvasProject(projectId);
}

export async function migrateLocalCanvasProjectsToServer(serverProjects: CanvasProjectMeta[]) {
  const serverProjectIds = new Set(serverProjects.map((project) => project.id));
  const localProjects = readCanvasProjects();
  let migratedCount = 0;
  let failedCount = 0;

  for (const localProject of localProjects) {
    if (serverProjectIds.has(localProject.id)) continue;

    const document = readProjectDocument(localProject.id);
    if (!document) continue;

    try {
      const savedProject = await saveProjectDocumentToServer(localProject.id, document, localProject);
      serverProjectIds.add(savedProject.id);
      migratedCount += 1;
    } catch (error) {
      failedCount += 1;
      console.warn("[canvas-projects] failed to migrate local project", {
        projectId: localProject.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const nextServerProjects = await readCanvasProjectsFromServer();
  const mergedProjects = normalizeProjectMetas([
    ...nextServerProjects,
    ...localProjects.filter((project) => !serverProjectIds.has(project.id)),
  ]);

  return {
    projects: mergedProjects,
    migratedCount,
    failedCount,
  };
}
