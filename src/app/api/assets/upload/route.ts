import { NextRequest, NextResponse } from "next/server";
import { parseAssetCategory, saveUploadedAsset } from "@/lib/asset-history-store";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ success: true, warmed: true });
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const categoryValue = formData.get("category");
    const category = typeof categoryValue === "string" ? parseAssetCategory(categoryValue) : undefined;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file is required" }, { status: 400 });
    }

    const asset = await saveUploadedAsset(file, category);
    return NextResponse.json({ item: asset });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to upload asset" }, { status: 500 });
  }
}
