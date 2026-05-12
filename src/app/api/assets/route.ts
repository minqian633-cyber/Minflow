import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createAsset, listAssets, parseAssetCategory, parseAssetMediaType, parseAssetScope } from "@/lib/asset-history-store";

export const runtime = "nodejs";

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
    console.error("[assets-api] stripped base64 from list response");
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

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const result = await listAssets({
    scope: searchParams.has("scope") ? parseAssetScope(searchParams.get("scope")) : undefined,
    category: parseAssetCategory(searchParams.get("category"), "all"),
    mediaType: parseAssetMediaType(searchParams.get("mediaType")) ?? undefined,
    q: searchParams.get("q") || "",
    page: parseNumber(searchParams.get("page"), 1),
    pageSize: parseNumber(searchParams.get("pageSize"), 40),
    limit: searchParams.has("limit") ? parseNumber(searchParams.get("limit"), 30) : undefined,
    cursor: searchParams.get("cursor"),
  });

  return listResponse(request, result);
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const mediaType = parseAssetMediaType(body.mediaType);
    const url = typeof body.url === "string" ? body.url.trim() : "";

    if (!name || !mediaType || !url) {
      return NextResponse.json({ error: "name, mediaType and url are required" }, { status: 400 });
    }

    const asset = await createAsset({
      ...body,
      name,
      mediaType,
      url,
    });

    return NextResponse.json({ item: asset });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to create asset" }, { status: 500 });
  }
}
