import {
  getWorkflowArtifactMediaRef,
  isTransientWorkflowAssetUrl,
  isWorkflowAssetMediaDisplayUrl,
  isWorkflowAssetMediaRef,
  normalizeWorkflowDocument,
  WORKFLOW_STORAGE_KEY,
} from "../workflow-data";
import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowDocument, WorkflowImageParams } from "../workflow-types";
import { resolveDesktopMediaRefUrls } from "../desktop-asset-storage";
import { loadWorkflowAssetObjectUrl } from "../workflow-storage";

type HydratedWorkflowAsset = {
  url: string;
  fileName: string;
  width?: number;
  height?: number;
};

export type WorkflowDocumentHydrationProgress = {
  completedItems: number;
  totalItems: number;
};

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function shouldHydrateStoredImageUrl(url?: string | null) {
  return !url || isTransientWorkflowAssetUrl(url) || isWorkflowAssetMediaRef(url) || isWorkflowAssetMediaDisplayUrl(url);
}

function collectWorkflowArtifactsById(nodes: readonly WorkflowCanvasNode[]) {
  const artifacts = new globalThis.Map<string, WorkflowArtifact>();

  for (const node of nodes) {
    for (const artifact of node.data.artifacts ?? []) {
      if (artifact.id && !artifacts.has(artifact.id)) artifacts.set(artifact.id, artifact);
    }
  }

  return artifacts;
}

function findHydratableImageArtifact(node: WorkflowCanvasNode, imageParams: WorkflowImageParams) {
  const imageArtifacts = (node.data.artifacts ?? []).filter((artifact) => artifact.kind === "image");
  const sourceImageArtifactId = readString(imageParams.sourceImageArtifactId);
  if (sourceImageArtifactId) {
    return imageArtifacts.find((artifact) => artifact.id === sourceImageArtifactId) ?? null;
  }

  const sourceImageUrl = readString(imageParams.sourceImageUrl);
  if (sourceImageUrl) {
    const matchingUrlArtifact = imageArtifacts.find((artifact) => readString(artifact.url) === sourceImageUrl);
    if (matchingUrlArtifact) return matchingUrlArtifact;
  }

  const mediaBackedArtifacts = imageArtifacts.filter((artifact) => Boolean(getWorkflowArtifactMediaRef(artifact)));
  if (mediaBackedArtifacts.length === 1) return mediaBackedArtifacts[0];
  if (imageArtifacts.length === 1) return imageArtifacts[0];

  return null;
}

async function resolveWorkflowMediaRefUrls(
  artifactsById: ReadonlyMap<string, WorkflowArtifact>,
  trackObjectUrl: (url: string) => string
) {
  const refs = Array.from(
    new Set(
      Array.from(artifactsById.values())
        .map(getWorkflowArtifactMediaRef)
        .filter((value): value is string => Boolean(value))
    )
  );

  if (refs.length === 0) return new globalThis.Map<string, string>();

  try {
    return await resolveDesktopMediaRefUrls(refs, { trackObjectUrl, preferBlobUrl: true });
  } catch {
    return new globalThis.Map<string, string>();
  }
}

export function readLegacyWorkflowDocument(): WorkflowDocument | null {
  if (typeof window === "undefined") return null;

  const raw = localStorage.getItem(WORKFLOW_STORAGE_KEY);
  if (!raw) return null;

  try {
    const document = normalizeWorkflowDocument(JSON.parse(raw));
    if (document) return document;
  } catch {
    localStorage.removeItem(WORKFLOW_STORAGE_KEY);
  }

  return null;
}

