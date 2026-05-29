import { NextResponse } from "next/server";
import {
  deleteCodexSidecarChatFile,
  normalizeCodexSidecarChatFile,
  readCodexSidecarChatFile,
  writeCodexSidecarChatFile,
} from "@/lib/codex-sidecar/codex-chat-store";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

async function resolveProjectId(context: RouteContext) {
  const { projectId } = await context.params;
  return assertSafeCanvasProjectId(decodeURIComponent(projectId));
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    const codexChat = await readCodexSidecarChatFile(projectId);
    return NextResponse.json({
      codexChat: codexChat ?? normalizeCodexSidecarChatFile(projectId, {}),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to read Codex chat." },
      { status: 400 }
    );
  }
}

export async function PUT(request: Request, context: RouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    const body = await request.json().catch(() => ({}));
    const codexChat = await writeCodexSidecarChatFile(projectId, body.codexChat ?? body);
    return NextResponse.json({ codexChat });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save Codex chat." },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    await deleteCodexSidecarChatFile(projectId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to delete Codex chat." },
      { status: 400 }
    );
  }
}
