import { NextResponse } from "next/server";
import { getAssetItem } from "@/lib/asset-history-store";
import { assetMediaUrlToRef, copyAssetMediaToDownloads } from "@/lib/asset-media-store";
import { copyHistoryMediaToDownloads, historyMediaUrlToRef } from "@/lib/history-media-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ assetId: string }>;
};

export async function POST(_request: Request, context: RouteContext) {
  try {
    const { assetId } = await context.params;
    const asset = await getAssetItem(assetId);

    if (!asset || asset.isDeleted) {
      return NextResponse.json({ error: "找不到这个资产" }, { status: 404 });
    }

    if (asset.mediaType !== "image") {
      return NextResponse.json({ error: "这个资产不是可下载图片" }, { status: 400 });
    }

    const assetRef = asset.mediaRef ?? assetMediaUrlToRef(asset.url);
    const historyRef = historyMediaUrlToRef(asset.url);
    const saved = assetRef
      ? await copyAssetMediaToDownloads(assetRef, asset.name || asset.id)
      : historyRef
        ? await copyHistoryMediaToDownloads(historyRef, asset.name || asset.id)
        : null;

    if (!saved) {
      return NextResponse.json({ error: "资产图片没有可保存的本地原图" }, { status: 400 });
    }

    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    console.warn("[assets/download] failed to save asset image", {
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "资产图片保存失败" }, { status: 500 });
  }
}
