import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createHistoryItem, listHistory, parseHistoryMediaType, parseHistorySource, parseHistoryStatus } from "@/lib/asset-history-store";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ canvasId: string }>;
};

function parseNumber(value: string | null, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
}

function containsBase64(value: string) {
  return /data:image\/[^"'\\\s]+;base64,|;base64,/i.test(value);
}

function stripBase64(value: unknown): unknown {
  if (typeof value === "string") return containsBase64(value) ? "[data-url-removed]" : value;
  if (Array.isArray(value)) return value.map(stripBase64);
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(value)) next[key] = stripBase64(nestedValue);
    return next;
  }
  return value;
}

function listResponse(request: NextRequest, result: unknown) {
  let body = JSON.stringify(result);
  if (containsBase64(body)) {
    console.error("[history-api] stripped base64 from list response");
    body = JSON.stringify(stripBase64(result));
  }
  const etag = `"${createHash("sha1").update(body).digest("hex")}"`;

  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        "Cache-Control": "no-cache",
        ETag: etag,
      },
    });
  }

  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
      ETag: etag,
    },
  });
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { canvasId } = await context.params;
  const searchParams = request.nextUrl.searchParams;
  const result = await listHistory({
    canvasId,
    mediaType: parseHistoryMediaType(searchParams.get("mediaType")),
    page: parseNumber(searchParams.get("page"), 1),
    pageSize: parseNumber(searchParams.get("pageSize"), 60),
    limit: searchParams.has("limit") ? parseNumber(searchParams.get("limit"), 30) : undefined,
    cursor: searchParams.get("cursor"),
    sort: searchParams.get("sort") === "asc" ? "asc" : "desc",
  });

  return listResponse(request, result);
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { canvasId } = await context.params;
    const body = await request.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const mediaType = parseHistoryMediaType(typeof body.mediaType === "string" ? body.mediaType : null);
    const status = parseHistoryStatus(body.status);
    const source = parseHistorySource(body.source);

    if (!title) {
      return NextResponse.json({ error: "title is required" }, { status: 400 });
    }

    const item = await createHistoryItem({
      ...body,
      canvasId,
      title,
      mediaType,
      status,
      source,
    });

    return NextResponse.json({ item });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to create history item" }, { status: 500 });
  }
}
