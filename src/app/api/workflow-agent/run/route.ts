import { NextRequest, NextResponse } from "next/server";
import { runReasoning } from "@/lib/comfly";
import {
  getWorkflowAgentRequestValidationMessage,
  parseWorkflowAgentRunRequest,
  serializeWorkflowAgentRunResponse,
  summarizeWorkflowAgentSchemaError,
} from "@/lib/workflow-agent/agent-schemas";
import { runWorkflowAgentOrchestrator } from "@/lib/workflow-agent/agent-orchestrator";

export const runtime = "nodejs";
const DEV_LOG_ENABLED = process.env.NODE_ENV === "development";

function getRequestOrigin(request: NextRequest) {
  const proto = request.headers.get("x-forwarded-proto") || "http";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  return host ? `${proto}://${host}` : request.nextUrl.origin;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const input = parseWorkflowAgentRunRequest(body);

    const response = await runWorkflowAgentOrchestrator({
      ...input,
      requestOrigin: getRequestOrigin(request),
      reasoningRunner: (reasoningInput) =>
        runReasoning({
          ...reasoningInput,
          model: reasoningInput.model ?? input.options?.plannerModel,
          modelConfigId: reasoningInput.modelConfigId ?? input.options?.plannerModelConfigId,
          providerId: reasoningInput.providerId ?? input.options?.plannerProviderId,
        }),
    });
    return NextResponse.json(serializeWorkflowAgentRunResponse(response));
  } catch (error) {
    if (DEV_LOG_ENABLED) {
      console.warn("[workflow-agent]", {
        event: "request_rejected",
        rejectedReason: summarizeWorkflowAgentSchemaError(error),
      });
    }
    const userVisibleError =
      getWorkflowAgentRequestValidationMessage(error) ??
      (error instanceof Error ? error.message : "Workflow agent request failed");
    return NextResponse.json(
      {
        error: userVisibleError,
      },
      { status: 400 }
    );
  }
}
