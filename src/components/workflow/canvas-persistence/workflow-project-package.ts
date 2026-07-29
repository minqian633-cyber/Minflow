import JSZip from "jszip";
import {
  buildWorkflowDocument,
  getWorkflowArtifactMediaRef,
  isWorkflowAssetMediaRef,
  normalizeWorkflowDocument,
} from "../workflow-data";
import type {
  WorkflowArtifact,
  WorkflowCanvasNode,
  WorkflowDocument,
  WorkflowDocumentAsset,
  WorkflowImageParams,
} from "../workflow-types";
import { resolveDesktopMediaRefUrls } from "../desktop-asset-storage";
import { getWorkflowAsset } from "../workflow-storage";
import { uploadWorkflowStableImageSource } from "../canvas-interactions/canvas-image-input-helpers";

const PROJECT_PACKAGE_TYPE = "minflow.workflow-project-package";
const PROJECT_PACKAGE_VERSION = 1;
const MANIFEST_FILE = "manifest.json";
const WORKFLOW_FILE = "workflow.json";
const ASSET_DIR = "assets";

type PackageAssetManifestEntry = {
  key: string;
  filePath: string;
  fileName: string;
  mimeType?: string;
  width?: number;
  height?: number;
  artifactIds: string[];
  mediaRefs: string[];
  urls: string[];
};

type WorkflowProjectPackageManifest = {
  type: typeof PROJECT_PACKAGE_TYPE;
  version: typeof PROJECT_PACKAGE_VERSION;
  exportedAt: string;
  project: {
    id: string;
    name: string;
    updatedAt: string;
  };
  assets: PackageAssetManifestEntry[];
};

type PackageAssetDraft = {
  key: string;
  fileName: string;
  mimeType?: string;
  width?: number;
  height?: number;
  artifactIds: Set<string>;
  mediaRefs: Set<string>;
  urls: Set<string>;
};

type ImportedPackageAsset = {
  fileName: string;
  imageUrl: string;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
};

type ImportedPackageAssetIndex = {
  byKey: Map<string, ImportedPackageAsset>;
  byArtifactId: Map<string, ImportedPackageAsset>;
  byMediaRef: Map<string, ImportedPackageAsset>;
  byUrl: Map<string, ImportedPackageAsset>;
};

export type WorkflowProjectPackageExportResult = {
  blob: Blob;
  fileName: string;
  assetCount: number;
};

export type WorkflowProjectPackageExportProgress =
  | {
      phase: "collecting-assets";
      completedItems: number;
      totalItems: number;
    }
  | {
      phase: "compressing";
      percent: number;
    };

export type WorkflowProjectPackageImportResult = {
  document: WorkflowDocument;
  assetCount: number;
};

function clonePlain<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value) as T;
  return JSON.parse(JSON.stringify(value)) as T;
}

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readPositiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function readMetadataString(metadata: WorkflowArtifact["metadata"], key: string) {
  return readString(metadata?.[key]);
}

function sanitizeFileName(value: string, fallback = "minflow-project") {
  const safeName = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 100);
  return safeName || fallback;
}

function sanitizeZipPathPart(value: string, fallback: string) {
  const safePart = sanitizeFileName(value, fallback).replace(/\.+/g, ".");
  return safePart && safePart !== "." && safePart !== ".." ? safePart : fallback;
}

function extensionFromMimeType(mimeType?: string) {
  const normalized = mimeType?.split(";")[0]?.trim().toLowerCase();
  if (normalized === "image/jpeg" || normalized === "image/jpg") return "jpg";
  if (normalized === "image/webp") return "webp";
  if (normalized === "image/gif") return "gif";
  if (normalized === "image/svg+xml") return "svg";
  if (normalized === "image/avif") return "avif";
  if (normalized === "image/bmp") return "bmp";
  return "png";
}

function fileNameWithExtension(fileName: string, mimeType?: string) {
  const safeName = sanitizeFileName(fileName, "image");
  if (/\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(safeName)) return safeName;
  return `${safeName}.${extensionFromMimeType(mimeType)}`;
}

