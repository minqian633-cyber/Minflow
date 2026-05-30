import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertSafeCanvasProjectId, getCanvasProjectStoreDir } from "@/lib/canvas-project-store";
import type { AgentMessage } from "@/lib/workflow-agent/agent-types";
import {
  createEmptyAgentChatSession,
  deriveAgentChatSessionTitle,
  type AgentChatSession,
} from "@/lib/workflow-agent/agent-chat-sessions";
import type { CodexSidecarConnectionMode } from "./codex-settings-types";

export type CodexSidecarChatSession = AgentChatSession & {
  threadId?: string;
  threadIds?: Partial<Record<CodexSidecarConnectionMode, string>>;
};

export type CodexSidecarChatFile = {
  version: 1;
  projectId: string;
  updatedAt: string;
  activeSessionId: string;
  sessions: CodexSidecarChatSession[];
  messages: AgentMessage[];
};

const MAX_MESSAGES = 200;
const MAX_SESSIONS = 50;
const MAX_TEXT_LENGTH = 12_000;
const FILE_REPLACE_RETRY_DELAYS_MS = [25, 75, 150, 300, 600];
const writeQueues = new Map<string, Promise<CodexSidecarChatFile>>();

function nowIso() {
  return new Date().toISOString();
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeText(value: unknown, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[data-url-redacted]")
    .replace(/\b[A-Za-z0-9+/]{160,}={0,2}\b/g, "[base64-redacted]")
    .replace(/(authorization|api[-_ ]?key|token)\s*[:=]\s*['"]?[^'"\s]+/gi, "$1=[redacted]")
    .slice(0, MAX_TEXT_LENGTH)
    .trim();
}

function sanitizeDate(value: unknown, fallback = nowIso()) {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime()) ? value : fallback;
}

function sanitizeMessage(value: unknown, index: number): AgentMessage | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<AgentMessage>;
  const role = candidate.role === "user" || candidate.role === "assistant" || candidate.role === "system" ? candidate.role : null;
  if (!role) return null;
  const id = sanitizeText(candidate.id, `codex_message_${index}`);
  const content = sanitizeText(candidate.content);
  const createdAt = sanitizeDate(candidate.createdAt);
  const attachments = Array.isArray(candidate.attachments)
    ? candidate.attachments
        .map((attachment) => {
          if (!attachment || typeof attachment !== "object") return null;
          const item = attachment as NonNullable<AgentMessage["attachments"]>[number];
          const type = item.type === "skill" || item.type === "image" ? item.type : null;
          const attachmentId = sanitizeText(item.id, "");
          const label = sanitizeText(item.label, "");
          if (!type || !attachmentId || !label) return null;
          const imageUrl = sanitizeText(item.imageUrl, "");
          const artifactId = sanitizeText(item.artifactId, "");
          const nodeId = sanitizeText(item.nodeId, "");
          const status =
            item.status === "generating" || item.status === "completed" || item.status === "failed"
              ? item.status
              : undefined;
          const placeholderId = sanitizeText(item.placeholderId, "");
          return {
            id: attachmentId,
            type,
            label,
            ...(imageUrl && !imageUrl.startsWith("blob:") && !imageUrl.startsWith("data:image/") ? { imageUrl } : {}),
            ...(artifactId ? { artifactId } : {}),
            ...(nodeId ? { nodeId } : {}),
            ...(status ? { status } : {}),
            ...(placeholderId ? { placeholderId } : {}),
          };
        })
        .filter((attachment): attachment is NonNullable<AgentMessage["attachments"]>[number] => Boolean(attachment))
    : [];

  return {
    id,
    role,
    content,
    createdAt,
    ...(attachments.length > 0 ? { attachments } : {}),
  };
}

function sanitizeMessages(value: unknown): AgentMessage[] {
  if (!Array.isArray(value)) return [];
  return value.map(sanitizeMessage).filter((message): message is AgentMessage => Boolean(message)).slice(-MAX_MESSAGES);
}

function createEmptyCodexSession(): CodexSidecarChatSession {
  return createEmptyAgentChatSession();
}

function sanitizeSession(value: unknown, index: number): CodexSidecarChatSession | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<CodexSidecarChatSession>;
  const fallback = createEmptyCodexSession();
  const messages = sanitizeMessages(candidate.messages);
  const title = sanitizeText(candidate.title, "") || deriveAgentChatSessionTitle(messages, index === 0 ? "New session" : `Session ${index + 1}`);
  const threadId = sanitizeText(candidate.threadId, "");
  const threadIdsSource = candidate.threadIds && typeof candidate.threadIds === "object" ? candidate.threadIds : {};
  const threadIds: Partial<Record<CodexSidecarConnectionMode, string>> = {
    ...(sanitizeText(threadIdsSource.default, "") ? { default: sanitizeText(threadIdsSource.default, "") } : {}),
    ...(sanitizeText(threadIdsSource.independent, "") ? { independent: sanitizeText(threadIdsSource.independent, "") } : {}),
  };
  const createdAt = sanitizeDate(candidate.createdAt, fallback.createdAt);

  return {
    id: sanitizeText(candidate.id, fallback.id),
    title,
    createdAt,
    updatedAt: sanitizeDate(candidate.updatedAt, createdAt),
    messages,
    ...(threadId ? { threadId } : {}),
    ...(Object.keys(threadIds).length > 0 ? { threadIds } : {}),
  };
}

