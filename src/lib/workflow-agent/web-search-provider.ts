import { getComflyConfig } from "@/lib/comfly";
import type { AgentWebSearchSource, AgentWebSearchFailureCategory } from "./agent-types";

type WebSearchProviderResult =
  | {
      ok: true;
      provider: string;
      answer: string;
      sources: AgentWebSearchSource[];
      searchToolUsed: boolean;
      attemptedProviderCall: true;
    }
  | {
      ok: false;
      provider: string;
      failureCategory: AgentWebSearchFailureCategory;
      userMessage: string;
      sources?: AgentWebSearchSource[];
      searchToolUsed?: boolean;
      attemptedProviderCall: boolean;
    };

type WebSearchProviderInput = {
  query: string;
  userMessage: string;
  conversation?: Array<{ role: "user" | "assistant" | "system"; content: string }>;
};

const WEB_SEARCH_PROVIDER_NAME = "comfly_responses_web_search";
const WEB_SEARCH_MODEL_ENV = process.env.COMFLY_WEB_SEARCH_MODEL?.trim();
const DEFAULT_WEB_SEARCH_TIMEOUT_MS = readPositiveIntegerEnv("MINFLOW_WEB_SEARCH_TIMEOUT_MS", 20_000);
const CIRCUIT_BREAKER_THRESHOLD = readPositiveIntegerEnv("MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_THRESHOLD", 2);
const CIRCUIT_BREAKER_MS = readPositiveIntegerEnv("MINFLOW_WEB_SEARCH_CIRCUIT_BREAKER_MS", 300_000);

const providerHealth = {
  consecutiveTimeouts: 0,
  lastTimeoutAt: 0,
  circuitOpenUntil: 0,
};

function readPositiveIntegerEnv(name: string, fallback: number) {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function getWebSearchProviderHealth(now = Date.now()) {
  return {
    consecutiveTimeouts: providerHealth.consecutiveTimeouts,
    lastTimeoutAt: providerHealth.lastTimeoutAt,
    circuitOpenUntil: providerHealth.circuitOpenUntil,
    circuitOpen: providerHealth.circuitOpenUntil > now,
  };
}

export function resetWebSearchProviderHealthForTests() {
  providerHealth.consecutiveTimeouts = 0;
  providerHealth.lastTimeoutAt = 0;
  providerHealth.circuitOpenUntil = 0;
}

function recordProviderSuccess() {
  providerHealth.consecutiveTimeouts = 0;
  providerHealth.lastTimeoutAt = 0;
  providerHealth.circuitOpenUntil = 0;
}

function recordProviderFailure(failureCategory: AgentWebSearchFailureCategory) {
  if (failureCategory !== "provider_timeout") return;
  providerHealth.consecutiveTimeouts += 1;
  providerHealth.lastTimeoutAt = Date.now();
  if (providerHealth.consecutiveTimeouts >= CIRCUIT_BREAKER_THRESHOLD) {
    providerHealth.circuitOpenUntil = Date.now() + CIRCUIT_BREAKER_MS;
  }
}

function createTimeoutController(timeoutMs: number) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  return { controller, timeoutId };
}

function looksUnsupportedWebSearchError(status: number, rawText: string) {
  const lowered = rawText.toLowerCase();
  return (
    status === 404 ||
    status === 405 ||
    lowered.includes("web_search") ||
    lowered.includes("unsupported") ||
    lowered.includes("unknown parameter") ||
    lowered.includes("not found") ||
    lowered.includes("invalid tool") ||
    lowered.includes("does not support")
  );
}

function normalizeDomain(url: string | undefined) {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return undefined;
  }
}

function pushSource(target: AgentWebSearchSource[], source: AgentWebSearchSource) {
  const normalizedUrl = source.url?.trim();
  if (!normalizedUrl) return;
  if (target.some((item) => item.url === normalizedUrl)) return;
  target.push({
    title: source.title?.trim() || undefined,
    url: normalizedUrl,
    snippet: source.snippet?.trim() || undefined,
    domain: source.domain?.trim() || normalizeDomain(normalizedUrl),
  });
}

function extractTextFromNode(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];
  const candidate = node as {
    type?: unknown;
    text?: unknown;
    content?: unknown;
    output_text?: unknown;
    message?: unknown;
    annotations?: unknown;
    url?: unknown;
    title?: unknown;
    source?: unknown;
  };

  const collected: string[] = [];
  if (typeof candidate.output_text === "string" && candidate.output_text.trim()) {
    collected.push(candidate.output_text.trim());
  }
  if (typeof candidate.text === "string" && candidate.text.trim()) {
    collected.push(candidate.text.trim());
  }
  if (Array.isArray(candidate.content)) {
    for (const item of candidate.content) {
      collected.push(...extractTextFromNode(item));
    }
  }
  if (Array.isArray(candidate.message)) {
    for (const item of candidate.message) {
      collected.push(...extractTextFromNode(item));
    }
  }
  return collected;
}

