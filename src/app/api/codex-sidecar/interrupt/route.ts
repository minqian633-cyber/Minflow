import { NextResponse } from "next/server";
import { getCodexSidecarRegistry } from "@/lib/codex-sidecar/codex-runtime";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const projectId = assertSafeCanvasProjectId(typeof body.projectId === "string" ? body.projectId : "");
    await getCodexSidecarRegistry().interrupt(projectId);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to interrupt Codex turn." },
      { status: 400 }
    );
  }
}
