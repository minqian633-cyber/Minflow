import { NextRequest, NextResponse } from "next/server";
import { softDeleteAsset, updateAsset } from "@/lib/asset-history-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ assetId: string }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { assetId } = await context.params;
    const body = await request.json();
    const asset = await updateAsset(assetId, body);

    if (!asset) return NextResponse.json({ error: "asset not found" }, { status: 404 });
    return NextResponse.json({ item: asset });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to update asset" }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { assetId } = await context.params;
    const asset = await softDeleteAsset(assetId);

    if (!asset) return NextResponse.json({ error: "asset not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to delete asset" }, { status: 500 });
  }
}
