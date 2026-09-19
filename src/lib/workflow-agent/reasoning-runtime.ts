import type { ApiSettingsRuntimeConfig } from "@/lib/api-settings-resolver";

export type ReasoningMessageContent =
  | string
  | Array<
      | {
          type: "text";
          text: string;
        }
      | {
          type: "image_url";
          image_url: {
            url: string;
          };
        }
    >;

export type WorkflowAgentReasoningMessage = {
  role: "system" | "user" | "assistant";
  content: ReasoningMessageContent;
};

export type WorkflowAgentReasoningInput = {
  prompt?: string;
  messages?: WorkflowAgentReasoningMessage[];
  model?: string;
  modelConfigId?: string;
  providerId?: string;
  imageUrls?: string[];
  timeoutMs?: number;
  runtimeConfig?: ApiSettingsRuntimeConfig;
};

export type WorkflowAgentReasoningResult = {
  content: string;
};

export type WorkflowAgentReasoningRunner = (
  input: WorkflowAgentReasoningInput
) => Promise<WorkflowAgentReasoningResult>;

let activeReasoningRunner: WorkflowAgentReasoningRunner | null = null;

export async function runWorkflowAgentReasoning(
  input: WorkflowAgentReasoningInput & { reasoningRunner?: WorkflowAgentReasoningRunner }
) {
  const { reasoningRunner, ...request } = input;
  const runner = reasoningRunner ?? activeReasoningRunner;
  if (!runner) {
    throw new Error("Workflow Agent reasoning runner is not configured.");
  }

  return runner(request);
}

export async function withWorkflowAgentReasoningRunner<T>(
  runner: WorkflowAgentReasoningRunner,
  callback: () => Promise<T>
): Promise<T> {
  const previousRunner = activeReasoningRunner;
  activeReasoningRunner = runner;

  try {
    return await callback();
  } finally {
    activeReasoningRunner = previousRunner;
  }
}
