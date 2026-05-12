import type {
  AgentPatch,
  AgentRun,
  AgentRunStep,
  AgentRunStepStatus,
  AgentToolCall,
  WorkflowAgentToolName,
} from "./agent-types";
import { getAgentToolDefinition, getAgentToolDisplayName } from "./agent-tool-registry";

export type AgentFormattedToolError = {
  title: string;
  message: string;
  code?: string;
  retryable: boolean;
};

export type AgentToolDisplayInfo = {
  id: string;
  toolName: string;
  displayName: string;
  status: AgentRunStepStatus;
  targetNodeId?: string;
  targetNodeTitle?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  errorCode?: string;
  errorMessage?: string;
  retryable?: boolean;
};

export type AgentToolDisplayStat = {
  toolName: string;
  displayName: string;
  total: number;
  pending: number;
  running: number;
  completed: number;
  failed: number;
  skipped: number;
  retryable: boolean;
  failedReasons: string[];
};

const ERROR_CODE_DETAILS: Record<string, AgentFormattedToolError> = {
  upstream_request_failed: {
    title: "上游服务请求失败",
    message: "上游 AI 服务暂时不可用或请求失败，可以稍后重试本次任务。",
    code: "upstream_request_failed",
    retryable: true,
  },
  upstream_timeout: {
    title: "上游服务超时",
    message: "上游 AI 服务响应超时，可以稍后重试本次任务。",
    code: "upstream_timeout",
    retryable: true,
  },
  upstream_quota_exceeded: {
    title: "上游额度不足",
    message: "上游 AI 服务额度或计费状态不可用，需要检查账号额度后再试。",
    code: "upstream_quota_exceeded",
    retryable: false,
  },
  invalid_image_input: {
    title: "图片输入无效",
    message: "当前图片输入不可用，请换成已有真实图片结果的 image 节点后再试。",
    code: "invalid_image_input",
    retryable: false,
  },
  image_too_large: {
    title: "图片过大",
    message: "图片超过当前工具可处理大小，请换一张更小的图片后再试。",
    code: "image_too_large",
    retryable: false,
  },
  model_not_available: {
    title: "模型不可用",
    message: "当前配置的模型不可用，需要检查模型配置或账号权限。",
    code: "model_not_available",
    retryable: false,
  },
  vision_not_supported: {
    title: "模型不支持图片输入",
    message: "当前模型不支持视觉输入，需要切换到支持图片理解的模型。",
    code: "vision_not_supported",
    retryable: false,
  },
  upstream_response_parse_failed: {
    title: "上游响应解析失败",
    message: "上游返回格式不符合预期，可以稍后重试；如果持续出现，需要检查服务端解析逻辑。",
    code: "upstream_response_parse_failed",
    retryable: true,
  },
  node_not_found: {
    title: "目标节点不存在",
    message: "目标节点已经不存在，请重新选择节点后再发起任务。",
    code: "node_not_found",
    retryable: false,
  },
  invalid_selection: {
    title: "选区无效",
    message: "当前选区不满足任务要求，请重新选择合适的节点后再试。",
    code: "invalid_selection",
    retryable: false,
  },
  usable_image_required: {
    title: "需要可用图片",
    message: "这个流程需要先选中一个已经有真实图片结果的 image 节点。",
    code: "usable_image_required",
    retryable: false,
  },
  schema_validation_failed: {
    title: "计划格式校验失败",
    message: "Agent 生成的计划格式不合法，已阻止执行，避免污染画布。",
    code: "schema_validation_failed",
    retryable: false,
  },
  unknown_action: {
    title: "未知操作",
    message: "Agent 请求了不支持的操作，已安全拒绝。",
    code: "unknown_action",
    retryable: false,
  },
  cancelled_by_user: {
    title: "用户已取消",
    message: "这次任务已取消，没有继续执行。",
    code: "cancelled_by_user",
    retryable: false,
  },
  image_generation_failed: {
    title: "图片生成失败",
    message: "图片生成工具执行失败。如果是上游临时问题，可以重试本次任务。",
    code: "image_generation_failed",
    retryable: true,
  },
  visual_reverse_failed: {
    title: "视觉反推失败",
    message: "视觉反推工具执行失败。请先确认图片输入有效；如果是上游问题，可以重试。",
    code: "visual_reverse_failed",
    retryable: true,
  },
};

const KNOWN_ERROR_CODES = Object.keys(ERROR_CODE_DETAILS);

