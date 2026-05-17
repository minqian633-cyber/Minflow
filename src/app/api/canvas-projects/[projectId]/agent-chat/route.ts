import { NextResponse } from "next/server";
import {
  deleteCanvasProjectAgentChatFile,
  readCanvasProjectAgentChatFile,
  writeCanvasProjectAgentChatFile,
} from "@/lib/canvas-project-agent-chat-store";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";

export const runtime = "nodejs";

type CanvasProjectAgentChatRouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

async function resolveProjectId(context: CanvasProjectAgentChatRouteContext) {
  const { projectId } = await context.params;
  return assertSafeCanvasProjectId(decodeURIComponent(projectId));
}

export async function GET(_request: Request, context: CanvasProjectAgentChatRouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    const agentChat = await readCanvasProjectAgentChatFile(projectId);

    return NextResponse.json({
      agentChat: agentChat ?? {
        version: 1,
        projectId,
        updatedAt: new Date().toISOString(),
        messages: [],
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to read canvas project agent chat." },
      { status: 400 }
    );
  }
}

export async function PUT(request: Request, context: CanvasProjectAgentChatRouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    const body = await request.json().catch(() => ({}));
    const agentChat = await writeCanvasProjectAgentChatFile(projectId, body.messages ?? []);

    return NextResponse.json({ agentChat });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save canvas project agent chat." },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, context: CanvasProjectAgentChatRouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    await deleteCanvasProjectAgentChatFile(projectId);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to delete canvas project agent chat." },
      { status: 400 }
    );
  }
}
