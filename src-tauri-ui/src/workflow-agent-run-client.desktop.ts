import type { WorkflowAgentRunRequest, WorkflowAgentRunResponse } from "../../src/components/workflow/agent/agent-types";
import {
  runAiReasonForWorkflow,
  type AiReasonPayload,
} from "../../src/components/workflow/ai-runtime/ai-reason-client";
import type { WorkflowAgentReasoningInput } from "../../src/lib/workflow-agent/reasoning-runtime";
import type {
  WorkflowAgentWebSearchInput,
  WorkflowAgentWebSearchResult,
} from "../../src/lib/workflow-agent/web-search-runtime";

export type WorkflowAgentRunClientInput = Pick<
  WorkflowAgentRunRequest,
  "message" | "canvasContext" | "conversation" | "options"
>;

function getDesktopRequestOrigin() {
  return typeof window !== "undefined" ? window.location.origin : undefined;
}

function getReasoningPayloadText(payload: AiReasonPayload) {
  const content = typeof payload.content === "string" ? payload.content : "";
  if (content.trim()) return content;
  const text = typeof payload.text === "string" ? payload.text : "";
  return text.trim() ? text : "";
}

function getReasoningErrorMessage(payload: AiReasonPayload) {
  if (typeof payload.errorMessage === "string" && payload.errorMessage.trim()) {
    return payload.errorMessage;
  }
  if (typeof payload.error === "string" && payload.error.trim()) {
    return payload.error;
  }
  return "Workflow Agent reasoning request failed.";
}

async function runDesktopWorkflowAgentReasoning(input: WorkflowAgentReasoningInput) {
  const { ok, payload } = await runAiReasonForWorkflow({
    prompt: input.prompt,
    messages: input.messages,
    imageUrls: input.imageUrls,
    model: input.model,
    modelConfigId: input.modelConfigId,
    providerId: input.providerId,
    agentToolCall: true,
  });

  if (!ok) {
    throw new Error(getReasoningErrorMessage(payload));
  }

  const content = getReasoningPayloadText(payload);
  if (!content.trim()) {
    throw new Error("Workflow Agent reasoning returned empty content.");
  }

  return { content };
}

async function runDesktopWorkflowAgentWebSearch(
  input: WorkflowAgentWebSearchInput
): Promise<WorkflowAgentWebSearchResult> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<WorkflowAgentWebSearchResult>("run_desktop_web_search", { input });
}

export async function requestWorkflowAgentRun(
  input: WorkflowAgentRunClientInput
): Promise<WorkflowAgentRunResponse> {
  const [
    {
      getWorkflowAgentRequestValidationMessage,
      parseWorkflowAgentRunRequest,
      serializeWorkflowAgentRunResponse,
    },
    { runWorkflowAgentOrchestrator },
    { withWorkflowAgentWebSearchRunner },
  ] = await Promise.all([
    import("../../src/lib/workflow-agent/agent-schemas"),
    import("../../src/lib/workflow-agent/agent-orchestrator"),
    import("../../src/lib/workflow-agent/web-search-runtime"),
  ]);

  let request: WorkflowAgentRunRequest;
  try {
    request = parseWorkflowAgentRunRequest(input);
  } catch (error) {
    const userVisibleMessage = getWorkflowAgentRequestValidationMessage(error);
    if (userVisibleMessage) throw new Error(userVisibleMessage);
    throw error;
  }
  const response = await withWorkflowAgentWebSearchRunner(runDesktopWorkflowAgentWebSearch, () =>
    runWorkflowAgentOrchestrator({
      ...request,
      requestOrigin: getDesktopRequestOrigin(),
      reasoningRunner: (reasoningInput) =>
        runDesktopWorkflowAgentReasoning({
          ...reasoningInput,
          model: reasoningInput.model ?? request.options?.plannerModel,
          modelConfigId: reasoningInput.modelConfigId ?? request.options?.plannerModelConfigId,
          providerId: reasoningInput.providerId ?? request.options?.plannerProviderId,
        }),
    })
  );

  return serializeWorkflowAgentRunResponse(response);
}
