import type { WorkflowArtifact, WorkflowCanvasNode } from "../workflow-types";
import { canUseDesktopAssetStorage, storeDesktopWorkflowImageSource } from "../desktop-asset-storage";

export type UploadedWorkflowImage = {
  sourceImageUrl: string;
  sourceImageName: string;
  sourceImageArtifactId?: string;
  sourceImageWidth?: number;
  sourceImageHeight?: number;
  mimeType?: string;
  sizeBytes?: number;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
};

export type PreparedPastedWorkflowImage = UploadedWorkflowImage & {
  status?: WorkflowCanvasNode["data"]["status"];
};

export type StableWorkflowImageUploadResult = {
  imageUrl: string;
  width?: number;
  height?: number;
  mimeType?: string;
  sizeBytes?: number;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
};

export function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(file.name);
}

export function getFirstImageFile(files: FileList | null): File | null {
  if (!files) return null;
  return Array.from(files).find(isImageFile) ?? null;
}

export function hasImageFileTransfer(dataTransfer: DataTransfer): boolean {
  const items = Array.from(dataTransfer.items ?? []);
  if (items.some((item) => item.kind === "file" && (!item.type || item.type.startsWith("image/")))) return true;
  return Boolean(getFirstImageFile(dataTransfer.files));
}

export function readImageDimensions(sourceImageUrl: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve, reject) => {
    const previewImage = new window.Image();

    previewImage.onerror = () => reject(new Error("image-size-read-failed"));
    previewImage.onload = () => {
      resolve({
        width: previewImage.naturalWidth || undefined,
        height: previewImage.naturalHeight || undefined,
      });
    };

    previewImage.src = sourceImageUrl;
  });
}

export async function readImageFile(file: File): Promise<UploadedWorkflowImage> {
  const uploaded = await uploadWorkflowStableImageSource(file, file.name);
  return {
    sourceImageUrl: uploaded.imageUrl,
    sourceImageName: file.name,
    sourceImageWidth: uploaded.width,
    sourceImageHeight: uploaded.height,
    mimeType: uploaded.mimeType,
    sizeBytes: uploaded.sizeBytes,
    mediaRef: uploaded.mediaRef,
    thumbnailUrl: uploaded.thumbnailUrl,
    thumbnailRef: uploaded.thumbnailRef,
    previewUrl: uploaded.previewUrl,
  };
}

export async function readImageUrlForCanvas(url: string, fileName: string): Promise<PreparedPastedWorkflowImage> {
  const dimensions: { width?: number; height?: number } = await readImageDimensions(url).catch(() => ({}));

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("asset-fetch-failed");
    const blob = await response.blob();
    const uploaded = await uploadWorkflowStableImageSource(blob, fileName);

    return {
      sourceImageUrl: uploaded.imageUrl,
      sourceImageName: fileName,
      sourceImageWidth: uploaded.width ?? dimensions.width,
      sourceImageHeight: uploaded.height ?? dimensions.height,
      mimeType: uploaded.mimeType,
      sizeBytes: uploaded.sizeBytes,
      mediaRef: uploaded.mediaRef,
      thumbnailUrl: uploaded.thumbnailUrl,
      thumbnailRef: uploaded.thumbnailRef,
      previewUrl: uploaded.previewUrl,
    };
  } catch {
    return {
      sourceImageUrl: "",
      sourceImageName: fileName,
      sourceImageWidth: dimensions.width,
      sourceImageHeight: dimensions.height,
      status: "error",
    };
  }
}

function readPositiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function readPayloadString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function safeWorkflowImageFileName(fileName: string | undefined, mimeType?: string) {
  const normalizedMime = mimeType?.split(";")[0]?.trim().toLowerCase();
  const extension =
    normalizedMime === "image/jpeg" || normalizedMime === "image/jpg"
      ? "jpg"
      : normalizedMime === "image/webp"
        ? "webp"
        : normalizedMime === "image/gif"
          ? "gif"
          : normalizedMime === "image/svg+xml"
            ? "svg"
            : normalizedMime === "image/avif"
              ? "avif"
              : "png";
  const baseName = (fileName || "image")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 100);
  const safeBaseName = baseName || "image";
  if (/\.(avif|gif|jpe?g|png|svg|webp)$/i.test(safeBaseName)) return safeBaseName;
  return `${safeBaseName}.${extension}`;
}

export async function uploadWorkflowStableImageSource(blob: Blob, fileName: string): Promise<StableWorkflowImageUploadResult> {
  const mimeType = blob.type || "image/png";
  const uploadBlob = blob.type ? blob : blob.slice(0, blob.size, mimeType);
  const safeFileName = safeWorkflowImageFileName(fileName, mimeType);

  if (canUseDesktopAssetStorage()) {
    const uploaded = await storeDesktopWorkflowImageSource(uploadBlob, safeFileName, mimeType);
    const dimensions: { width?: number; height?: number } = await readImageDimensions(uploaded.imageUrl).catch(() => ({}));

    return {
      imageUrl: uploaded.imageUrl,
      width: dimensions.width,
      height: dimensions.height,
      mimeType: uploaded.mimeType,
      sizeBytes: uploaded.sizeBytes,
      mediaRef: uploaded.mediaRef,
      thumbnailUrl: uploaded.thumbnailUrl,
      previewUrl: uploaded.previewUrl,
    };
  }

  const formData = new FormData();
  formData.set("file", uploadBlob, safeFileName);

  const response = await fetch("/api/workflow/stable-image-source", {
    method: "POST",
    body: formData,
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const imageUrl = readPayloadString(payload?.imageUrl);
  if (!response.ok || !imageUrl) {
    throw new Error(readPayloadString(payload?.error) ?? "image-stable-upload-failed");
  }

  return {
    imageUrl,
    width: readPositiveNumber(payload?.width),
    height: readPositiveNumber(payload?.height),
    mimeType: readPayloadString(payload?.mimeType),
    sizeBytes: readPositiveNumber(payload?.sizeBytes),
    mediaRef: readPayloadString(payload?.mediaRef),
    thumbnailUrl: readPayloadString(payload?.thumbnailUrl),
    thumbnailRef: readPayloadString(payload?.thumbnailRef),
    previewUrl: readPayloadString(payload?.previewUrl),
  };
}

export function getWorkflowImageArtifactId(node: WorkflowCanvasNode, image: UploadedWorkflowImage) {
  return image.sourceImageArtifactId || `artifact-${node.id}-image-current`;
}

export function buildWorkflowImageArtifact(node: WorkflowCanvasNode, image: UploadedWorkflowImage): WorkflowArtifact {
  const artifactId = getWorkflowImageArtifactId(node, image);
  const metadata: Record<string, unknown> = {
    storage: image.mediaRef ? "asset-media" : "url",
  };
  if (image.mediaRef) metadata.mediaRef = image.mediaRef;
  if (image.thumbnailUrl) metadata.thumbnailUrl = image.thumbnailUrl;
  if (image.thumbnailRef) metadata.thumbnailRef = image.thumbnailRef;
  if (image.previewUrl) metadata.previewUrl = image.previewUrl;
  if (image.mimeType) metadata.mimeType = image.mimeType;
  if (image.sizeBytes) metadata.sizeBytes = image.sizeBytes;

  return {
    id: artifactId,
    kind: "image",
    label: image.sourceImageName || node.data.title,
    createdAt: new Date().toISOString(),
    sourceNodeId: node.id,
    sourceOutputId: "image",
    url: image.sourceImageUrl,
    mimeType: image.mimeType,
    width: image.sourceImageWidth,
    height: image.sourceImageHeight,
    metadata,
  };
}
