import { NextResponse } from "next/server";
import { createCanvasProjectFile, listCanvasProjectFiles } from "@/lib/canvas-project-store";

export const runtime = "nodejs";

export async function GET() {
  try {
    const projects = await listCanvasProjectFiles();
    return NextResponse.json({ projects });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to read canvas projects." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "未命名项目";
    const project = await createCanvasProjectFile(name);

    return NextResponse.json({ project: project.meta, document: project.document });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create canvas project." },
      { status: 500 }
    );
  }
}
