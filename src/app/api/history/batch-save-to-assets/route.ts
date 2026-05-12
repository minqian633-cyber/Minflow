import { NextRequest, NextResponse } from "next/server";
import { batchSaveHistoryToAssets } from "@/lib/asset-history-store";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const ids = Array.isArray(body.ids) ? body.ids.filter((id: unknown): id is string => typeof id === "string") : [];

    if (!ids.length) return NextResponse.json({ error: "ids are required" }, { status: 400 });

    const items = await batchSaveHistoryToAssets(ids);
    return NextResponse.json({ items });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to batch save history" }, { status: 500 });
  }
}
