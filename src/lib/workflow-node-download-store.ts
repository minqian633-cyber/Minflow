import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve, sep } from "node:path";
import { DEFAULT_MINFLOW_IMAGE_ROOT } from "@/lib/history-media-store";

function readRuntimeEnv(name: string) {
  return process.env[name];
}

const NODE_DOWNLOAD_DIR =
  readRuntimeEnv("MINFLOW_NODE_DOWNLOAD_DIR") || join(readRuntimeEnv("MINFLOW_IMAGE_ROOT") || DEFAULT_MINFLOW_IMAGE_ROOT, "node-downloads");

const imageFileExtensionPattern = /\.(avif|gif|jpe?g|png|svg|webp)$/i;

const mimeExtension: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/avif": "avif",
};

function formatDownloadTimestamp(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
}

function sanitizeDownloadStem(value?: string | null) {
  const stem = basename(value || "node-image", extname(value || ""))
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 80);

  return stem || "node-image";
}

function getDownloadExtension(fileName?: string | null, mimeType?: string | null) {
  const fileExtension = extname(fileName || "").toLowerCase();
  if (fileExtension && imageFileExtensionPattern.test(fileExtension)) return fileExtension;

  const mimeExtensionName = mimeType ? mimeExtension[mimeType.toLowerCase()] : undefined;
  return mimeExtensionName ? `.${mimeExtensionName}` : ".png";
}

export async function saveWorkflowNodeImageDownload(input: { bytes: Buffer; fileName?: string | null; mimeType?: string | null }) {
  await mkdir(NODE_DOWNLOAD_DIR, { recursive: true });

  const fileName = `${formatDownloadTimestamp()}-${sanitizeDownloadStem(input.fileName)}${getDownloadExtension(input.fileName, input.mimeType)}`;
  const downloadRoot = resolve(NODE_DOWNLOAD_DIR);
  const outputPath = resolve(downloadRoot, fileName);

  if (outputPath !== downloadRoot && !outputPath.startsWith(downloadRoot + sep)) return null;

  await writeFile(outputPath, input.bytes);
  return {
    fileName,
    filePath: outputPath,
    sizeBytes: input.bytes.length,
  };
}