function isFetchableAssetUrl(url?: string | null) {
  if (!url) return false;
  if (url.startsWith("data:") || url.startsWith("blob:")) return true;
  if (/^https?:\/\//i.test(url)) return true;
  if (url.startsWith("/")) return true;
  return false;
}

function isSafePackageAssetPath(path: string) {
  if (!path.startsWith(`${ASSET_DIR}/`)) return false;
  if (path.includes("\\") || path.includes("\u0000")) return false;
  return path
    .split("/")
    .filter(Boolean)
    .every((part) => part !== "." && part !== "..");
}

function mediaRefToFetchUrl(mediaRef: string) {
  const normalized = mediaRef.replace(/^\/+/, "");
  if (normalized.startsWith("assets/")) return `/api/asset-media/${normalized}`;
  if (normalized.startsWith("history/")) return `/api/history-media/${normalized}`;
  return "";
}

function artifactFallbackFileName(artifact: WorkflowArtifact) {
  return fileNameWithExtension(artifact.label || artifact.id || "image", artifact.mimeType);
}

function createPackageAssetKey(input: { artifactId?: string; mediaRef?: string; url?: string }) {
  if (input.artifactId) return `artifact:${input.artifactId}`;
  if (input.mediaRef) return `media:${input.mediaRef}`;
  return `url:${input.url ?? "unknown"}`;
}

function getOrCreateDraft(
  drafts: Map<string, PackageAssetDraft>,
  input: {
    artifactId?: string;
    mediaRef?: string;
    url?: string;
    fileName?: string;
    mimeType?: string;
    width?: number;
    height?: number;
  }
) {
  const key = createPackageAssetKey(input);
  const current = drafts.get(key);
  if (current) return current;

  const draft: PackageAssetDraft = {
    key,
    fileName: fileNameWithExtension(input.fileName || input.artifactId || "image", input.mimeType),
    mimeType: input.mimeType,
    width: input.width,
    height: input.height,
    artifactIds: new Set(),
    mediaRefs: new Set(),
    urls: new Set(),
  };
  drafts.set(key, draft);
  return draft;
}

function addPackageAssetCandidate(
  drafts: Map<string, PackageAssetDraft>,
  input: {
    artifactId?: string;
    mediaRef?: string;
    url?: string;
    fileName?: string;
    mimeType?: string;
    width?: number;
    height?: number;
  }
) {
  if (!input.artifactId && !input.mediaRef && !input.url) return;

  const draft = getOrCreateDraft(drafts, input);
  if (input.artifactId) draft.artifactIds.add(input.artifactId);
  if (input.mediaRef) draft.mediaRefs.add(input.mediaRef);
  if (input.url) draft.urls.add(input.url);
  if (!draft.mimeType && input.mimeType) draft.mimeType = input.mimeType;
  if (!draft.width && input.width) draft.width = input.width;
  if (!draft.height && input.height) draft.height = input.height;
  if ((!draft.fileName || draft.fileName === "image.png") && input.fileName) {
    draft.fileName = fileNameWithExtension(input.fileName, draft.mimeType ?? input.mimeType);
  }
}

function collectArtifactsById(nodes: readonly WorkflowCanvasNode[]) {
  const artifacts = new Map<string, WorkflowArtifact>();
  for (const node of nodes) {
    for (const artifact of node.data.artifacts ?? []) {
      if (artifact.id && !artifacts.has(artifact.id)) artifacts.set(artifact.id, artifact);
    }
  }
  return artifacts;
}

function collectPackageAssetDrafts(document: WorkflowDocument) {
  const drafts = new Map<string, PackageAssetDraft>();
  const artifactsById = collectArtifactsById(document.nodes);

  for (const artifact of artifactsById.values()) {
    if (artifact.kind !== "image") continue;
    addPackageAssetCandidate(drafts, {
      artifactId: artifact.id,
      mediaRef: getWorkflowArtifactMediaRef(artifact),
      url: artifact.url,
      fileName: artifactFallbackFileName(artifact),
      mimeType: artifact.mimeType ?? readMetadataString(artifact.metadata, "mimeType"),
      width: artifact.width,
      height: artifact.height,
    });
  }

  for (const node of document.nodes) {
    if (node.data.kind === "image") {
      const params = node.data.params as WorkflowImageParams;
      const artifact = params.sourceImageArtifactId ? artifactsById.get(params.sourceImageArtifactId) : undefined;
      addPackageAssetCandidate(drafts, {
        artifactId: params.sourceImageArtifactId,
        mediaRef: getWorkflowArtifactMediaRef(artifact),
        url: params.sourceImageUrl,
        fileName: params.sourceImageName,
        mimeType: artifact?.mimeType ?? readMetadataString(artifact?.metadata, "mimeType"),
        width: params.sourceImageWidth ?? artifact?.width,
        height: params.sourceImageHeight ?? artifact?.height,
      });
    }

    for (const reference of node.data.references ?? []) {
      const artifact = reference.imageArtifactId ? artifactsById.get(reference.imageArtifactId) : undefined;
      addPackageAssetCandidate(drafts, {
        artifactId: reference.imageArtifactId,
        mediaRef: getWorkflowArtifactMediaRef(artifact),
        url: reference.imageUrl,
        fileName: reference.imageName,
        mimeType: artifact?.mimeType ?? readMetadataString(artifact?.metadata, "mimeType"),
        width: artifact?.width,
        height: artifact?.height,
      });
    }
  }

  for (const asset of document.assets ?? []) {
    if (asset.kind !== "image") continue;
    addPackageAssetCandidate(drafts, {
      artifactId: asset.id,
      url: asset.url,
      fileName: asset.fileName,
      width: asset.width,
      height: asset.height,
    });
  }

  return Array.from(drafts.values()).filter(
    (draft) => draft.artifactIds.size > 0 || draft.mediaRefs.size > 0 || Array.from(draft.urls).some(isFetchableAssetUrl)
  );
}

async function fetchBlobFromUrl(url: string): Promise<Blob | null> {
  if (!isFetchableAssetUrl(url)) return null;

  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return await response.blob();
  } catch {
    return null;
  }
}

