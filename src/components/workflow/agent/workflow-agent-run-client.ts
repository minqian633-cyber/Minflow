import type { WorkflowAgentRunRequest } from "./agent-types";

export type WorkflowAgentRunClientInput = Pick<
  WorkflowAgentRunRequest,
  "message" | "canvasContext" | "conversation" | "options"
>;

export async function requestWorkflowAgentRun(input: WorkflowAgentRunClientInput): Promise<unknown> {
  const response = await fetch("/api/workflow-agent/run", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messageText =
      payload && typeof payload === "object" && typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : "Workflow agent request failed";
    throw new Error(messageText);
  }

  return payload;
}
