import type { AgentRunHistoryEntry, AgentRunStepStatus } from "./agent-types";

const STORAGE_VERSION = "minai.workflow.agent.runHistory.v1";
const MAX_STORED_AGENT_RUN_HISTORY = 20;
const USER_MESSAGE_LIMIT = 300;
const SUMMARY_LIMIT = 500;
const SHORT_TEXT_LIMIT = 180;

const RUN_STATUSES = new Set<AgentRunHistoryEntry["status"]>([
  "queued",
  "running",
  "completed",
  "failed",
  "partially_failed",
  "requires_confirmation",
  "undone",
]);

const STEP_STATUSES = new Set<AgentRunStepStatus>(["pending", "running", "completed", "failed", "skipped"]);

type StoredAgentRunHistoryPayload = {
  version: typeof STORAGE_VERSION;
  items: AgentRunHistoryEntry[];
};

function getStorageKey(workflowId?: string) {
  const scope = workflowId?.trim() ? encodeURIComponent(workflowId.trim()) : "global";
  return `${STORAGE_VERSION}:${scope}`;
}

function getLocalStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function sanitizeText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  const redacted = value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=._:-]+/gi, "[data-url-redacted]")
    .replace(/\b[A-Za-z0-9+/]{160,}={0,2}\b/g, "[base64-redacted]")
    .replace(/(https?:\/\/[^\s?#]+)\?[\S]+/gi, "$1?...")
    .replace(/(authorization|api[-_ ]?key|token)\s*[:=]\s*['"]?[^'"\s]+/gi, "$1=[redacted]")
    .trim();

  if (redacted.length <= maxLength) return redacted;
  return `${redacted.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function sanitizeNonNegativeInteger(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function sanitizeStatus(value: unknown): AgentRunHistoryEntry["status"] {
  return RUN_STATUSES.has(value as AgentRunHistoryEntry["status"])
    ? (value as AgentRunHistoryEntry["status"])
    : "completed";
}

function sanitizeStepStatus(value: unknown): AgentRunStepStatus {
  return STEP_STATUSES.has(value as AgentRunStepStatus) ? (value as AgentRunStepStatus) : "pending";
}

function sanitizeCreatedAt(value: unknown) {
  if (typeof value === "string") {
    const timestamp = new Date(value);
    if (!Number.isNaN(timestamp.getTime())) return timestamp.toISOString();
  }
  return new Date().toISOString();
}

function sanitizeStringArray(value: unknown, maxItems: number, maxLength: number) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => sanitizeText(item, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeToolStats(value: unknown): AgentRunHistoryEntry["toolStats"] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).map((item) => {
    const candidate = item && typeof item === "object" ? (item as Partial<AgentRunHistoryEntry["toolStats"][number]>) : {};
    return {
      toolName: sanitizeText(candidate.toolName, 80) || "tool_call",
      displayName: sanitizeText(candidate.displayName, 80) || "工具调用",
      total: sanitizeNonNegativeInteger(candidate.total),
      pending: sanitizeNonNegativeInteger(candidate.pending),
      running: sanitizeNonNegativeInteger(candidate.running),
      completed: sanitizeNonNegativeInteger(candidate.completed),
      failed: sanitizeNonNegativeInteger(candidate.failed),
      skipped: sanitizeNonNegativeInteger(candidate.skipped),
      retryable: candidate.retryable === true,
      failedReasons: sanitizeStringArray(candidate.failedReasons, 3, SHORT_TEXT_LIMIT),
    };
  });
}

function sanitizeToolSummaries(value: unknown): AgentRunHistoryEntry["toolSummaries"] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).map((item, index) => {
    const candidate = item && typeof item === "object" ? (item as Partial<AgentRunHistoryEntry["toolSummaries"][number]>) : {};
    return {
      id: `stored_tool_${index}`,
      toolName: sanitizeText(candidate.toolName, 80) || "tool_call",
      displayName: sanitizeText(candidate.displayName, 80) || "工具调用",
      status: sanitizeStepStatus(candidate.status),
      errorCode: sanitizeText(candidate.errorCode, 80) || undefined,
      retryable: candidate.retryable === true,
    };
  });
}

export function sanitizeAgentRunHistoryItem(item: Partial<AgentRunHistoryEntry> | unknown): AgentRunHistoryEntry {
  const candidate = item && typeof item === "object" ? (item as Partial<AgentRunHistoryEntry>) : {};
  const rawStatus = sanitizeStatus(candidate.status);
  const wasInterrupted = rawStatus === "queued" || rawStatus === "running" || rawStatus === "requires_confirmation";
  const status: AgentRunHistoryEntry["status"] = wasInterrupted ? "failed" : rawStatus;
  const isUndone = candidate.isUndone === true || status === "undone";
  const historyKind = candidate.historyKind === "explain" ? "explain" : "run";
  const originalUserMessage = sanitizeText(candidate.originalUserMessage ?? candidate.userMessage, USER_MESSAGE_LIMIT);
  const failedReasonSummary =
    sanitizeText(candidate.failedReasonSummary, SUMMARY_LIMIT) ||
    (wasInterrupted ? "页面刷新前这次执行尚未完成，已作为中断记录保留。" : undefined);

  return {
    runId: sanitizeText(candidate.runId, 120) || `stored_run_${Date.now()}`,
    historyKind,
    createdAt: sanitizeCreatedAt(candidate.createdAt),
    userMessage: sanitizeText(candidate.userMessage, USER_MESSAGE_LIMIT) || originalUserMessage || "Agent run",
    originalUserMessage: originalUserMessage || sanitizeText(candidate.userMessage, USER_MESSAGE_LIMIT) || "Agent run",
    status: isUndone ? "undone" : status,
    summary: sanitizeText(candidate.summary, SUMMARY_LIMIT),
    stepCount: sanitizeNonNegativeInteger(candidate.stepCount),
    completedStepCount: sanitizeNonNegativeInteger(candidate.completedStepCount),
    failedStepCount: sanitizeNonNegativeInteger(candidate.failedStepCount),
    createdNodeCount: sanitizeNonNegativeInteger(candidate.createdNodeCount),
    updatedNodeCount: sanitizeNonNegativeInteger(candidate.updatedNodeCount),
    toolCallCount: sanitizeNonNegativeInteger(candidate.toolCallCount),
    templateId: candidate.templateId,
    templateName: sanitizeText(candidate.templateName, 120) || undefined,
    planSource: candidate.planSource,
    canUndo: false,
    isUndone,
    failedStepIds: [],
    failedToolCalls: [],
    failedReasonSummary,
    retryable: historyKind === "run" && !isUndone && candidate.retryable === true,
    retryHint: sanitizeText(candidate.retryHint, SUMMARY_LIMIT) || undefined,
    toolSummaries: sanitizeToolSummaries(candidate.toolSummaries),
    toolStats: sanitizeToolStats(candidate.toolStats),
    steps: [],
  };
}

export function loadAgentRunHistory(workflowId?: string): AgentRunHistoryEntry[] {
  const storage = getLocalStorage();
  if (!storage) return [];

  try {
    const raw = storage.getItem(getStorageKey(workflowId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredAgentRunHistoryPayload>;
    if (parsed.version !== STORAGE_VERSION || !Array.isArray(parsed.items)) {
      return [];
    }

    return parsed.items
      .map((item) => sanitizeAgentRunHistoryItem(item))
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
      .slice(0, MAX_STORED_AGENT_RUN_HISTORY);
  } catch {
    return [];
  }
}

export function saveAgentRunHistory(items: AgentRunHistoryEntry[], workflowId?: string): void {
  const storage = getLocalStorage();
  if (!storage) return;

  try {
    const payload: StoredAgentRunHistoryPayload = {
      version: STORAGE_VERSION,
      items: items
        .map((item) => sanitizeAgentRunHistoryItem(item))
        .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
        .slice(0, MAX_STORED_AGENT_RUN_HISTORY),
    };
    storage.setItem(getStorageKey(workflowId), JSON.stringify(payload));
  } catch {
    // localStorage quota or privacy mode failures should never block Agent execution.
  }
}

export function clearAgentRunHistory(workflowId?: string): void {
  const storage = getLocalStorage();
  if (!storage) return;

  try {
    storage.removeItem(getStorageKey(workflowId));
  } catch {
    // Clearing local history is best-effort only.
  }
}
