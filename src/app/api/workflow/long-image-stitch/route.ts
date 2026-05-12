import { NextRequest, NextResponse } from "next/server";
import { stitchLongPageImages } from "@/features/detail-page/services/longpage/LongPageStitcher";

export const runtime = "nodejs";

function normalizeImageUrls(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((url): url is string => typeof url === "string" && url.trim().length > 0)
    .map((url) => url.trim())
    .slice(0, 12);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const imageUrls = normalizeImageUrls(body.imageUrls);

    if (imageUrls.length === 0) {
      return NextResponse.json({ ok: false, error: "缺少可拼接的图片。" }, { status: 400 });
    }

    const url = await stitchLongPageImages(imageUrls, {
      pageType: "reference_replicate_longpage",
    });

    if (!url) {
      return NextResponse.json({ ok: false, error: "长图拼接没有返回结果。" }, { status: 500 });
    }

    return NextResponse.json({ ok: true, url });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "长图拼接失败。" },
      { status: 500 }
    );
  }
}
