import { isStableCanvasAssetUrl, isTransientCanvasAssetUrl } from "./canvas-assets";
import { canUseDesktopAssetStorage, storeDesktopWorkflowImageSource } from "./desktop-asset-storage";
import { getWorkflowAsset, type StoredWorkflowAsset } from "./workflow-storage";
import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowImageParams, WorkflowNodeReference } from "./workflow-types";

export const WORKFLOW_IMAGE_SOURCE_UNAVAILABLE_MESSAGE = "当前图片无法读取，请重新生成或保存为画布资产后再操作。";

const STABLE_IMAGE_SOURCE_UPLOAD_ENDPOINT = "/api/workflow/stable-image-source";

type StableImageSourceUploadResult = {
  imageUrl: string;
  width?: number;
  height?: number;
  mimeType?: string;
  sizeBytes?: number;
  mediaRef?: string;
};

type StableImageSourceUploadInput = {
  blob: Blob;
  fileName: string;
};

export type WorkflowImageStableSourceResolution = {
  imageUrl: string;
  sourceImageName?: string;
  sourceImageArtifactId?: string;
  sourceImageWidth?: number;
  sourceImageHeight?: number;
  mediaRef?: string;
  changed: boolean;
};

export type WorkflowImageStableSourceDependencies = {
  getAsset?: (id: string) => Promise<StoredWorkflowAsset | null>;
  fetchBlob?: (url: string) => Promise<Blob>;
  uploadStableSource?: (input: StableImageSourceUploadInput) => Promise<StableImageSourceUploadResult>;
};

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readPositiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function isImageArtifact(artifact: WorkflowArtifact): artifact is WorkflowArtifact & { kind: "image" } {
  return artifact.kind === "image";
}

export function isStableWorkflowImageSourceUrl(url?: string | null) {
  return isStableCanvasAssetUrl(url);
}

function inferMimeTypeFromFileName(fileName: string) {
  const extension = fileName.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  if (extension === "gif") return "image/gif";
  if (extension === "svg") return "image/svg+xml";
  if (extension === "avif") return "image/avif";
  return undefined;
}

function extensionForMimeType(mimeType?: string) {
  const normalized = mimeType?.split(";")[0]?.trim().toLowerCase();
  if (normalized === "image/jpeg" || normalized === "image/jpg") return "jpg";
  if (normalized === "image/png") return "png";
  if (normalized === "image/webp") return "webp";
  if (normalized === "image/gif") return "gif";
  if (normalized === "image/svg+xml") return "svg";
  if (normalized === "image/avif") return "avif";
  return "png";
}

function createSafeSourceFileName(fileName: string | undefined, blobType?: string) {
  const baseName = (fileName || "workflow-image")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 100);
  const safeBaseName = baseName || "workflow-image";
  if (/\.(avif|gif|jpe?g|png|svg|webp)$/i.test(safeBaseName)) return safeBaseName;
  return `${safeBaseName}.${extensionForMimeType(blobType)}`;
}

function findPrimaryImageArtifact(node: WorkflowCanvasNode, params: WorkflowImageParams) {
  const imageArtifacts = (node.data.artifacts ?? []).filter(isImageArtifact);
  if (params.sourceImageArtifactId) {
    const matchingArtifact = imageArtifacts.find((artifact) => artifact.id === params.sourceImageArtifactId);
    if (matchingArtifact) return matchingArtifact;
  }

  const sourceImageUrl = readString(params.sourceImageUrl);
  if (sourceImageUrl) {
    const matchingUrlArtifact = imageArtifacts.find((artifact) => readString(artifact.url) === sourceImageUrl);
    if (matchingUrlArtifact) return matchingUrlArtifact;
  }

  return imageArtifacts[0];
}

function getStableUrlFromNode(params: WorkflowImageParams, artifact?: WorkflowArtifact) {
  const sourceImageUrl = readString(params.sourceImageUrl);
  if (isStableWorkflowImageSourceUrl(sourceImageUrl)) return sourceImageUrl;

  const artifactUrl = readString(artifact?.url);
  return isStableWorkflowImageSourceUrl(artifactUrl) ? artifactUrl : undefined;
}

async function defaultFetchBlob(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(WORKFLOW_IMAGE_SOURCE_UNAVAILABLE_MESSAGE);
  return response.blob();
}