function extractSourcesFromNode(node: unknown, target: AgentWebSearchSource[]) {
  if (!node || typeof node !== "object") return;
  const candidate = node as {
    type?: unknown;
    content?: unknown;
    annotations?: unknown;
    sources?: unknown;
    results?: unknown;
    url?: unknown;
    title?: unknown;
    snippet?: unknown;
    domain?: unknown;
    source?: unknown;
  };

  if (Array.isArray(candidate.sources)) {
    for (const item of candidate.sources) {
      extractSourcesFromNode(item, target);
    }
  }
  if (Array.isArray(candidate.results)) {
    for (const item of candidate.results) {
      extractSourcesFromNode(item, target);
    }
  }
  if (Array.isArray(candidate.content)) {
    for (const item of candidate.content) {
      extractSourcesFromNode(item, target);
    }
  }
  if (Array.isArray(candidate.annotations)) {
    for (const annotation of candidate.annotations) {
      if (!annotation || typeof annotation !== "object") continue;
      const item = annotation as {
        type?: unknown;
        url?: unknown;
        title?: unknown;
        snippet?: unknown;
        start_index?: unknown;
        end_index?: unknown;
      };
      const annotationType = typeof item.type === "string" ? item.type : "";
      if (annotationType === "url_citation" || annotationType === "source" || annotationType === "citation") {
        const url = typeof item.url === "string" ? item.url : undefined;
        if (!url) continue;
        pushSource(target, {
          url,
          title: typeof item.title === "string" ? item.title : undefined,
          snippet: typeof item.snippet === "string" ? item.snippet : undefined,
          domain: normalizeDomain(url),
        });
      }
    }
  }

  const directUrl = typeof candidate.url === "string" ? candidate.url : undefined;
  if (directUrl && (typeof candidate.type !== "string" || candidate.type === "web_search_source")) {
    pushSource(target, {
      url: directUrl,
      title: typeof candidate.title === "string" ? candidate.title : undefined,
      snippet: typeof candidate.snippet === "string" ? candidate.snippet : undefined,
      domain: typeof candidate.domain === "string" ? candidate.domain : normalizeDomain(directUrl),
    });
  }
}

function extractWebSearchSources(payload: unknown): AgentWebSearchSource[] {
  const sources: AgentWebSearchSource[] = [];
  if (!payload || typeof payload !== "object") return sources;
  const candidate = payload as {
    output?: unknown;
    sources?: unknown;
    web_search_call?: unknown;
    output_text?: unknown;
  };

  if (Array.isArray(candidate.sources)) {
    for (const item of candidate.sources) {
      extractSourcesFromNode(item, sources);
    }
  }
  if (Array.isArray(candidate.output)) {
    for (const item of candidate.output) {
      extractSourcesFromNode(item, sources);
    }
  }
  if (candidate.web_search_call) {
    extractSourcesFromNode(candidate.web_search_call, sources);
  }

  return sources;
}

function hasWebSearchToolUse(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const candidate = payload as {
    type?: unknown;
    output?: unknown;
    content?: unknown;
    annotations?: unknown;
    sources?: unknown;
    results?: unknown;
    web_search_call?: unknown;
  };

  if (typeof candidate.type === "string" && candidate.type.toLowerCase().includes("web_search")) {
    return true;
  }
  if (candidate.web_search_call) return true;
  if (Array.isArray(candidate.sources) && candidate.sources.length > 0) return true;
  if (Array.isArray(candidate.results) && candidate.results.length > 0) return true;
  if (Array.isArray(candidate.annotations)) {
    for (const annotation of candidate.annotations) {
      if (!annotation || typeof annotation !== "object") continue;
      const type = (annotation as { type?: unknown }).type;
      if (
        typeof type === "string" &&
        (type === "url_citation" || type === "source" || type === "citation" || type.includes("web_search"))
      ) {
        return true;
      }
    }
  }
  if (Array.isArray(candidate.output)) {
    return candidate.output.some((item) => hasWebSearchToolUse(item));
  }
  if (Array.isArray(candidate.content)) {
    return candidate.content.some((item) => hasWebSearchToolUse(item));
  }
  return false;
}

function extractResponseText(payload: unknown) {
  if (!payload || typeof payload !== "object") return "";
  const candidate = payload as {
    output_text?: unknown;
    output?: unknown;
  };

  if (typeof candidate.output_text === "string" && candidate.output_text.trim()) {
    return candidate.output_text.trim();
  }

  const textParts: string[] = [];
  if (Array.isArray(candidate.output)) {
    for (const item of candidate.output) {
      textParts.push(...extractTextFromNode(item));
    }
  }
  return textParts.join("\n").trim();
}