async function readBlobFromMediaRef(mediaRef: string): Promise<Blob | null> {
  if (!isWorkflowAssetMediaRef(mediaRef)) return null;

  try {
    const desktopUrls = await resolveDesktopMediaRefUrls([mediaRef], { preferBlobUrl: true });
    const desktopUrl = desktopUrls.get(mediaRef);
    if (desktopUrl) {
      const desktopBlob = await fetchBlobFromUrl(desktopUrl);
      if (desktopBlob) return desktopBlob;
    }
  } catch {
    // Fall through to the Web media routes.
  }

  const mediaUrl = mediaRefToFetchUrl(mediaRef);
  return mediaUrl ? fetchBlobFromUrl(mediaUrl) : null;
}

async function readBlobFromIndexedDbAsset(artifactId: string): Promise<Blob | null> {
  try {
    const asset = await getWorkflowAsset(artifactId);
    return asset?.blob ?? null;
  } catch {
    return null;
  }
}

async function readPackageAssetBlob(draft: PackageAssetDraft) {
  for (const mediaRef of draft.mediaRefs) {
    const blob = await readBlobFromMediaRef(mediaRef);
    if (blob) return blob;
  }

  for (const url of draft.urls) {
    const blob = await fetchBlobFromUrl(url);
    if (blob) return blob;
  }

  for (const artifactId of draft.artifactIds) {
    const blob = await readBlobFromIndexedDbAsset(artifactId);
    if (blob) return blob;
  }

  return null;
}

function createPortableWorkflowDocument(document: WorkflowDocument): WorkflowDocument {
  return buildWorkflowDocument({
    id: document.id,
    name: document.name,
    nodes: clonePlain(document.nodes),
    edges: clonePlain(document.edges),
    canvasGroups: clonePlain(document.canvasGroups),
    canvasAssetRefs: clonePlain(document.canvasAssetRefs),
    viewport: clonePlain(document.viewport),
    history: { undoStack: [], redoStack: [] },
  });
}

function createManifest(document: WorkflowDocument, assets: PackageAssetManifestEntry[]): WorkflowProjectPackageManifest {
  return {
    type: PROJECT_PACKAGE_TYPE,
    version: PROJECT_PACKAGE_VERSION,
    exportedAt: new Date().toISOString(),
    project: {
      id: document.id,
      name: document.name,
      updatedAt: document.updatedAt,
    },
    assets,
  };
}

