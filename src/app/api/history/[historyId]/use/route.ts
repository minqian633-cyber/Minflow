import { NextRequest, NextResponse } from "next/server";
import { recordHistoryUse } from "@/lib/asset-history-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ historyId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { historyId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const canvasId = typeof body.canvasId === "string" ? body.canvasId : "canvas_001";
    const usage = await recordHistoryUse(historyId, canvasId);

    if (!usage) return NextResponse.json({ error: "history item not found" }, { status: 404 });
    return NextResponse.json({ item: usage });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to record history usage" }, { status: 500 });
  }
}
