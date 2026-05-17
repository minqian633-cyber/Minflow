import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertSafeCanvasProjectId, getCanvasProjectStoreDir } from "./canvas-project-store";
import type { AgentMessage, AgentMessageAttachment, AgentMessageRole } from "./workflow-agent/agent-types";

export type CanvasProjectAgentChatFile = {
  version: 1;
  projectId: string;
  updatedAt: string;
  messages: AgentMessage[];
};

const MAX_AGENT_CHAT_MESSAGES = 200;
const MAX_AGENT_CHAT_MESSAGE_CONTENT_LENGTH = 12_000;
const MAX_AGENT_CHAT_ATTACHMENT_LABEL_LENGTH = 240;
const MAX_AGENT_CHAT_ATTACHMENT_URL_LENGTH = 2_000;
const FILE_REPLACE_RETRY_DELAYS_MS = [25, 75, 150, 300, 600];
const chatWriteQueues = new Map<string, Promise<CanvasProjectAgentChatFile>>();
const supportedRoles = new Set<AgentMessageRole>(["user", "assistant", "system"]);

function getNowIso() {
  return new Date().toISOString();
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function truncateText(value: string, limit: number) {
  return value.length > limit ? value.slice(0, limit) : value;
}

function sanitizeText(value: unknown, limit: number) {
  if (typeof value !== "string") return "";

  const redacted = value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[data-url-redacted]")
    .replace(/\b[A-Za-z0-9+/]{160,}={0,2}\b/g, "[base64-redacted]")
    .replace(/(authorization|api[-_ ]?key|token)\s*[:=]\s*['"]?[^'"\s]+/gi, "$1=[redacted]")
    .trim();

  return truncateText(redacted, limit);
}

function sanitizeAttachment(value: unknown): AgentMessageAttachment | null {
  if (!value || typeof value !== "object") return null;

  const candidate = value as Partial<AgentMessageAttachment>;
  const type = candidate.type === "skill" || candidate.type === "image" ? candidate.type : null;
  const id = sanitizeText(candidate.id, 240);
  const label = sanitizeText(candidate.label, MAX_AGENT_CHAT_ATTACHMENT_LABEL_LENGTH);
  if (!type || !id || !label) return null;

  const rawImageUrl = typeof candidate.imageUrl === "string" ? candidate.imageUrl.trim() : "";
  const imageUrl =
    rawImageUrl &&
    rawImageUrl.length <= MAX_AGENT_CHAT_ATTACHMENT_URL_LENGTH &&
    !rawImageUrl.toLowerCase().startsWith("blob:") &&
    !rawImageUrl.toLowerCase().startsWith("data:image/")
      ? rawImageUrl
      : undefined;

  return {
    id,
    type,
    label,
    ...(imageUrl ? { imageUrl } : {}),
  };
}

function sanitizeMessage(value: unknown, index: number): AgentMessage | null {
  if (!value || typeof value !== "object") return null;

  const candidate = value as Partial<AgentMessage>;
  const role = supportedRoles.has(candidate.role as AgentMessageRole) ? (candidate.role as AgentMessageRole) : null;
  if (!role) return null;

  const id = sanitizeText(candidate.id, 240) || `agent_message_${index}`;
  const content = sanitizeText(candidate.content, MAX_AGENT_CHAT_MESSAGE_CONTENT_LENGTH);
  const createdAt =
    typeof candidate.createdAt === "string" && !Number.isNaN(new Date(candidate.createdAt).getTime())
      ? candidate.createdAt
      : getNowIso();
  const runId = sanitizeText(candidate.runId, 240);
  const attachments = Array.isArray(candidate.attachments)
    ? candidate.attachments.map(sanitizeAttachment).filter((attachment): attachment is AgentMessageAttachment => Boolean(attachment))
    : [];

  return {
    id,
    role,
    content,
    createdAt,
    ...(runId ? { runId } : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
  };
}

export function sanitizeCanvasProjectAgentMessages(value: unknown): AgentMessage[] {
  if (!Array.isArray(value)) return [];

  return value
    .map(sanitizeMessage)
    .filter((message): message is AgentMessage => Boolean(message))
    .slice(-MAX_AGENT_CHAT_MESSAGES);
}

function isRetriableFileReplaceError(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EPERM" || code === "EACCES" || code === "EBUSY";
}

async function renameAgentChatFileWithRetry(sourcePath: string, targetPath: string) {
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

function buildAgentChatFilePath(projectId: string) {
  const safeProjectId = assertSafeCanvasProjectId(projectId);
  const storeDir = path.resolve(getCanvasProjectStoreDir());
  const filePath = path.resolve(storeDir, `${safeProjectId}.agent-chat.json`);

  if (!filePath.startsWith(`${storeDir}${path.sep}`)) {
    throw new Error("Invalid canvas project agent chat path.");
  }

  return { projectId: safeProjectId, storeDir, filePath };
}

async function ensureProjectStoreDir(storeDir: string) {
  await mkdir(storeDir, { recursive: true });
}

function normalizeAgentChatFile(projectId: string, value: unknown): CanvasProjectAgentChatFile {
  const candidate = value && typeof value === "object" ? (value as Partial<CanvasProjectAgentChatFile>) : {};
  const updatedAt =
    typeof candidate.updatedAt === "string" && !Number.isNaN(new Date(candidate.updatedAt).getTime())
      ? candidate.updatedAt
      : getNowIso();

  return {
    version: 1,
    projectId,
    updatedAt,
    messages: sanitizeCanvasProjectAgentMessages(candidate.messages),
  };
}

export async function readCanvasProjectAgentChatFile(projectId: string): Promise<CanvasProjectAgentChatFile | null> {
  const chatPath = buildAgentChatFilePath(projectId);

  try {
    const raw = await readFile(chatPath.filePath, "utf8");
    return normalizeAgentChatFile(chatPath.projectId, JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeCanvasProjectAgentChatFileNow(
  projectId: string,
  messages: AgentMessage[]
): Promise<CanvasProjectAgentChatFile> {
  const chatPath = buildAgentChatFilePath(projectId);
  await ensureProjectStoreDir(chatPath.storeDir);

  const agentChat: CanvasProjectAgentChatFile = {
    version: 1,
    projectId: chatPath.projectId,
    updatedAt: getNowIso(),
    messages: sanitizeCanvasProjectAgentMessages(messages),
  };
  const tempFilePath = path.join(
    chatPath.storeDir,
    `${chatPath.projectId}.agent-chat.${process.pid}.${Date.now()}.tmp`
  );

  await writeFile(tempFilePath, `${JSON.stringify(agentChat, null, 2)}\n`, "utf8");
  await renameAgentChatFileWithRetry(tempFilePath, chatPath.filePath);

  return agentChat;
}

export async function writeCanvasProjectAgentChatFile(
  projectId: string,
  messages: AgentMessage[]
): Promise<CanvasProjectAgentChatFile> {
  const safeProjectId = assertSafeCanvasProjectId(projectId);
  const previousWrite = chatWriteQueues.get(safeProjectId) ?? Promise.resolve(null);
  const nextWrite = previousWrite.catch(() => null).then(() => writeCanvasProjectAgentChatFileNow(safeProjectId, messages));

  chatWriteQueues.set(safeProjectId, nextWrite);

  try {
    return await nextWrite;
  } finally {
    if (chatWriteQueues.get(safeProjectId) === nextWrite) {
      chatWriteQueues.delete(safeProjectId);
    }
  }
}

export async function deleteCanvasProjectAgentChatFile(projectId: string) {
  const chatPath = buildAgentChatFilePath(projectId);
  await rm(chatPath.filePath, { force: true });
}
