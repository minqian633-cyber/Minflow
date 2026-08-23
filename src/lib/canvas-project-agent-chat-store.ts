import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertSafeCanvasProjectId, getCanvasProjectStoreDir } from "./canvas-project-store";
import type {
  AgentImageGenerationSettings,
  AgentMessage,
  AgentMessageAttachment,
  AgentMessageRole,
  VisualBriefTaskIntent,
  VisualBriefTaskRef,
  VisualBriefTaskStatus,
} from "./workflow-agent/agent-types";
import {
  createEmptyAgentChatSession,
  createAgentChatSessionId,
  deriveAgentChatSessionTitle,
  type AgentChatSession,
} from "./workflow-agent/agent-chat-sessions";
import { sanitizeAgentBrainTurnMemory } from "./workflow-agent/agent-brain-turn-memory";
import {
  parseAgentActiveTaskContext,
  parseAgentContextDecision,
  parseAgentTaskCheckpoint,
} from "./workflow-agent/agent-task-context";

export type CanvasProjectAgentChatFile = {
  version: 2;
  projectId: string;
  updatedAt: string;
  activeSessionId: string;
  sessions: AgentChatSession[];
  messages: AgentMessage[];
};

const MAX_AGENT_CHAT_MESSAGES = 200;
const MAX_AGENT_CHAT_SESSIONS = 50;
const MAX_AGENT_CHAT_MESSAGE_CONTENT_LENGTH = 12_000;
const MAX_AGENT_CHAT_SESSION_TITLE_LENGTH = 80;
const MAX_AGENT_CHAT_ATTACHMENT_LABEL_LENGTH = 240;
const MAX_AGENT_CHAT_ATTACHMENT_URL_LENGTH = 2_000;
const MAX_VISUAL_BRIEF_TASK_REFS_PER_MESSAGE = 4;
const MAX_VISUAL_BRIEF_TASK_REF_NODE_IDS = 16;
const FILE_REPLACE_RETRY_DELAYS_MS = [25, 75, 150, 300, 600];
const chatWriteQueues = new Map<string, Promise<CanvasProjectAgentChatFile>>();
const supportedRoles = new Set<AgentMessageRole>(["user", "assistant", "system"]);
const supportedVisualBriefTaskIntents = new Set<VisualBriefTaskIntent>([
  "visual_brief_generate",
  "visual_brief_correction",
  "visual_brief_continuation",
]);
const supportedVisualBriefTaskStatuses = new Set<VisualBriefTaskStatus>([
  "scheduled",
  "running",
  "completed",
  "failed",
]);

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
  const nodeId = sanitizeText(candidate.nodeId, 240);
  const artifactId = sanitizeText(candidate.artifactId, 240);
  const placeholderId = sanitizeText(candidate.placeholderId, 240);
  const status =
    candidate.status === "generating" ||
    candidate.status === "completed" ||
    candidate.status === "failed" ||
    candidate.status === "cancelled"
      ? candidate.status
      : undefined;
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
    ...(artifactId ? { artifactId } : {}),
    ...(nodeId ? { nodeId } : {}),
    ...(status ? { status } : {}),
    ...(placeholderId ? { placeholderId } : {}),
  };
}

function sanitizeImageGenerationSettings(value: unknown): AgentImageGenerationSettings | undefined {
  if (!value || typeof value !== "object") return undefined;

  const candidate = value as Partial<AgentImageGenerationSettings>;
  const settings: AgentImageGenerationSettings = {};
  const model = sanitizeText(candidate.model, 120);
  const aspectRatio = sanitizeText(candidate.aspectRatio, 20);
  if (model) settings.model = model;
  if (aspectRatio) settings.aspectRatio = aspectRatio;
  if (candidate.quality === "low" || candidate.quality === "medium" || candidate.quality === "high") {
    settings.quality = candidate.quality;
  }
  if (candidate.resolution === "1k" || candidate.resolution === "2k" || candidate.resolution === "4k") {
    settings.resolution = candidate.resolution;
  }
  if (candidate.multiplier === "1x" || candidate.multiplier === "2x" || candidate.multiplier === "4x" || candidate.multiplier === "8x") {
    settings.multiplier = candidate.multiplier;
  }

  return Object.keys(settings).length > 0 ? settings : undefined;
}

function sanitizeNodeIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => sanitizeText(item, 240))
    .filter(Boolean)
    .filter((item, index, list) => list.indexOf(item) === index)
    .slice(0, MAX_VISUAL_BRIEF_TASK_REF_NODE_IDS);
}

