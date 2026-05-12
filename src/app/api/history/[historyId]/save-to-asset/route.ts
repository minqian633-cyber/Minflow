import { NextRequest, NextResponse } from "next/server";
import { saveHistoryToAsset } from "@/lib/asset-history-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ historyId: string }>;
};

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const { historyId } = await context.params;
    const asset = await saveHistoryToAsset(historyId);

    if (!asset) return NextResponse.json({ error: "history item not found" }, { status: 404 });
    return NextResponse.json({ item: asset });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to save history to asset" }, { status: 500 });
  }
}
