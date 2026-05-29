import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";
import { getCodexSidecarWorkspaceDir } from "@/lib/codex-sidecar/codex-workspace";

export const runtime = "nodejs";

const MAX_CODEX_IMAGE_BYTES = 32 * 1024 * 1024;

function textField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function mimeTypeForPath(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".avif") return "image/avif";
  if (ext === ".svg") return "image/svg+xml";
  return "image/png";
}

function isPathInside(parent: string, child: string) {
  const normalizedParent = path.resolve(parent).toLowerCase();
  const normalizedChild = path.resolve(child).toLowerCase();
  return normalizedChild === normalizedParent || normalizedChild.startsWith(`${normalizedParent}${path.sep}`);
}

function normalizeResultDataUrl(result: string) {
  if (result.startsWith("data:image/")) return result;
  const cleanResult = result.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanResult)) {
    throw new Error("Codex image result is not valid base64.");
  }
  return `data:image/png;base64,${cleanResult}`;
}

async function readSavedImage(projectId: string, savedPath: string) {
  const workspaceDir = getCodexSidecarWorkspaceDir(projectId);
  const resolvedPath = path.isAbsolute(savedPath) ? path.resolve(savedPath) : path.resolve(workspaceDir, savedPath);

  if (!isPathInside(workspaceDir, resolvedPath)) {
    throw new Error("Codex image path is outside the project workspace.");
  }

  const fileStat = await stat(resolvedPath);
  if (!fileStat.isFile()) throw new Error("Codex image path is not a file.");
  if (fileStat.size > MAX_CODEX_IMAGE_BYTES) throw new Error("Codex image is too large.");

  const bytes = await readFile(resolvedPath);
  const mimeType = mimeTypeForPath(resolvedPath);
  return {
    dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}`,
    fileName: path.basename(resolvedPath),
    mimeType,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const projectId = assertSafeCanvasProjectId(textField(body.projectId));
    const result = textField(body.result);
    const savedPath = textField(body.savedPath);

    if (result) {
      return NextResponse.json(
        {
          dataUrl: normalizeResultDataUrl(result),
          fileName: "codex-generated.png",
          mimeType: "image/png",
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (!savedPath) {
      return NextResponse.json({ error: "Codex image result is missing." }, { status: 400 });
    }

    return NextResponse.json(await readSavedImage(projectId, savedPath), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load Codex image." },
      { status: 400 }
    );
  }
}
