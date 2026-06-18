import { normalizeWorkflowDocument } from "./workflow-data";
import type { WorkflowDocument } from "./workflow-types";
import type { CanvasProjectMeta } from "./project-storage";
import type { AgentMessage } from "./agent/agent-types";
import type { ProjectAgentChatState } from "@/lib/workflow-agent/agent-chat-sessions";

type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

type StoredDesktopProjectPayload = {
  meta?: Partial<CanvasProjectMeta>;
  document?: unknown;
  filePath?: string;
};

type DesktopProjectListPayload = {
  dataDir?: string;
  projects?: unknown[];
};

type DesktopProjectWriteInput = {
  projectId: string;
  document: WorkflowDocument;
  meta?: Partial<CanvasProjectMeta>;
};

type DesktopProjectAgentChatPayload = {
  agentChat?: unknown;
  filePath?: string;
};

type DesktopProjectAgentChatWriteInput =
  | Pick<ProjectAgentChatState, "activeSessionId" | "sessions">
  | { messages: AgentMessage[] };

export type StoredDesktopProject = {
  meta: CanvasProjectMeta;
  document: WorkflowDocument;
};

function getNowIso() {
  return new Date().toISOString();
}

function normalizeProjectName(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "未命名项目";
}

function normalizeProjectMeta(
  value: unknown,
  document: WorkflowDocument | null,
  fallbackProjectId?: string
): CanvasProjectMeta | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<CanvasProjectMeta>;
  const id = typeof candidate.id === "string" && candidate.id.trim() ? candidate.id : fallbackProjectId;
  if (!id) return null;

  const now = getNowIso();
  const updatedAt = typeof candidate.updatedAt === "string" ? candidate.updatedAt : (document?.updatedAt ?? now);
  const meta: CanvasProjectMeta = {
    id,
    name: normalizeProjectName(candidate.name ?? document?.name),
    createdAt: typeof candidate.createdAt === "string" ? candidate.createdAt : updatedAt,
    updatedAt,
  };

  if (typeof candidate.coverUrl === "string" && candidate.coverUrl) {
    meta.coverUrl = candidate.coverUrl;
  }

  return meta;
}

function normalizeProjectMetas(value: unknown[]) {
  return value
    .map((project) => normalizeProjectMeta(project, null))
    .filter((project): project is CanvasProjectMeta => Boolean(project))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

function normalizeStoredDesktopProject(value: unknown, fallbackProjectId?: string): StoredDesktopProject | null {
  if (!value || typeof value !== "object") return null;

  const payload = value as StoredDesktopProjectPayload;
  const document = normalizeWorkflowDocument(payload.document);
  if (!document) return null;

  const meta = normalizeProjectMeta(payload.meta, document, fallbackProjectId ?? document.id);
  if (!meta) return null;

  return {
    meta,
    document: {
      ...document,
      id: meta.id,
      name: meta.name,
      updatedAt: meta.updatedAt,
    },
  };
}

export function canUseDesktopProjectStorage() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function getTauriInvoke(): Promise<TauriInvoke> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke;
}

export async function readDesktopCanvasProjects() {
  const invoke = await getTauriInvoke();
  const payload = await invoke<DesktopProjectListPayload>("list_desktop_projects");
  return normalizeProjectMetas(Array.isArray(payload.projects) ? payload.projects : []);
}

export async function readDesktopCanvasProject(projectId: string) {
  const invoke = await getTauriInvoke();
  const payload = await invoke<StoredDesktopProjectPayload | null>("read_desktop_project", { projectId });
  return normalizeStoredDesktopProject(payload, projectId);
}

export async function writeDesktopCanvasProject({ projectId, document, meta }: DesktopProjectWriteInput) {
  const invoke = await getTauriInvoke();
  const payload = await invoke<StoredDesktopProjectPayload>("write_desktop_project", {
    input: {
      projectId,
      document,
      meta,
    },
  });
  const storedProject = normalizeStoredDesktopProject(payload, projectId);
  if (!storedProject) {
    throw new Error("Desktop project save response is missing a valid project document.");
  }

  return storedProject;
}

export async function deleteDesktopCanvasProject(projectId: string) {
  const invoke = await getTauriInvoke();
  await invoke<DesktopProjectListPayload>("delete_desktop_project", { projectId });
}

export async function readDesktopProjectAgentChat(projectId: string) {
  const invoke = await getTauriInvoke();
  const payload = await invoke<DesktopProjectAgentChatPayload>("read_desktop_project_agent_chat", { projectId });
  return payload.agentChat;
}

export async function writeDesktopProjectAgentChat(projectId: string, agentChat: DesktopProjectAgentChatWriteInput) {
  const invoke = await getTauriInvoke();
  const payload = await invoke<DesktopProjectAgentChatPayload>("write_desktop_project_agent_chat", {
    input: {
      projectId,
      agentChat,
    },
  });
  return payload.agentChat;
}

export async function deleteDesktopProjectAgentChat(projectId: string) {
  const invoke = await getTauriInvoke();
  await invoke<DesktopProjectListPayload>("delete_desktop_project_agent_chat", { projectId });
}
