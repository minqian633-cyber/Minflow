import { NextResponse } from "next/server";
import { getCodexSidecarRegistry } from "@/lib/codex-sidecar/codex-runtime";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";
import { codexDiagnosticNow, logCodexDiagnosticDuration } from "@/lib/codex-sidecar/codex-diagnostics";

export const runtime = "nodejs";

function textField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const startedAt = codexDiagnosticNow();
    const projectId = assertSafeCanvasProjectId(textField(body.projectId));
    const sessionId = textField(body.sessionId);
    const diagnosticTraceId = textField(body.diagnosticTraceId);
    if (!sessionId) {
      return NextResponse.json({ error: "sessionId is required." }, { status: 400 });
    }

    const snapshot = await getCodexSidecarRegistry().start({
      projectId,
      sessionId,
      threadId: textField(body.threadId) || null,
      diagnosticTraceId,
    });
    logCodexDiagnosticDuration(diagnosticTraceId, "route.session.started", startedAt, {
      projectId,
      sessionId,
      status: snapshot.status,
      hasThreadId: Boolean(snapshot.threadId),
    });

    return NextResponse.json({ session: snapshot }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to start Codex session." },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const projectId = assertSafeCanvasProjectId(textField(body.projectId));
    getCodexSidecarRegistry().stop(projectId);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to stop Codex session." },
      { status: 400 }
    );
  }
}