export async function runWebSearchWithResponses(input: WebSearchProviderInput): Promise<WebSearchProviderResult> {
  if (getWebSearchProviderHealth().circuitOpen) {
    return {
      ok: false,
      provider: WEB_SEARCH_PROVIDER_NAME,
      failureCategory: "provider_circuit_open",
      userMessage: "联网搜索暂时不可用。上次搜索超时较多，请稍后再试。",
      sources: [],
      searchToolUsed: false,
      attemptedProviderCall: false,
    };
  }

  let config: ReturnType<typeof getComflyConfig>;
  try {
    config = getComflyConfig();
  } catch {
    return {
      ok: false,
      provider: WEB_SEARCH_PROVIDER_NAME,
      failureCategory: "provider_not_configured",
      userMessage: "当前中转 API 未配置完成，暂时无法联网搜索。",
      sources: [],
      searchToolUsed: false,
      attemptedProviderCall: false,
    };
  }

  const { baseUrl, apiKey, reasoningModel } = config;
  const model = WEB_SEARCH_MODEL_ENV || reasoningModel;

  const { controller, timeoutId } = createTimeoutController(DEFAULT_WEB_SEARCH_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseUrl}/v1/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        tool_choice: "auto",
        instructions: [
          "你是 Minflow Agent 的联网问答助手。",
          "优先使用联网结果回答。",
          "如果用户问题不需要联网，请不要强行搜索。",
          "用中文简洁回答，并在有来源时保留可点击的引用链接。",
        ].join("\n"),
        input: [
          ...(input.conversation?.map((message) => ({
            role: message.role,
            content: message.content,
          })) ?? []),
          {
            role: "user",
            content: [
              `User question: ${input.userMessage}`,
              `Search query: ${input.query}`,
              "Please use web search only if needed for current, external, or factual updates.",
            ].join("\n"),
          },
        ],
        tools: [{ type: "web_search_preview" }],
        include: ["web_search_call.action.sources"],
      }),
    });

    const rawText = await response.text();
    if (!response.ok) {
      const failureCategory = mapProviderHttpFailure(response.status, rawText);
      recordProviderFailure(failureCategory);
      if (looksUnsupportedWebSearchError(response.status, rawText)) {
        return {
          ok: false,
          provider: WEB_SEARCH_PROVIDER_NAME,
          failureCategory: "provider_unsupported",
          userMessage: "当前中转 API 不支持联网搜索工具，已保持普通回答模式。",
          sources: [],
          searchToolUsed: false,
          attemptedProviderCall: true,
        };
      }
      return {
        ok: false,
        provider: WEB_SEARCH_PROVIDER_NAME,
        failureCategory,
        userMessage: "联网搜索服务暂时不可用，已保持普通回答模式。",
        sources: [],
        searchToolUsed: false,
        attemptedProviderCall: true,
      };
    }

    let payload: unknown;
    try {
      payload = rawText ? (JSON.parse(rawText) as unknown) : {};
    } catch {
      return {
        ok: false,
        provider: WEB_SEARCH_PROVIDER_NAME,
        failureCategory: "provider_bad_response",
        userMessage: "联网搜索结果解析失败，已保持普通回答模式。",
        sources: [],
        searchToolUsed: false,
        attemptedProviderCall: true,
      };
    }

    const answer = extractResponseText(payload);
    if (!answer) {
      return {
        ok: false,
        provider: WEB_SEARCH_PROVIDER_NAME,
        failureCategory: "provider_bad_response",
        userMessage: "联网搜索没有返回可用内容，已保持普通回答模式。",
        sources: [],
        searchToolUsed: false,
        attemptedProviderCall: true,
      };
    }

    const sources = extractWebSearchSources(payload);
    const searchToolUsed = sources.length > 0 || hasWebSearchToolUse(payload);
    recordProviderSuccess();
    return {
      ok: true,
      provider: WEB_SEARCH_PROVIDER_NAME,
      answer,
      sources,
      searchToolUsed,
      attemptedProviderCall: true,
    };
  } catch (error) {
    const errorName =
      error && typeof error === "object" && "name" in error && typeof error.name === "string" ? error.name : "";
    if (errorName === "AbortError") {
      recordProviderFailure("provider_timeout");
      return {
        ok: false,
        provider: WEB_SEARCH_PROVIDER_NAME,
        failureCategory: "provider_timeout",
        userMessage: "联网搜索超时，已保持普通回答模式。",
        sources: [],
        searchToolUsed: false,
        attemptedProviderCall: true,
      };
    }

    return {
      ok: false,
      provider: WEB_SEARCH_PROVIDER_NAME,
      failureCategory: "unknown",
      userMessage: "联网搜索服务暂时不可用，已保持普通回答模式。",
      sources: [],
      searchToolUsed: false,
      attemptedProviderCall: true,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

function mapProviderHttpFailure(status: number, rawText: string): AgentWebSearchFailureCategory {
  if (looksUnsupportedWebSearchError(status, rawText)) return "provider_unsupported";
  if (status === 401 || status === 403) return "provider_auth_failed";
  if (status === 429) return "provider_rate_limited";
  return "unknown";
}