export async function exportWorkflowProjectPackage(
  document: WorkflowDocument,
  onProgress?: (progress: WorkflowProjectPackageExportProgress) => void
): Promise<WorkflowProjectPackageExportResult> {
  const normalizedDocument = normalizeWorkflowDocument(document);
  if (!normalizedDocument) throw new Error("workflow-project-package-invalid-document");

  const portableDocument = createPortableWorkflowDocument(normalizedDocument);
  const drafts = collectPackageAssetDrafts(normalizedDocument);
  const zip = new JSZip();
  const manifestAssets: PackageAssetManifestEntry[] = [];
  const missingAssets: string[] = [];
  onProgress?.({ phase: "collecting-assets", completedItems: 0, totalItems: drafts.length });

  for (const [index, draft] of drafts.entries()) {
    const blob = await readPackageAssetBlob(draft);
    if (!blob) {
      missingAssets.push(draft.fileName);
      onProgress?.({
        phase: "collecting-assets",
        completedItems: index + 1,
        totalItems: drafts.length,
      });
      continue;
    }

    const mimeType = blob.type || draft.mimeType || "image/png";
    const fileName = fileNameWithExtension(draft.fileName, mimeType);
    const pathBaseName = sanitizeZipPathPart(fileName, `image-${index + 1}.${extensionFromMimeType(mimeType)}`);
    const filePath = `${ASSET_DIR}/${String(index + 1).padStart(4, "0")}-${pathBaseName}`;
    const assetBlob = blob.type ? blob : blob.slice(0, blob.size, mimeType);

    zip.file(filePath, assetBlob);
    manifestAssets.push({
      key: draft.key,
      filePath,
      fileName,
      mimeType,
      width: draft.width,
      height: draft.height,
      artifactIds: Array.from(draft.artifactIds),
      mediaRefs: Array.from(draft.mediaRefs),
      urls: Array.from(draft.urls),
    });
    onProgress?.({
      phase: "collecting-assets",
      completedItems: index + 1,
      totalItems: drafts.length,
    });
  }

  if (missingAssets.length > 0) {
    throw new Error(`workflow-project-package-missing-assets:${missingAssets.slice(0, 3).join(",")}`);
  }

  zip.file(WORKFLOW_FILE, `${JSON.stringify(portableDocument, null, 2)}\n`);
  zip.file(MANIFEST_FILE, `${JSON.stringify(createManifest(portableDocument, manifestAssets), null, 2)}\n`);

  let lastCompressionPercent = -1;
  onProgress?.({ phase: "compressing", percent: 0 });
  const blob = await zip.generateAsync(
    {
      type: "blob",
      compression: "DEFLATE",
      compressionOptions: { level: 6 },
    },
    (metadata) => {
      const percent = Number.isFinite(metadata.percent)
        ? Math.min(100, Math.max(0, Math.round(metadata.percent)))
        : 0;
      if (percent === lastCompressionPercent) return;
      lastCompressionPercent = percent;
      onProgress?.({ phase: "compressing", percent });
    }
  );

  return {
    blob,
    fileName: `${sanitizeFileName(portableDocument.name || "minflow-project")}.minflow.zip`,
    assetCount: manifestAssets.length,
  };
}

function normalizeAssetManifestEntry(value: unknown): PackageAssetManifestEntry | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<PackageAssetManifestEntry>;
  const key = readString(candidate.key);
  const filePath = readString(candidate.filePath);
  const fileName = readString(candidate.fileName);
  if (!key || !filePath || !fileName || !isSafePackageAssetPath(filePath)) return null;

  return {
    key,
    filePath,
    fileName,
    mimeType: readString(candidate.mimeType),
    width: readPositiveNumber(candidate.width),
    height: readPositiveNumber(candidate.height),
    artifactIds: Array.isArray(candidate.artifactIds)
      ? candidate.artifactIds.filter((id): id is string => typeof id === "string" && Boolean(id.trim()))
      : [],
    mediaRefs: Array.isArray(candidate.mediaRefs)
      ? candidate.mediaRefs.filter((ref): ref is string => typeof ref === "string" && Boolean(ref.trim()))
      : [],
    urls: Array.isArray(candidate.urls)
      ? candidate.urls.filter((url): url is string => typeof url === "string" && Boolean(url.trim()))
      : [],
  };
}

