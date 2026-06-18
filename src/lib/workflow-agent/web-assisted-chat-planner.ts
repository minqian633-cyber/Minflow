import type {
  AgentMessage,
  AgentWebSearchDiagnostics,
  AgentWebSearchSource,
} from "./agent-types";

export type WebAssistedChatAnswer = {
  answer: string;
  sources: AgentWebSearchSource[];
  diagnostics: AgentWebSearchDiagnostics;
};

async function loadWebSearchProvider() {
  return import(/* @vite-ignore */ "./web-search-provider");
}

function summarizeConversation(conversation: AgentMessage[] | undefined) {
  return (conversation ?? [])
    .slice(-6)
    .filter((message) => message.role === "user" || message.role === "assistant" || message.role === "system")
    .map((message) => ({
      role: message.role,
      content: message.content.replace(/\s+/g, " ").slice(0, 600),
    }));
}

function formatSources(sources: AgentWebSearchSource[]) {
  const lines = sources
    .slice(0, 5)
    .flatMap((source, index) => {
      if (!source.url) return [];
      const label = source.title || source.domain || source.url;
      return [`${index + 1}. ${label}\n${source.url}`];
    });
  if (lines.length === 0) return "";
  return `\n\n来源：\n${lines.join("\n")}`;
}

export async function planWebAssistedChatAnswer(input: {
  userMessage: string;
  query: string;
  conversation?: AgentMessage[];
}): Promise<WebAssistedChatAnswer> {
  const { runWebSearchWithResponses } = await loadWebSearchProvider();
  const result = await runWebSearchWithResponses({
    userMessage: input.userMessage,
    query: input.query,
    conversation: summarizeConversation(input.conversation),
  });

  if (!result.ok) {
    return {
      answer: result.userMessage,
      sources: result.sources ?? [],
      diagnostics: {
        webSearchEnabled: true,
        webSearchAttempted: result.attemptedProviderCall,
        webAssistedChatAttempted: result.attemptedProviderCall,
        webSearchUsed: false,
        webSearchToolUsed: false,
        webSearchRoute: "web_assisted_chat",
        webSearchProvider: result.provider,
        webSearchFailureCategory: result.failureCategory,
        sourceCount: result.sources?.length ?? 0,
      },
    };
  }

  const sources = result.sources;
  return {
    answer: `${result.answer.trim()}${formatSources(sources)}`.trim(),
    sources,
    diagnostics: {
      webSearchEnabled: true,
      webSearchAttempted: true,
      webAssistedChatAttempted: true,
      webSearchUsed: result.searchToolUsed,
      webSearchToolUsed: result.searchToolUsed,
      webSearchRoute: "web_assisted_chat",
      webSearchProvider: result.provider,
      sourceCount: sources.length,
    },
  };
}
