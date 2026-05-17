import { NextResponse } from "next/server";
import { deleteCanvasProjectAgentChatFile } from "@/lib/canvas-project-agent-chat-store";
import {
  assertSafeCanvasProjectId,
  deleteCanvasProjectFile,
  readCanvasProjectFile,
  writeCanvasProjectFile,
} from "@/lib/canvas-project-store";

export const runtime = "nodejs";

type CanvasProjectRouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

async function resolveProjectId(context: CanvasProjectRouteContext) {
  const { projectId } = await context.params;
  return assertSafeCanvasProjectId(decodeURIComponent(projectId));
}

export async function GET(_request: Request, context: CanvasProjectRouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    const project = await readCanvasProjectFile(projectId);

    if (!project) {
      return NextResponse.json({ error: "Canvas project not found." }, { status: 404 });
    }

    return NextResponse.json({ project: project.meta, document: project.document });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to read canvas project." },
      { status: 400 }
    );
  }
}

export async function PUT(request: Request, context: CanvasProjectRouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    const body = await request.json().catch(() => ({}));
    const existing = await readCanvasProjectFile(projectId);
    const rawDocument = body.document ?? existing?.document;

    if (!rawDocument) {
      return NextResponse.json({ error: "Canvas project document is required." }, { status: 400 });
    }

    const rawProject = body.project && typeof body.project === "object" ? body.project : {};
    const projectPatch = rawProject as {
      name?: unknown;
      createdAt?: unknown;
      updatedAt?: unknown;
      coverUrl?: unknown;
    };
    const project = await writeCanvasProjectFile({
      projectId,
      document: rawDocument,
      meta: {
        ...(typeof projectPatch.name === "string" ? { name: projectPatch.name } : {}),
        ...(typeof projectPatch.createdAt === "string" ? { createdAt: projectPatch.createdAt } : {}),
        ...(typeof projectPatch.updatedAt === "string" ? { updatedAt: projectPatch.updatedAt } : {}),
        ...(typeof projectPatch.coverUrl === "string" ? { coverUrl: projectPatch.coverUrl } : {}),
      },
    });

    return NextResponse.json({ project: project.meta, document: project.document });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save canvas project." },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, context: CanvasProjectRouteContext) {
  try {
    const projectId = await resolveProjectId(context);
    await deleteCanvasProjectFile(projectId);
    await deleteCanvasProjectAgentChatFile(projectId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to delete canvas project." },
      { status: 400 }
    );
  }
}