export function formatAgentToolName(toolName: WorkflowAgentToolName | string | undefined) {
  const registeredName = getAgentToolDisplayName(toolName);
  if (registeredName && registeredName !== toolName) return registeredName;
  if (toolName === "run_image_generation") return "图片生成";
  if (toolName === "run_visual_reverse") return "视觉反推";
  if (toolName === "create_node") return "创建节点";
  if (toolName === "update_node_data") return "更新节点";
  if (toolName === "create_edge") return "创建连线";
  if (toolName === "add_node_reference") return "添加引用";
  if (toolName === "set_node_status") return "更新状态";
  if (toolName === "move_node") return "移动节点";
  if (toolName === "show_notice") return "显示提示";
  if (toolName === "run_template") return "运行模板";
  return toolName || "未知工具";
}

export function formatAgentRunStepStatus(status: AgentRunStepStatus) {
  if (status === "pending") return "等待中";
  if (status === "running") return "运行中";
  if (status === "completed") return "已完成";
  if (status === "failed") return "失败";
  if (status === "skipped") return "已跳过";
  return status;
}

export function formatPatchDisplayName(patch: AgentPatch) {
  return formatAgentToolName(patch.op);
}

export function formatToolCallDisplayName(toolCall: AgentToolCall) {
  return formatAgentToolName(toolCall.name);
}