function normalizeManifest(value: unknown): WorkflowProjectPackageManifest | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<WorkflowProjectPackageManifest>;
  if (candidate.type !== PROJECT_PACKAGE_TYPE || candidate.version !== PROJECT_PACKAGE_VERSION) return null;
  const project = candidate.project && typeof candidate.project === "object" ? candidate.project : null;
  const projectCandidate = project as Partial<WorkflowProjectPackageManifest["project"]> | null;
  const id = readString(projectCandidate?.id) ?? "imported-project";
  const name = readString(projectCandidate?.name) ?? "导入项目";
  const updatedAt = readString(projectCandidate?.updatedAt) ?? new Date().toISOString();
  const assets = Array.isArray(candidate.assets)
    ? candidate.assets.map(normalizeAssetManifestEntry).filter((asset): asset is PackageAssetManifestEntry => Boolean(asset))
    : [];

  return {
    type: PROJECT_PACKAGE_TYPE,
    version: PROJECT_PACKAGE_VERSION,
    exportedAt: readString(candidate.exportedAt) ?? new Date().toISOString(),
    project: { id, name, updatedAt },
    assets,
  };
}

function getUploadForArtifact(
  index: ImportedPackageAssetIndex,
  input: {
    artifactId?: string;
    mediaRef?: string;
    url?: string;
  }
) {
  if (input.artifactId) {
    const asset = index.byArtifactId.get(input.artifactId);
    if (asset) return asset;
  }
  if (input.mediaRef) {
    const asset = index.byMediaRef.get(input.mediaRef);
    if (asset) return asset;
  }
  if (input.url) {
    const asset = index.byUrl.get(input.url);
    if (asset) return asset;
  }
  return null;
}

function createRewrittenArtifactMetadata(
  metadata: WorkflowArtifact["metadata"],
  asset: ImportedPackageAsset
): WorkflowArtifact["metadata"] {
  const nextMetadata = { ...(metadata ?? {}) };
  delete nextMetadata.mediaRef;
  delete nextMetadata.thumbnailRef;
  delete nextMetadata.previewRef;
  delete nextMetadata.thumbnailUrl;
  delete nextMetadata.previewUrl;
  delete nextMetadata.mimeType;
  delete nextMetadata.sizeBytes;
  delete nextMetadata.storage;

  return {
    ...nextMetadata,
    storage: asset.mediaRef ? "asset-media" : "url",
    ...(asset.mediaRef ? { mediaRef: asset.mediaRef } : {}),
    ...(asset.thumbnailRef ? { thumbnailRef: asset.thumbnailRef } : {}),
    ...(asset.previewUrl ? { previewUrl: asset.previewUrl } : {}),
    ...(asset.thumbnailUrl ? { thumbnailUrl: asset.thumbnailUrl } : {}),
    ...(asset.mimeType ? { mimeType: asset.mimeType } : {}),
    ...(asset.sizeBytes ? { sizeBytes: asset.sizeBytes } : {}),
  };
}

function rewriteWorkflowNodesWithImportedAssets(
  nodes: WorkflowCanvasNode[],
  importedAssets: ImportedPackageAssetIndex
) {
  const artifactsById = collectArtifactsById(nodes);

  return nodes.map((node) => {
    let params = node.data.params;
    if (node.data.kind === "image") {
      const imageParams = node.data.params as WorkflowImageParams;
      const artifact = imageParams.sourceImageArtifactId ? artifactsById.get(imageParams.sourceImageArtifactId) : undefined;
      const asset = getUploadForArtifact(importedAssets, {
        artifactId: imageParams.sourceImageArtifactId,
        mediaRef: getWorkflowArtifactMediaRef(artifact),
        url: imageParams.sourceImageUrl,
      });
      if (asset) {
        params = {
          ...imageParams,
          sourceImageUrl: asset.imageUrl,
          sourceImageName: imageParams.sourceImageName || asset.fileName,
          sourceImageWidth: asset.width ?? imageParams.sourceImageWidth,
          sourceImageHeight: asset.height ?? imageParams.sourceImageHeight,
        };
      }
    }

    const references = (node.data.references ?? []).map((reference) => {
      const artifact = reference.imageArtifactId ? artifactsById.get(reference.imageArtifactId) : undefined;
      const asset = getUploadForArtifact(importedAssets, {
        artifactId: reference.imageArtifactId,
        mediaRef: getWorkflowArtifactMediaRef(artifact),
        url: reference.imageUrl,
      });
      if (!asset) return reference;

      return {
        ...reference,
        imageUrl: asset.imageUrl,
        imageName: reference.imageName || asset.fileName,
      };
    });

    const artifacts = (node.data.artifacts ?? []).map((artifact) => {
      if (artifact.kind !== "image") return artifact;
      const asset = getUploadForArtifact(importedAssets, {
        artifactId: artifact.id,
        mediaRef: getWorkflowArtifactMediaRef(artifact),
        url: artifact.url,
      });
      if (!asset) return artifact;

      return {
        ...artifact,
        url: asset.imageUrl,
        mimeType: asset.mimeType ?? artifact.mimeType,
        width: asset.width ?? artifact.width,
        height: asset.height ?? artifact.height,
        metadata: createRewrittenArtifactMetadata(artifact.metadata, asset),
      };
    });

    return {
      ...node,
      selected: false,
      data: {
        ...node.data,
        params,
        references,
        artifacts,
      },
    };
  });
}

