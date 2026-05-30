import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { assertSafeCanvasProjectId } from "@/lib/canvas-project-store";
import { getCodexSidecarGeneratedImagesDirs } from "@/lib/codex-sidecar/codex-settings";
import { getCodexSidecarWorkspaceDir } from "@/lib/codex-sidecar/codex-workspace";

export const runtime = "nodejs";

const MAX_CODEX_IMAGE_BYTES = 32 * 1024 * 1024;
const SUPPORTED_IMAGE_EXTENSIONS = new Set([".avif", ".gif", ".jpg", ".jpeg", ".png", ".webp"]);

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

function isAllowedCodexImagePath(projectId: string, filePath: string) {
  const workspaceDir = getCodexSidecarWorkspaceDir(projectId);
  return isPathInside(workspaceDir, filePath) || getCodexSidecarGeneratedImagesDirs().some((dir) => isPathInside(dir, filePath));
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

  if (!isAllowedCodexImagePath(projectId, resolvedPath)) {
    throw new Error("Codex image path is outside the allowed Minflow/Codex image folders.");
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

async function readLatestSiblingCodexImage(projectId: string, savedPath: string) {
  const resolvedPath = path.resolve(savedPath);
  const parentDir = path.dirname(resolvedPath);
  if (!getCodexSidecarGeneratedImagesDirs().some((dir) => isPathInside(dir, parentDir))) {
    throw new Error("Codex image fallback is only available for Codex generated image folders.");
  }
  if (!isAllowedCodexImagePath(projectId, parentDir)) {
    throw new Error("Codex image fallback folder is outside the allowed Minflow/Codex image folders.");
  }

  const { readdir } = await import("node:fs/promises");
  const entries = await readdir(parentDir, { withFileTypes: true });
  const candidates = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && SUPPORTED_IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
      .map(async (entry) => {
        const filePath = path.join(parentDir, entry.name);
        const fileStat = await stat(filePath).catch(() => null);
        return fileStat?.isFile() ? { filePath, mtimeMs: fileStat.mtimeMs } : null;
      })
  );
  const latest = candidates
    .filter((candidate): candidate is { filePath: string; mtimeMs: number } => Boolean(candidate))
    .sort((first, second) => second.mtimeMs - first.mtimeMs)[0];
  if (!latest) throw new Error("Codex image file is missing and no sibling generated image was found.");
  return readSavedImage(projectId, latest.filePath);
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

    const image = existsSync(path.isAbsolute(savedPath) ? savedPath : path.resolve(getCodexSidecarWorkspaceDir(projectId), savedPath))
      ? await readSavedImage(projectId, savedPath)
      : path.isAbsolute(savedPath)
        ? await readLatestSiblingCodexImage(projectId, savedPath)
        : await readSavedImage(projectId, savedPath);

    return NextResponse.json(image, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load Codex image." },
      { status: 400 }
    );
  }
}
