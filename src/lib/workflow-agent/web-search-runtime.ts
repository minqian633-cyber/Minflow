import type { AgentWebSearchFailureCategory, AgentWebSearchSource } from "./agent-types";

export type WorkflowAgentWebSearchConversationMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

export type WorkflowAgentWebSearchInput = {
  query: string;
  userMessage: string;
  conversation?: WorkflowAgentWebSearchConversationMessage[];
};

export type WorkflowAgentWebSearchResult =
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

export type WorkflowAgentWebSearchRunner = (
  input: WorkflowAgentWebSearchInput
) => Promise<WorkflowAgentWebSearchResult>;

let activeWebSearchRunner: WorkflowAgentWebSearchRunner | null = null;

async function runDefaultWebSearch(input: WorkflowAgentWebSearchInput) {
  const { runWebSearchWithResponses } = await import(/* @vite-ignore */ "./web-search-provider");
  return runWebSearchWithResponses(input);
}

export async function runWorkflowAgentWebSearch(input: WorkflowAgentWebSearchInput) {
  return activeWebSearchRunner ? activeWebSearchRunner(input) : runDefaultWebSearch(input);
}

export async function withWorkflowAgentWebSearchRunner<T>(
  runner: WorkflowAgentWebSearchRunner,
  callback: () => Promise<T>
): Promise<T> {
  const previousRunner = activeWebSearchRunner;
  activeWebSearchRunner = runner;

  try {
    return await callback();
  } finally {
    activeWebSearchRunner = previousRunner;
  }
}
