import { NextRequest, NextResponse } from "next/server";
import { parseUsageAction, recordAssetUse } from "@/lib/asset-history-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ assetId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { assetId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const canvasId = typeof body.canvasId === "string" ? body.canvasId : "canvas_001";
    const action = parseUsageAction(body.action);
    const usage = await recordAssetUse(assetId, canvasId, action);

    if (!usage) return NextResponse.json({ error: "asset not found" }, { status: 404 });
    return NextResponse.json({ item: usage });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to record asset usage" }, { status: 500 });
  }
}
