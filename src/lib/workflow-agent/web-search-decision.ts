export type WebAssistedChatEligibilityReason =
  | "disabled"
  | "visual_route"
  | "canvas_operation"
  | "image_web_combo_unsupported"
  | "fallback_skip"
  | "eligible_non_visual_chat";

export type WebAssistedChatEligibility = {
  eligible: boolean;
  reason: WebAssistedChatEligibilityReason;
  explicitFreshIntent: boolean;
  query?: string;
};

export type AgentWebSearchDecision = {
  shouldSearch: boolean;
  shouldDenyWhenDisabled: boolean;
  explicitRequest: boolean;
  query?: string;
  reason: string;
};

function normalizeMessage(value: string) {
  return value.toLowerCase().replace(/\s+/g, "");
}

function hasAny(value: string, keywords: readonly string[]) {
  return keywords.some((keyword) => value.includes(keyword));
}

const EXPLICIT_FRESH_KEYWORDS = [
  "联网",
  "联网搜索",
  "搜索",
  "搜一下",
  "查一下",
  "查查",
  "网上",
  "网络资料",
  "今天",
  "今日",
  "现在",
  "当前",
  "最新",
  "近期",
  "最近",
  "今年",
  "2026",
  "新闻",
  "价格",
  "报价",
  "官网",
  "规则",
  "政策",
  "版本",
  "趋势",
  "实时",
  "发布",
  "更新",
  "汇率",
  "外汇",
  "牌价",
  "人民币兑",
  "兑换",
  "美元",
  "英镑",
  "欧元",
  "日元",
  "港币",
  "latest",
  "today",
  "current",
  "recent",
  "news",
  "price",
  "official",
  "policy",
  "version",
  "trend",
  "exchange",
  "currency",
  "forex",
  "websearch",
  "web_search",
  "search",
  "browse",
  "online",
] as const;

const VISUAL_EXECUTION_ROUTES = [
  "image_question",
  "text_to_image",
  "reference_image_generation",
  "current_image_delta",
  "correction",
  "clarification_needed",
  "unsupported",
] as const;

const CANVAS_OPERATION_KEYWORDS = [
  "节点",
  "画布",
  "连线",
  "复制节点",
  "删除节点",
  "移动节点",
  "发送到画布",
  "sendtocanvas",
  "send-to-canvas",
] as const;

export function hasExplicitFreshIntent(message: string) {
  return hasAny(normalizeMessage(message), EXPLICIT_FRESH_KEYWORDS);
}

export function decideWebAssistedChatEligibility(input: {
  message: string;
  webSearchEnabled: boolean;
  routeCandidate?: string;
  hasImageContext?: boolean;
  skipWebAssistedFallback?: boolean;
}): WebAssistedChatEligibility {
  const message = input.message.trim();
  const normalized = normalizeMessage(message);
  const explicitFreshIntent = hasExplicitFreshIntent(message);

  if (!input.webSearchEnabled) {
    return {
      eligible: false,
      reason: "disabled",
      explicitFreshIntent,
      query: message || undefined,
    };
  }

  if (input.skipWebAssistedFallback) {
    return {
      eligible: false,
      reason: "fallback_skip",
      explicitFreshIntent,
      query: message || undefined,
    };
  }

  if (input.routeCandidate && VISUAL_EXECUTION_ROUTES.some((route) => route === input.routeCandidate)) {
    return {
      eligible: false,
      reason: "visual_route",
      explicitFreshIntent,
      query: message || undefined,
    };
  }

  if (hasAny(normalized, CANVAS_OPERATION_KEYWORDS)) {
    return {
      eligible: false,
      reason: "canvas_operation",
      explicitFreshIntent,
      query: message || undefined,
    };
  }

  if (input.hasImageContext && explicitFreshIntent) {
    return {
      eligible: false,
      reason: "image_web_combo_unsupported",
      explicitFreshIntent,
      query: message || undefined,
    };
  }

  return {
    eligible: true,
    reason: "eligible_non_visual_chat",
    explicitFreshIntent,
    query: message || undefined,
  };
}

export function decideAgentWebSearch(input: {
  message: string;
  webSearchEnabled: boolean;
}): AgentWebSearchDecision {
  const eligibility = decideWebAssistedChatEligibility(input);
  return {
    shouldSearch: eligibility.eligible,
    shouldDenyWhenDisabled: false,
    explicitRequest: eligibility.explicitFreshIntent,
    query: eligibility.eligible ? eligibility.query : undefined,
    reason: eligibility.reason,
  };
}