async function defaultUploadStableSource(input: StableImageSourceUploadInput): Promise<StableImageSourceUploadResult> {
  const mimeType = input.blob.type || inferMimeTypeFromFileName(input.fileName) || "image/png";
  const uploadBlob = input.blob.type ? input.blob : input.blob.slice(0, input.blob.size, mimeType);
  const fileName = createSafeSourceFileName(input.fileName, mimeType);

  if (canUseDesktopAssetStorage()) {
    const uploaded = await storeDesktopWorkflowImageSource(uploadBlob, fileName, mimeType);
    return {
      imageUrl: uploaded.imageUrl,
      mimeType: uploaded.mimeType ?? mimeType,
      sizeBytes: uploaded.sizeBytes,
      mediaRef: uploaded.mediaRef,
    };
  }

  const formData = new FormData();
  formData.set("file", uploadBlob, fileName);

  const response = await fetch(STABLE_IMAGE_SOURCE_UPLOAD_ENDPOINT, {
    method: "POST",
    body: formData,
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const imageUrl = readString(payload?.imageUrl);
  if (!response.ok || !imageUrl) {
    throw new Error(readString(payload?.error) ?? WORKFLOW_IMAGE_SOURCE_UNAVAILABLE_MESSAGE);
  }

  return {
    imageUrl,
    width: readPositiveNumber(payload?.width),
    height: readPositiveNumber(payload?.height),
    mimeType: readString(payload?.mimeType),
    sizeBytes: readPositiveNumber(payload?.sizeBytes),
    mediaRef: readString(payload?.mediaRef),
  };
}

async function readArtifactBlob(
  artifactId: string | undefined,
  getAsset: (id: string) => Promise<StoredWorkflowAsset | null>
) {
  if (!artifactId) return null;
  return getAsset(artifactId).catch(() => null);
}

function createResolution(input: {
  node: WorkflowCanvasNode;
  params: WorkflowImageParams;
  stableUrl: string;
  artifactId?: string;
  sourceName?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  mediaRef?: string;
}) {
  const currentUrl = readString(input.params.sourceImageUrl);
  const currentName = readString(input.params.sourceImageName);
  const currentArtifactId = readString(input.params.sourceImageArtifactId);
  const artifact = findPrimaryImageArtifact(input.node, input.params);
  const artifactUrl = readString(artifact?.url);
  const sourceImageName = input.sourceName ?? currentName ?? artifact?.label ?? input.node.data.title;
  const sourceImageWidth = input.sourceWidth ?? readPositiveNumber(input.params.sourceImageWidth) ?? readPositiveNumber(artifact?.width);
  const sourceImageHeight = input.sourceHeight ?? readPositiveNumber(input.params.sourceImageHeight) ?? readPositiveNumber(artifact?.height);
  const sourceImageArtifactId = input.artifactId ?? currentArtifactId ?? artifact?.id;
  const shouldPatchArtifact =
    Boolean(sourceImageArtifactId) && (!artifactUrl || artifactUrl !== input.stableUrl || isTransientCanvasAssetUrl(artifactUrl));

  return {
    imageUrl: input.stableUrl,
    sourceImageName,
    sourceImageArtifactId,
    sourceImageWidth,
    sourceImageHeight,
    mediaRef: input.mediaRef,
    changed:
      currentUrl !== input.stableUrl ||
      currentName !== sourceImageName ||
      currentArtifactId !== sourceImageArtifactId ||
      (!input.params.sourceImageWidth && Boolean(sourceImageWidth)) ||
      (!input.params.sourceImageHeight && Boolean(sourceImageHeight)) ||
      shouldPatchArtifact,
  } satisfies WorkflowImageStableSourceResolution;
}

export async function ensureWorkflowImageStableSourceUrl(
  node: WorkflowCanvasNode,
  dependencies: WorkflowImageStableSourceDependencies = {}
) {
  if (node.data.kind !== "image") {
    throw new Error(WORKFLOW_IMAGE_SOURCE_UNAVAILABLE_MESSAGE);
  }

  const params = node.data.params as WorkflowImageParams;
  const artifact = findPrimaryImageArtifact(node, params);
  const artifactId = readString(params.sourceImageArtifactId) ?? artifact?.id;
  const stableUrl = getStableUrlFromNode(params, artifact);

  if (stableUrl) {
    return createResolution({
      node,
      params,
      stableUrl,
      artifactId,
      sourceName: readString(params.sourceImageName) ?? artifact?.label,
      sourceWidth: readPositiveNumber(params.sourceImageWidth) ?? readPositiveNumber(artifact?.width),
      sourceHeight: readPositiveNumber(params.sourceImageHeight) ?? readPositiveNumber(artifact?.height),
    });
  }

  const getAsset = dependencies.getAsset ?? getWorkflowAsset;
  const fetchBlob = dependencies.fetchBlob ?? defaultFetchBlob;
  const uploadStableSource = dependencies.uploadStableSource ?? defaultUploadStableSource;
  const artifactAsset = await readArtifactBlob(artifactId, getAsset);
  let blob = artifactAsset?.blob ?? null;
  const fileName = artifactAsset?.fileName ?? readString(params.sourceImageName) ?? artifact?.label ?? node.data.title;
  let sourceWidth = readPositiveNumber(artifactAsset?.width) ?? readPositiveNumber(params.sourceImageWidth) ?? readPositiveNumber(artifact?.width);
  let sourceHeight = readPositiveNumber(artifactAsset?.height) ?? readPositiveNumber(params.sourceImageHeight) ?? readPositiveNumber(artifact?.height);
  const transientUrls = [readString(params.sourceImageUrl), readString(artifact?.url)].filter(
    (url): url is string => Boolean(url) && isTransientCanvasAssetUrl(url)
  );

  if (!blob && transientUrls[0]) {
    blob = await fetchBlob(transientUrls[0]).catch(() => null);
  }

  if (!blob || blob.size <= 0) {
    throw new Error(WORKFLOW_IMAGE_SOURCE_UNAVAILABLE_MESSAGE);
  }

  const uploaded = await uploadStableSource({
    blob,
    fileName: createSafeSourceFileName(fileName, blob.type),
  });
  sourceWidth = uploaded.width ?? sourceWidth;
  sourceHeight = uploaded.height ?? sourceHeight;

  return createResolution({
    node,
    params,
    stableUrl: uploaded.imageUrl,
    artifactId,
    sourceName: fileName,
    sourceWidth,
    sourceHeight,
    mediaRef: uploaded.mediaRef,
  });
}

function patchWorkflowReference(reference: WorkflowNodeReference, resolution: WorkflowImageStableSourceResolution) {
  if (!resolution.sourceImageArtifactId || reference.imageArtifactId !== resolution.sourceImageArtifactId) return reference;

  return {
    ...reference,
    imageUrl: resolution.imageUrl,
    imageName: resolution.sourceImageName ?? reference.imageName,
  };
}

function patchWorkflowArtifact(artifact: WorkflowArtifact, resolution: WorkflowImageStableSourceResolution) {
  if (artifact.kind !== "image" || !resolution.sourceImageArtifactId || artifact.id !== resolution.sourceImageArtifactId) {
    return artifact;
  }

  return {
    ...artifact,
    url: resolution.imageUrl,
    width: resolution.sourceImageWidth ?? artifact.width,
    height: resolution.sourceImageHeight ?? artifact.height,
  };
}

export function applyWorkflowImageStableSourceToNode(
  node: WorkflowCanvasNode,
  resolution: WorkflowImageStableSourceResolution
): WorkflowCanvasNode {
  if (node.data.kind !== "image") return node;

  const params = node.data.params as WorkflowImageParams;
  return {
    ...node,
    data: {
      ...node.data,
      params: {
        ...params,
        sourceImageUrl: resolution.imageUrl,
        sourceImageName: resolution.sourceImageName ?? params.sourceImageName,
        sourceImageArtifactId: resolution.sourceImageArtifactId ?? params.sourceImageArtifactId,
        sourceImageWidth: resolution.sourceImageWidth ?? params.sourceImageWidth,
        sourceImageHeight: resolution.sourceImageHeight ?? params.sourceImageHeight,
      },
      artifacts: (node.data.artifacts ?? []).map((artifact) => patchWorkflowArtifact(artifact, resolution)),
      references: (node.data.references ?? []).map((reference) => patchWorkflowReference(reference, resolution)),
    },
  };
}
