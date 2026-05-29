import { NextResponse } from "next/server";
import { detectCodexSidecar } from "@/lib/codex-sidecar/codex-runtime";

export const runtime = "nodejs";

export async function GET() {
  try {
    const info = await detectCodexSidecar();
    return NextResponse.json({ info }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      {
        info: {
          found: false,
          path: null,
          version: null,
          error: error instanceof Error ? error.message : "Failed to detect Codex CLI.",
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