export function calculateDurationMs(startedAt?: string, completedAt?: string) {
  if (!startedAt || !completedAt) return undefined;
  const start = new Date(startedAt).getTime();
  const end = new Date(completedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  return end - start;
}

export function formatDuration(durationMs?: number) {
  if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return "";
  if (durationMs < 1000) return `${durationMs}ms`;
  return `${(durationMs / 1000).toFixed(durationMs < 10_000 ? 1 : 0)}s`;
}

function readStringField(value: unknown, field: string) {
  if (!value || typeof value !== "object") return undefined;
  const item = (value as Record<string, unknown>)[field];
  return typeof item === "string" && item.trim() ? item.trim() : undefined;
}

function readBooleanField(value: unknown, field: string) {
  if (!value || typeof value !== "object") return undefined;
  const item = (value as Record<string, unknown>)[field];
  return typeof item === "boolean" ? item : undefined;
}

function sanitizeToolErrorMessage(message: string) {
  return message
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+/gi, "data:image/***;base64,***")
    .replace(/https?:\/\/[^\s"']+/gi, "https://***")
    .replace(/authorization[:\s]+[^\s"']+/gi, "authorization:***")
    .replace(/api[_-]?key[:\s=]+[^\s"']+/gi, "api_key:***")
    .trim();
}

function inferCodeFromMessage(message: string) {
  const lowered = message.toLowerCase();
  const directCode = KNOWN_ERROR_CODES.find((code) => lowered.includes(code));
  if (directCode) return directCode;

  if (lowered.includes("timed out") || lowered.includes("timeout") || lowered.includes("超时")) return "upstream_timeout";
  if (lowered.includes("quota") || lowered.includes("额度") || lowered.includes("billing")) return "upstream_quota_exceeded";
  if (lowered.includes("schema") || lowered.includes("校验")) return "schema_validation_failed";
  if (lowered.includes("unknown action") || lowered.includes("unsupported")) return "unknown_action";
  if (lowered.includes("找不到节点") || lowered.includes("node") && lowered.includes("not found")) return "node_not_found";
  if (lowered.includes("没有可用图片") || lowered.includes("需要先接入带图片") || lowered.includes("已有图片结果")) {
    return "usable_image_required";
  }
  if (lowered.includes("invalid image") || lowered.includes("valid image") || lowered.includes("图片输入")) {
    return "invalid_image_input";
  }
  if (lowered.includes("image generation") || lowered.includes("图片生成")) return "image_generation_failed";
  if (lowered.includes("visual reverse") || lowered.includes("视觉反推")) return "visual_reverse_failed";
  if (lowered.includes("upstream") || lowered.includes("上游") || lowered.includes("fetch") || lowered.includes("network")) {
    return "upstream_request_failed";
  }
  if (lowered.includes("取消") || lowered.includes("cancelled")) return "cancelled_by_user";

  return undefined;
}

function inferRetryable(message: string, code?: string) {
  if (code && ERROR_CODE_DETAILS[code]) return ERROR_CODE_DETAILS[code].retryable;
  return /timeout|timed out|temporar|network|fetch|socket|econn|502|503|504|上游|暂时/i.test(message);
}

export function formatAgentToolError(
  error: unknown,
  fallback?: { code?: string; message?: string; retryable?: boolean; toolName?: string }
): AgentFormattedToolError {
  const rawMessage =
    readStringField(error, "message") ||
    readStringField(error, "errorMessage") ||
    readStringField(error, "error") ||
    (error instanceof Error ? error.message : undefined) ||
    fallback?.message ||
    "工具执行失败";
  const sanitizedMessage = sanitizeToolErrorMessage(rawMessage);
  const rawCode = readStringField(error, "code") || fallback?.code || inferCodeFromMessage(sanitizedMessage);
  const toolName = readStringField(error, "toolName") || fallback?.toolName;
  const registeredRetryable = toolName ? getAgentToolDefinition(toolName)?.retryableByDefault : undefined;
  const retryable = readBooleanField(error, "retryable") ?? fallback?.retryable ?? registeredRetryable ?? inferRetryable(sanitizedMessage, rawCode);

  if (rawCode && ERROR_CODE_DETAILS[rawCode]) {
    const known = ERROR_CODE_DETAILS[rawCode];
    return {
      ...known,
      message: known.message,
      retryable,
    };
  }

  return {
    title: retryable ? "工具调用暂时失败" : "工具调用失败",
    message: sanitizedMessage || "工具执行失败。",
    code: rawCode,
    retryable,
  };
}

function collectStepToolNames(step: AgentRunStep) {
  if (step.toolCalls?.length) return step.toolCalls.map((toolCall) => toolCall.name);
  if (step.patches?.length) return step.patches.map((patch) => patch.op);
  if (step.actionType === "patch") return ["run_template"];
  if (step.actionType === "tool_call") return [step.toolName ?? "tool_call"];
  return [];
}

export function getAgentStepDisplayInfo(step: AgentRunStep): AgentToolDisplayInfo | null {
  const toolName = step.toolName ?? collectStepToolNames(step)[0];
  if (!toolName) return null;

  const displayName = step.displayName ?? formatAgentToolName(toolName);
  const durationMs = step.durationMs ?? calculateDurationMs(step.startedAt, step.completedAt);
  return {
    id: step.id,
    toolName,
    displayName,
    status: step.status,
    targetNodeId: step.targetNodeId,
    targetNodeTitle: step.targetNodeTitle,
    startedAt: step.startedAt,
    completedAt: step.completedAt,
    durationMs,
    errorCode: step.errorCode,
    errorMessage: step.errorMessage ?? step.error,
    retryable: step.retryable,
  };
}

export function collectAgentToolDisplayInfo(steps: AgentRunStep[]) {
  return steps.map(getAgentStepDisplayInfo).filter((item): item is AgentToolDisplayInfo => Boolean(item));
}

export function summarizeAgentToolStats(items: AgentToolDisplayInfo[]) {
  const stats = new Map<string, AgentToolDisplayStat>();

  for (const item of items) {
    const key = item.toolName;
    const current =
      stats.get(key) ??
      ({
        toolName: item.toolName,
        displayName: item.displayName,
        total: 0,
        pending: 0,
        running: 0,
        completed: 0,
        failed: 0,
        skipped: 0,
        retryable: false,
        failedReasons: [],
      } satisfies AgentToolDisplayStat);

    current.total += 1;
    current[item.status] += 1;
    current.retryable = current.retryable || item.retryable === true;
    if (item.status === "failed" && item.errorMessage) {
      current.failedReasons.push(item.errorMessage);
    }
    stats.set(key, current);
  }

  return Array.from(stats.values());
}

export function buildAgentRunFailureSummary(run: AgentRun) {
  const failedSteps = run.steps.filter((step) => step.status === "failed");
  const skippedSteps = run.steps.filter((step) => step.status === "skipped");
  if (failedSteps.length === 0) return run.summary;

  const firstFailure = failedSteps[0];
  const display = getAgentStepDisplayInfo(firstFailure);
  const formattedError = firstFailure.errorCode
    ? formatAgentToolError(
        { code: firstFailure.errorCode, message: firstFailure.errorMessage ?? firstFailure.error, retryable: firstFailure.retryable },
        { toolName: firstFailure.toolName }
      )
    : formatAgentToolError(firstFailure.error ?? firstFailure.detail ?? firstFailure.title, { toolName: firstFailure.toolName });

  const failedPart = display
    ? `${display.displayName}失败，原因是${formattedError.message}`
    : `${firstFailure.title}失败，原因是${formattedError.message}`;
  const skippedPart = skippedSteps.length > 0 ? `后续 ${skippedSteps.length} 个依赖步骤已跳过。` : "";
  const retryPart = formattedError.retryable ? "可以尝试重试本次任务。" : "请先修正输入条件后再试。";

  return [failedPart, skippedPart, retryPart].filter(Boolean).join(" ");
}
