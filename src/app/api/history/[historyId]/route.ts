import { NextRequest, NextResponse } from "next/server";
import { parseHistorySource, parseHistoryStatus, softDeleteHistoryItem, updateHistoryItem } from "@/lib/asset-history-store";
import type { HistoryUpdateInput } from "@/components/workflow/asset-history-types";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ historyId: string }>;
};

function sanitizeHistoryPatch(body: Record<string, unknown>): HistoryUpdateInput {
  const patch = { ...body } as HistoryUpdateInput;

  if ("status" in body) patch.status = parseHistoryStatus(body.status);
  if ("source" in body) patch.source = parseHistorySource(body.source);
  delete (patch as Record<string, unknown>).id;
  delete (patch as Record<string, unknown>).userId;
  delete (patch as Record<string, unknown>).canvasId;
  delete (patch as Record<string, unknown>).createdAt;

  return patch;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { historyId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const item = await updateHistoryItem(historyId, sanitizeHistoryPatch(body));

    if (!item) return NextResponse.json({ error: "history item not found" }, { status: 404 });
    return NextResponse.json({ item });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to update history item" }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { historyId } = await context.params;
    const item = await softDeleteHistoryItem(historyId);

    if (!item) return NextResponse.json({ error: "history item not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to delete history item" }, { status: 500 });
  }
}