export function isWorkflowStorageQuotaError(error: unknown) {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

export async function hydrateWorkflowNodeAssets(
  nodes: WorkflowCanvasNode[],
  trackObjectUrl: (url: string) => string,
  onProgress?: (progress: WorkflowDocumentHydrationProgress) => void
): Promise<WorkflowCanvasNode[]> {
  const assetCache = new globalThis.Map<string, Promise<HydratedWorkflowAsset | null>>();
  const artifactsById = collectWorkflowArtifactsById(nodes);
  const mediaRefUrls = await resolveWorkflowMediaRefUrls(artifactsById, trackObjectUrl);
  let completedItems = 0;

  const reportCompletedNode = () => {
    completedItems += 1;
    onProgress?.({ completedItems, totalItems: nodes.length });
  };

  const loadAsset = (assetId?: string) => {
    if (!assetId) return Promise.resolve(null);
    const cached = assetCache.get(assetId);
    if (cached) return cached;

    const assetPromise = loadWorkflowAssetObjectUrl(assetId)
      .then((result) => {
        if (!result) return null;

        return {
          url: trackObjectUrl(result.url),
          fileName: result.asset.fileName,
          width: result.asset.width,
          height: result.asset.height,
        };
      })
      .catch(() => null);

    assetCache.set(assetId, assetPromise);
    return assetPromise;
  };

  const loadDesktopAsset = (assetId?: string): HydratedWorkflowAsset | null => {
    if (!assetId) return null;

    const artifact = artifactsById.get(assetId);
    const mediaRef = getWorkflowArtifactMediaRef(artifact);
    if (!artifact || !mediaRef) return null;

    const url = mediaRefUrls.get(mediaRef);
    if (!url) return null;

    return {
      url,
      fileName: artifact.label,
      width: artifact.width,
      height: artifact.height,
    };
  };

  return Promise.all(
    nodes.map(async (node) => {
      try {
        let changed = false;
        let params = node.data.params;

        if (node.data.kind === "image") {
          const imageParams = node.data.params as WorkflowImageParams;
          const hydratableArtifact = findHydratableImageArtifact(node, imageParams);
          const imageArtifactId = imageParams.sourceImageArtifactId || hydratableArtifact?.id;
          const desktopAsset = loadDesktopAsset(imageArtifactId);
          const asset = desktopAsset ?? (imageArtifactId ? await loadAsset(imageArtifactId) : null);
          const shouldHydrateImageUrl = Boolean(desktopAsset) || shouldHydrateStoredImageUrl(imageParams.sourceImageUrl);

          if (asset && imageArtifactId && (!imageParams.sourceImageArtifactId || shouldHydrateImageUrl)) {
            changed = true;
            params = {
              ...imageParams,
              sourceImageArtifactId: imageArtifactId,
              sourceImageUrl: asset.url,
              sourceImageName: imageParams.sourceImageName || asset.fileName,
              sourceImageWidth: imageParams.sourceImageWidth || asset.width,
              sourceImageHeight: imageParams.sourceImageHeight || asset.height,
            };
          }
        }

        const references = await Promise.all(
          (node.data.references ?? []).map(async (reference) => {
            const desktopAsset = loadDesktopAsset(reference.imageArtifactId);
            const shouldHydrateReferenceUrl = Boolean(desktopAsset) || shouldHydrateStoredImageUrl(reference.imageUrl);
            if (!reference.imageArtifactId || !shouldHydrateReferenceUrl) return reference;

            const asset = desktopAsset ?? (await loadAsset(reference.imageArtifactId));
            if (!asset) return reference;

            changed = true;
            return {
              ...reference,
              imageUrl: asset.url,
              imageName: reference.imageName || asset.fileName,
            };
          })
        );

        const artifacts = await Promise.all(
          (node.data.artifacts ?? []).map(async (artifact) => {
            const desktopAsset = loadDesktopAsset(artifact.id);
            const shouldHydrateArtifactUrl = Boolean(desktopAsset) || shouldHydrateStoredImageUrl(artifact.url);
            if (artifact.kind !== "image" || !shouldHydrateArtifactUrl) return artifact;

            const asset = desktopAsset ?? (await loadAsset(artifact.id));
            if (!asset) return artifact;

            changed = true;
            return {
              ...artifact,
              url: asset.url,
              width: artifact.width ?? asset.width,
              height: artifact.height ?? asset.height,
            };
          })
        );

        if (!changed) return node;

        return {
          ...node,
          data: {
            ...node.data,
            params,
            references,
            artifacts,
          },
        };
      } finally {
        reportCompletedNode();
      }
    })
  );
}
