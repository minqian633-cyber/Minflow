import { NextResponse } from "next/server";
import { getHistoryItem } from "@/lib/asset-history-store";
import { copyHistoryMediaToDownloads, historyMediaUrlToRef } from "@/lib/history-media-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ historyId: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { historyId } = await context.params;
    const item = await getHistoryItem(historyId);

    if (!item || item.isDeleted) {
      return NextResponse.json({ error: "找不到这条历史记录" }, { status: 404 });
    }

    if (item.mediaType !== "image" || item.status !== "success") {
      return NextResponse.json({ error: "这条历史不是可下载图片" }, { status: 400 });
    }

    const ref = item.mediaRef ?? historyMediaUrlToRef(item.url);
    if (!ref) {
      return NextResponse.json({ error: "这条历史图片没有本地原图" }, { status: 400 });
    }

    const saved = await copyHistoryMediaToDownloads(ref, item.title || item.id);
    if (!saved) {
      return NextResponse.json({ error: "历史图片保存失败" }, { status: 400 });
    }

    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    console.warn("[history/download] failed to save history image", {
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "历史图片保存失败" }, { status: 500 });
  }
}
