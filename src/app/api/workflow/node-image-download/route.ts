import { NextResponse } from "next/server";
import { saveWorkflowNodeImageDownload } from "@/lib/workflow-node-download-store";

export const runtime = "nodejs";

const imageFileNamePattern = /\.(avif|gif|jpe?g|png|svg|webp)$/i;

export async function POST(request: Request) {
  const diagnostics: {
    declaredMimeType?: string;
    sizeBytes?: number;
  } = {};

  try {
    const formData = await request.formData().catch(() => null);
    const file = formData?.get("file");
    const suggestedName = formData?.get("fileName");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "没有收到可保存的图片文件" }, { status: 400 });
    }

    diagnostics.declaredMimeType = file.type || undefined;
    diagnostics.sizeBytes = file.size;

    const fileName = typeof suggestedName === "string" && suggestedName.trim() ? suggestedName : file.name;
    const isImage = file.type.startsWith("image/") || imageFileNamePattern.test(fileName);
    if (!isImage) {
      return NextResponse.json({ error: "节点内容不是可下载的图片" }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    diagnostics.sizeBytes = bytes.length;
    if (bytes.length === 0) {
      return NextResponse.json({ error: "图片文件为空" }, { status: 400 });
    }

    const saved = await saveWorkflowNodeImageDownload({
      bytes,
      fileName,
      mimeType: file.type || null,
    });

    if (!saved) {
      return NextResponse.json({ error: "节点图片保存失败" }, { status: 400 });
    }

    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    console.warn("[workflow/node-image-download] failed to save node image", {
      ...diagnostics,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "节点图片保存失败" }, { status: 500 });
  }
}
