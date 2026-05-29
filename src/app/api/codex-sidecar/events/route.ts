import { NextResponse } from "next/server";
import { getCodexSidecarRegistry } from "@/lib/codex-sidecar/codex-runtime";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const projectId = assertSafeCanvasProjectId(url.searchParams.get("projectId") ?? "");
    const cursor = Number(url.searchParams.get("cursor") ?? "0");
    const registry = getCodexSidecarRegistry();
    const normalizedCursor = Number.isFinite(cursor) ? cursor : 0;
    const events = normalizedCursor < 0 ? [] : registry.events(projectId, normalizedCursor);
    const session = registry.snapshot(projectId);
    const latestEventId =
      "latestEventId" in registry && typeof registry.latestEventId === "function"
        ? registry.latestEventId(projectId)
        : (registry.events(projectId, 0).at(-1)?.id ?? 0);

    return NextResponse.json(
      {
        events,
        session,
        cursor: normalizedCursor < 0 ? latestEventId : events.at(-1)?.id ?? normalizedCursor,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to read Codex events." },
      { status: 400 }
    );
  }
}
