import type { AgentMessage } from "./agent-types";
import type { AgentActiveTaskContext, AgentTaskCheckpoint } from "./agent-task-context";

export type AgentChatSession = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AgentMessage[];
  activeTaskContext?: AgentActiveTaskContext;
  taskCheckpoint?: AgentTaskCheckpoint;
};

export type ProjectAgentChatState = {
  version: 2;
  projectId: string;
  updatedAt: string;
  activeSessionId: string;
  sessions: AgentChatSession[];
  messages: AgentMessage[];
};

function getNowIso() {
  return new Date().toISOString();
}

export function createAgentChatSessionId() {
  const randomId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `agent_session_${Date.now()}_${randomId}`;
}

export function deriveAgentChatSessionTitle(messages: AgentMessage[], fallback = "新会话") {
  const sourceMessage =
    messages.find((message) => message.role === "user" && message.content.trim()) ??
    messages.find((message) => message.content.trim());
  const rawTitle = sourceMessage?.content.replace(/\s+/g, " ").trim() ?? "";
  if (!rawTitle) return fallback;
  return rawTitle.length > 24 ? `${rawTitle.slice(0, 24)}...` : rawTitle;
}

export function createEmptyAgentChatSession(now = getNowIso()): AgentChatSession {
  return {
    id: createAgentChatSessionId(),
    title: "新会话",
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}