export function normalizeCodexSidecarChatFile(projectId: string, value: unknown): CodexSidecarChatFile {
  const safeProjectId = assertSafeCanvasProjectId(projectId);
  const candidate = value && typeof value === "object" ? (value as Partial<CodexSidecarChatFile>) : {};
  const sessions = Array.isArray(candidate.sessions)
    ? candidate.sessions.map(sanitizeSession).filter((session): session is CodexSidecarChatSession => Boolean(session)).slice(-MAX_SESSIONS)
    : [];
  const nextSessions = sessions.length > 0 ? sessions : [createEmptyCodexSession()];
  const activeSession =
    nextSessions.find((session) => session.id === candidate.activeSessionId) ??
    nextSessions.find((session) => session.messages.length > 0) ??
    nextSessions[0];

  return {
    version: 1,
    projectId: safeProjectId,
    updatedAt: sanitizeDate(candidate.updatedAt),
    activeSessionId: activeSession.id,
    sessions: nextSessions,
    messages: activeSession.messages,
  };
}

function buildFilePath(projectId: string) {
  const safeProjectId = assertSafeCanvasProjectId(projectId);
  const storeDir = path.resolve(getCanvasProjectStoreDir());
  const filePath = path.resolve(storeDir, `${safeProjectId}.codex-agent-chat.json`);
  if (!filePath.startsWith(`${storeDir}${path.sep}`)) {
    throw new Error("Invalid Codex chat path.");
  }
  return { projectId: safeProjectId, storeDir, filePath };
}

async function renameWithRetry(sourcePath: string, targetPath: string) {
  for (let attempt = 0; attempt <= FILE_REPLACE_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await rename(sourcePath, targetPath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code !== "EPERM" && code !== "EACCES" && code !== "EBUSY") || attempt === FILE_REPLACE_RETRY_DELAYS_MS.length) {
        throw error;
      }
      await wait(FILE_REPLACE_RETRY_DELAYS_MS[attempt]);
    }
  }
}

export async function readCodexSidecarChatFile(projectId: string): Promise<CodexSidecarChatFile | null> {
  const target = buildFilePath(projectId);
  try {
    const raw = await readFile(target.filePath, "utf8");
    return normalizeCodexSidecarChatFile(target.projectId, JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeNow(projectId: string, value: unknown): Promise<CodexSidecarChatFile> {
  const target = buildFilePath(projectId);
  await mkdir(target.storeDir, { recursive: true });
  const chat = normalizeCodexSidecarChatFile(target.projectId, { ...(value && typeof value === "object" ? value : {}), updatedAt: nowIso() });
  const tempPath = path.join(target.storeDir, `${target.projectId}.codex-agent-chat.${process.pid}.${Date.now()}.tmp`);
  await writeFile(tempPath, `${JSON.stringify(chat, null, 2)}\n`, "utf8");
  await renameWithRetry(tempPath, target.filePath);
  return chat;
}

export function writeCodexSidecarChatFile(projectId: string, value: unknown): Promise<CodexSidecarChatFile> {
  const safeProjectId = assertSafeCanvasProjectId(projectId);
  const previousWrite = writeQueues.get(safeProjectId) ?? Promise.resolve(null);
  const nextWrite = previousWrite.catch(() => null).then(() => writeNow(safeProjectId, value));
  writeQueues.set(safeProjectId, nextWrite);
  return nextWrite;
}

export async function deleteCodexSidecarChatFile(projectId: string) {
  const target = buildFilePath(projectId);
  await rm(target.filePath, { force: true });
}