function sanitizeVisualBriefTaskRef(value: unknown): VisualBriefTaskRef | null {
  if (!value || typeof value !== "object") return null;

  const candidate = value as Partial<VisualBriefTaskRef>;
  const taskId = sanitizeText(candidate.taskId, 240);
  const userMessageId = sanitizeText(candidate.userMessageId, 240);
  const originalUserMessage = sanitizeText(candidate.originalUserMessage, MAX_AGENT_CHAT_MESSAGE_CONTENT_LENGTH);
  const intent = supportedVisualBriefTaskIntents.has(candidate.intent as VisualBriefTaskIntent)
    ? (candidate.intent as VisualBriefTaskIntent)
    : null;
  const status = supportedVisualBriefTaskStatuses.has(candidate.status as VisualBriefTaskStatus)
    ? (candidate.status as VisualBriefTaskStatus)
    : null;
  const createdAt =
    typeof candidate.createdAt === "string" && !Number.isNaN(new Date(candidate.createdAt).getTime())
      ? candidate.createdAt
      : getNowIso();
  if (!taskId || !userMessageId || !intent || !status || !originalUserMessage) return null;

  const runId = sanitizeText(candidate.runId, 240);
  const assistantMessageId = sanitizeText(candidate.assistantMessageId, 240);
  const finalImagePrompt = sanitizeText(candidate.finalImagePrompt, MAX_AGENT_CHAT_MESSAGE_CONTENT_LENGTH);
  const primaryGeneratedNodeId = sanitizeText(candidate.primaryGeneratedNodeId, 240);
  const baseTaskId = sanitizeText(candidate.baseTaskId, 240);
  const correctionOfNodeId = sanitizeText(candidate.correctionOfNodeId, 240);
  const updatedAt =
    typeof candidate.updatedAt === "string" && !Number.isNaN(new Date(candidate.updatedAt).getTime())
      ? candidate.updatedAt
      : undefined;
  const imageGenerationSettings = sanitizeImageGenerationSettings(candidate.imageGenerationSettings);

  return {
    taskId,
    ...(runId ? { runId } : {}),
    userMessageId,
    ...(assistantMessageId ? { assistantMessageId } : {}),
    intent,
    status,
    originalUserMessage,
    ...(finalImagePrompt ? { finalImagePrompt } : {}),
    sourceReferenceNodeIds: sanitizeNodeIdList(candidate.sourceReferenceNodeIds),
    generatedNodeIds: sanitizeNodeIdList(candidate.generatedNodeIds),
    ...(primaryGeneratedNodeId ? { primaryGeneratedNodeId } : {}),
    ...(baseTaskId ? { baseTaskId } : {}),
    ...(correctionOfNodeId ? { correctionOfNodeId } : {}),
    ...(imageGenerationSettings ? { imageGenerationSettings } : {}),
    createdAt,
    ...(updatedAt ? { updatedAt } : {}),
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
  const visualBriefTaskRefs = Array.isArray(candidate.visualBriefTaskRefs)
    ? candidate.visualBriefTaskRefs
        .map(sanitizeVisualBriefTaskRef)
        .filter((taskRef): taskRef is VisualBriefTaskRef => Boolean(taskRef))
        .slice(-MAX_VISUAL_BRIEF_TASK_REFS_PER_MESSAGE)
    : [];
  const brainTurn = sanitizeAgentBrainTurnMemory(candidate.brainTurn);
  const contextDecision = parseAgentContextDecision(candidate.contextDecision);
  const taskCheckpoint = parseAgentTaskCheckpoint(candidate.taskCheckpoint);

  return {
    id,
    role,
    content,
    createdAt,
    ...(runId ? { runId } : {}),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(visualBriefTaskRefs.length > 0 ? { visualBriefTaskRefs } : {}),
    ...(brainTurn ? { brainTurn } : {}),
    ...(contextDecision ? { contextDecision } : {}),
    ...(taskCheckpoint ? { taskCheckpoint } : {}),
  };
}

export function sanitizeCanvasProjectAgentMessages(value: unknown): AgentMessage[] {
  if (!Array.isArray(value)) return [];

  return value
    .map(sanitizeMessage)
    .filter((message): message is AgentMessage => Boolean(message))
    .slice(-MAX_AGENT_CHAT_MESSAGES);
}

function sanitizeDate(value: unknown, fallback = getNowIso()) {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime()) ? value : fallback;
}