function rewriteWorkflowDocumentAssets(
  assets: WorkflowDocumentAsset[],
  importedAssets: ImportedPackageAssetIndex
) {
  return assets.map((asset) => {
    if (asset.kind !== "image") return asset;
    const upload = getUploadForArtifact(importedAssets, {
      artifactId: asset.id,
      url: asset.url,
    });
    if (!upload) return asset;

    return {
      ...asset,
      fileName: asset.fileName || upload.fileName,
      url: upload.imageUrl,
      width: upload.width ?? asset.width,
      height: upload.height ?? asset.height,
    };
  });
}

async function importPackageAssets(zip: JSZip, manifest: WorkflowProjectPackageManifest) {
  const byKey = new Map<string, ImportedPackageAsset>();
  const byArtifactId = new Map<string, ImportedPackageAsset>();
  const byMediaRef = new Map<string, ImportedPackageAsset>();
  const byUrl = new Map<string, ImportedPackageAsset>();

  for (const assetEntry of manifest.assets) {
    const assetFile = zip.file(assetEntry.filePath);
    if (!assetFile) throw new Error("workflow-project-package-missing-asset-file");

    const rawBlob = await assetFile.async("blob");
    const mimeType = rawBlob.type || assetEntry.mimeType || "image/png";
    const blob = rawBlob.type ? rawBlob : rawBlob.slice(0, rawBlob.size, mimeType);
    const uploaded = await uploadWorkflowStableImageSource(blob, assetEntry.fileName);
    const importedAsset: ImportedPackageAsset = {
      fileName: assetEntry.fileName,
      imageUrl: uploaded.imageUrl,
      mediaRef: uploaded.mediaRef,
      thumbnailUrl: uploaded.thumbnailUrl,
      thumbnailRef: uploaded.thumbnailRef,
      previewUrl: uploaded.previewUrl,
      mimeType: uploaded.mimeType ?? mimeType,
      sizeBytes: uploaded.sizeBytes,
      width: uploaded.width ?? assetEntry.width,
      height: uploaded.height ?? assetEntry.height,
    };

    byKey.set(assetEntry.key, importedAsset);
    for (const artifactId of assetEntry.artifactIds) byArtifactId.set(artifactId, importedAsset);
    for (const mediaRef of assetEntry.mediaRefs) byMediaRef.set(mediaRef, importedAsset);
    for (const url of assetEntry.urls) byUrl.set(url, importedAsset);
  }

  return { byKey, byArtifactId, byMediaRef, byUrl };
}

export async function importWorkflowProjectPackage(file: File): Promise<WorkflowProjectPackageImportResult> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file(MANIFEST_FILE);
  const workflowFile = zip.file(WORKFLOW_FILE);
  if (!manifestFile || !workflowFile) throw new Error("workflow-project-package-invalid");

  const manifest = normalizeManifest(JSON.parse(await manifestFile.async("text")));
  if (!manifest) throw new Error("workflow-project-package-unsupported");

  const document = normalizeWorkflowDocument(JSON.parse(await workflowFile.async("text")));
  if (!document) throw new Error("workflow-project-package-invalid-document");

  const importedAssets = await importPackageAssets(zip, manifest);
  const nodes = rewriteWorkflowNodesWithImportedAssets(document.nodes, importedAssets);
  const assets = rewriteWorkflowDocumentAssets(document.assets, importedAssets);
  const rewrittenDocument = buildWorkflowDocument({
    id: document.id,
    name: document.name || manifest.project.name,
    nodes,
    edges: document.edges,
    canvasGroups: document.canvasGroups,
    canvasAssetRefs: document.canvasAssetRefs,
    assets,
    viewport: document.viewport,
    history: { undoStack: [], redoStack: [] },
  });

  return {
    document: rewrittenDocument,
    assetCount: manifest.assets.length,
  };
}
