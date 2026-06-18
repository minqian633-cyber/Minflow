import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { runReasoning } from "@/lib/comfly";
import { parseWorkflowAgentRunRequest, serializeWorkflowAgentRunResponse, summarizeWorkflowAgentSchemaError } from "@/lib/workflow-agent/agent-schemas";
import { runWorkflowAgentOrchestrator } from "@/lib/workflow-agent/agent-orchestrator";
import { withWorkflowAgentReasoningRunner } from "@/lib/workflow-agent/reasoning-runtime";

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

    const response = await withWorkflowAgentReasoningRunner(runReasoning, () =>
      runWorkflowAgentOrchestrator({
        ...input,
        requestOrigin: getRequestOrigin(request),
      })
    );
    return NextResponse.json(serializeWorkflowAgentRunResponse(response));
  } catch (error) {
    if (DEV_LOG_ENABLED) {
      console.warn("[workflow-agent]", {
        event: "request_rejected",
        rejectedReason: summarizeWorkflowAgentSchemaError(error),
      });
    }
    const userVisibleError =
      error instanceof ZodError
        ? "Agent 请求参数校验失败，请重新选择图片或减少图片数量后再试。"
        : error instanceof Error
          ? error.message
          : "Workflow agent request failed";
    return NextResponse.json(
      {
        error: userVisibleError,
      },
      { status: 400 }
    );
  }
}
