import { NextRequest, NextResponse } from "next/server";
import { parseWorkflowAgentRunRequest, serializeWorkflowAgentRunResponse, summarizeWorkflowAgentSchemaError } from "@/lib/workflow-agent/agent-schemas";
import { runWorkflowAgentOrchestrator } from "@/lib/workflow-agent/agent-orchestrator";

export const runtime = "nodejs";
const DEV_LOG_ENABLED = process.env.NODE_ENV === "development";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const input = parseWorkflowAgentRunRequest(body);

    const response = await runWorkflowAgentOrchestrator(input);
    return NextResponse.json(serializeWorkflowAgentRunResponse(response));
  } catch (error) {
    if (DEV_LOG_ENABLED) {
      console.warn("[workflow-agent]", {
        event: "request_rejected",
        rejectedReason: summarizeWorkflowAgentSchemaError(error),
      });
    }
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Workflow agent request failed",
      },
      { status: 400 }
    );
  }
}
