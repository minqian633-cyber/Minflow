import { NextRequest, NextResponse } from "next/server";
import { readHistoryMediaFile } from "@/lib/history-media-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  const ref = path.join("/");
  const media = await readHistoryMediaFile(ref, { imageOnly: true });

  if (!media) {
    return new NextResponse(null, { status: 404 });
  }

  const etag = `"${media.etag}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
        ETag: etag,
        ...(media.mtime ? { "Last-Modified": media.mtime.toUTCString() } : {}),
      },
    });
  }

  return new NextResponse(media.bytes, {
    headers: {
      "Content-Type": media.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: etag,
      ...(media.mtime ? { "Last-Modified": media.mtime.toUTCString() } : {}),
    },
  });
}
