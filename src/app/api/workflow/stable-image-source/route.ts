import { NextResponse } from "next/server";
import { storeAssetOriginal } from "@/lib/asset-media-store";

export const runtime = "nodejs";

const MAX_STABLE_IMAGE_SOURCE_BYTES = 64 * 1024 * 1024;
const imageFileNamePattern = /\.(avif|gif|jpe?g|png|svg|webp)$/i;

const imageMimeByExtension: Record<string, string> = {
  avif: "image/avif",
  gif: "image/gif",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
};

function inferImageMimeType(file: File) {
  const declaredType = file.type.split(";")[0]?.trim().toLowerCase();
  if (declaredType?.startsWith("image/")) return declaredType;

  const extension = file.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  return extension ? imageMimeByExtension[extension] : undefined;
}

export async function POST(request: Request) {
  const diagnostics: {
    declaredMimeType?: string;
    inferredMimeType?: string;
    sizeBytes?: number;
  } = {};

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "file is required" }, { status: 400 });
    }

    diagnostics.declaredMimeType = file.type || undefined;
    diagnostics.sizeBytes = file.size;

    const mimeType = inferImageMimeType(file);
    diagnostics.inferredMimeType = mimeType;
    const isImage = Boolean(mimeType) || imageFileNamePattern.test(file.name);
    if (!isImage) {
      return NextResponse.json({ error: "当前图片无法读取，请重新生成或保存为画布资产后再操作。" }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    diagnostics.sizeBytes = bytes.length;
    if (bytes.length === 0) {
      return NextResponse.json({ error: "当前图片无法读取，请重新生成或保存为画布资产后再操作。" }, { status: 400 });
    }
    if (bytes.length > MAX_STABLE_IMAGE_SOURCE_BYTES) {
      return NextResponse.json({ error: "当前图片过大，请先降低图片尺寸后再操作。" }, { status: 413 });
    }

    const stored = await storeAssetOriginal(bytes, mimeType || file.type || "application/octet-stream");
    if (!stored.url) {
      return NextResponse.json({ error: "当前图片无法读取，请重新生成或保存为画布资产后再操作。" }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      imageUrl: stored.url,
      width: stored.width,
      height: stored.height,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
      mediaRef: stored.mediaRef,
      thumbnailUrl: stored.thumbnailUrl,
      thumbnailRef: stored.thumbnailRef,
      previewUrl: stored.previewUrl,
    });
  } catch (error) {
    console.warn("[workflow/stable-image-source] failed to persist stable image source", {
      ...diagnostics,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "当前图片无法读取，请重新生成或保存为画布资产后再操作。" }, { status: 500 });
  }
}
