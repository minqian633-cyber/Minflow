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

const EXPLICIT_SEARCH_KEYWORDS = [
  "联网",
  "搜索",
  "搜一下",
  "查一下",
  "查查",
  "网上",
  "网络资料",
  "websearch",
  "web_search",
  "search",
  "browse",
  "online",
] as const;

const CURRENT_INFO_KEYWORDS = [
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
] as const;

const STRONG_SEARCH_KEYWORDS = [
  "最新",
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
  "latest",
  "news",
  "price",
  "official",
  "policy",
  "version",
  "trend",
] as const;

const VISUAL_EXECUTION_HINTS = [
  "生成一张",
  "生成图片",
  "出图",
  "文生图",
  "图生图",
  "参考图",
  "基于这张图",
  "改图",
  "重绘",
  "扩图",
  "裁剪",
  "让图",
  "拿着图",
  "海报",
  "poster",
  "generateimage",
  "texttoimage",
  "redraw",
  "outpaint",
  "crop",
] as const;

const TREND_OR_RESEARCH_HINTS = ["趋势", "调研", "资料", "案例", "分析", "trend", "research"] as const;

export function decideAgentWebSearch(input: {
  message: string;
  webSearchEnabled: boolean;
}): AgentWebSearchDecision {
  const message = input.message.trim();
  const normalized = normalizeMessage(message);
  const explicitRequest = hasAny(normalized, EXPLICIT_SEARCH_KEYWORDS);
  const currentInfoMatches = CURRENT_INFO_KEYWORDS.filter((keyword) => normalized.includes(keyword));
  const strongSearchMatches = STRONG_SEARCH_KEYWORDS.filter((keyword) => normalized.includes(keyword));
  const hasVisualExecutionHint = hasAny(normalized, VISUAL_EXECUTION_HINTS);
  const hasResearchHint = hasAny(normalized, TREND_OR_RESEARCH_HINTS);
  const weakSignals = currentInfoMatches.length;
  const strongSignals = strongSearchMatches.length + (explicitRequest ? 2 : 0);
  const shouldSearch =
    strongSignals > 0 ||
    (weakSignals >= 2 && (!hasVisualExecutionHint || hasResearchHint)) ||
    (weakSignals >= 1 && hasResearchHint && !hasVisualExecutionHint);
  const needsCurrentInfo = shouldSearch || explicitRequest || strongSignals > 0 || weakSignals >= 2;

  if (!input.webSearchEnabled) {
    return {
      shouldSearch: false,
      shouldDenyWhenDisabled: needsCurrentInfo,
      explicitRequest,
      query: message || undefined,
      reason: needsCurrentInfo
        ? "The user appears to need current or web-backed information, but web search is disabled."
        : "The user message does not require web search.",
    };
  }

  return {
    shouldSearch,
    shouldDenyWhenDisabled: false,
    explicitRequest,
    query: shouldSearch ? message : undefined,
    reason: shouldSearch
      ? "The user appears to need current or web-backed information."
      : "The user message can be answered without web search.",
  };
}