function sanitizeAgentChatSession(value: unknown, index: number): AgentChatSession | null {
  if (!value || typeof value !== "object") return null;

  const candidate = value as Partial<AgentChatSession>;
  const now = getNowIso();
  const id = sanitizeText(candidate.id, 240) || createAgentChatSessionId();
  const messages = sanitizeCanvasProjectAgentMessages(candidate.messages);
  const title =
    sanitizeText(candidate.title, MAX_AGENT_CHAT_SESSION_TITLE_LENGTH) ||
    deriveAgentChatSessionTitle(messages, index === 0 ? "新会话" : `会话 ${index + 1}`);
  const createdAt = sanitizeDate(candidate.createdAt, now);
  const updatedAt = sanitizeDate(candidate.updatedAt, createdAt);
  const activeTaskContext = parseAgentActiveTaskContext(candidate.activeTaskContext);
  const taskCheckpoint = parseAgentTaskCheckpoint(candidate.taskCheckpoint);

  return {
    id,
    title,
    createdAt,
    updatedAt,
    messages,
    ...(activeTaskContext ? { activeTaskContext } : {}),
    ...(taskCheckpoint ? { taskCheckpoint } : {}),
  };
}

export function sanitizeCanvasProjectAgentChatSessions(value: unknown): AgentChatSession[] {
  if (!Array.isArray(value)) return [];

  const seenSessionIds = new Set<string>();
  return value
    .map(sanitizeAgentChatSession)
    .filter((session): session is AgentChatSession => Boolean(session))
    .filter((session) => {
      if (seenSessionIds.has(session.id)) return false;
      seenSessionIds.add(session.id);
      return true;
    })
    .slice(-MAX_AGENT_CHAT_SESSIONS);
}

type CanvasProjectAgentChatWriteInput =
  | AgentMessage[]
  | Partial<Pick<CanvasProjectAgentChatFile, "activeSessionId" | "sessions" | "messages" | "updatedAt">>;

function buildLegacyAgentChatSession(messages: AgentMessage[]): AgentChatSession {
  const now = getNowIso();
  return {
    ...createEmptyAgentChatSession(now),
    title: deriveAgentChatSessionTitle(messages, "历史会话"),
    updatedAt: now,
    messages,
  };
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

export function normalizeAgentChatFile(projectId: string, value: unknown): CanvasProjectAgentChatFile {
  const candidate = value && typeof value === "object" ? (value as Partial<CanvasProjectAgentChatFile>) : {};
  const updatedAt =
    typeof candidate.updatedAt === "string" && !Number.isNaN(new Date(candidate.updatedAt).getTime())
      ? candidate.updatedAt
      : getNowIso();
  const legacyMessages = sanitizeCanvasProjectAgentMessages(candidate.messages);
  const sanitizedSessions = sanitizeCanvasProjectAgentChatSessions(candidate.sessions);
  const sessions =
    sanitizedSessions.length > 0
      ? sanitizedSessions
      : legacyMessages.length > 0
        ? [buildLegacyAgentChatSession(legacyMessages)]
        : [createEmptyAgentChatSession(updatedAt)];
  const requestedActiveSessionId = sanitizeText(candidate.activeSessionId, 240);
  const activeSession =
    sessions.find((session) => session.id === requestedActiveSessionId) ??
    sessions.find((session) => session.messages.length > 0) ??
    sessions[0];

  return {
    version: 2,
    projectId,
    updatedAt,
    activeSessionId: activeSession.id,
    sessions,
    messages: activeSession.messages,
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
  input: CanvasProjectAgentChatWriteInput
): Promise<CanvasProjectAgentChatFile> {
  const chatPath = buildAgentChatFilePath(projectId);
  await ensureProjectStoreDir(chatPath.storeDir);
  const agentChat = normalizeAgentChatFile(chatPath.projectId, {
    ...(Array.isArray(input) ? { messages: input } : input),
    updatedAt: getNowIso(),
  });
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
  input: CanvasProjectAgentChatWriteInput
): Promise<CanvasProjectAgentChatFile> {
  const safeProjectId = assertSafeCanvasProjectId(projectId);
  const previousWrite = chatWriteQueues.get(safeProjectId) ?? Promise.resolve(null);
  const nextWrite = previousWrite.catch(() => null).then(() => writeCanvasProjectAgentChatFileNow(safeProjectId, input));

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
