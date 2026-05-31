import { NextResponse } from "next/server";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";
import { getCodexSidecarRegistry } from "@/lib/codex-sidecar/codex-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const projectId = assertSafeCanvasProjectId(url.searchParams.get("projectId") ?? "");
    const models = await getCodexSidecarRegistry().listModels(projectId);
    return NextResponse.json({ models }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list Codex models." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
}
