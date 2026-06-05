import { normalizeWorkflowDocument, WORKFLOW_STORAGE_KEY } from "../workflow-data";
import type { WorkflowCanvasNode, WorkflowDocument, WorkflowImageParams } from "../workflow-types";
import { loadWorkflowAssetObjectUrl } from "../workflow-storage";

type HydratedWorkflowAsset = {
  url: string;
  fileName: string;
  width?: number;
  height?: number;
};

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
  trackObjectUrl: (url: string) => string
): Promise<WorkflowCanvasNode[]> {
  const assetCache = new globalThis.Map<string, Promise<HydratedWorkflowAsset | null>>();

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

  return Promise.all(
    nodes.map(async (node) => {
      let changed = false;
      let params = node.data.params;

      if (node.data.kind === "image") {
        const imageParams = node.data.params as WorkflowImageParams;
        const asset = imageParams.sourceImageArtifactId ? await loadAsset(imageParams.sourceImageArtifactId) : null;
        const shouldHydrateImageUrl =
          !imageParams.sourceImageUrl || imageParams.sourceImageUrl.startsWith("blob:") || imageParams.sourceImageUrl.startsWith("data:");

        if (asset && shouldHydrateImageUrl) {
          changed = true;
          params = {
            ...imageParams,
            sourceImageUrl: asset.url,
            sourceImageName: imageParams.sourceImageName || asset.fileName,
            sourceImageWidth: imageParams.sourceImageWidth || asset.width,
            sourceImageHeight: imageParams.sourceImageHeight || asset.height,
          };
        }
      }

      const references = await Promise.all(
        (node.data.references ?? []).map(async (reference) => {
          const shouldHydrateReferenceUrl =
            !reference.imageUrl || reference.imageUrl.startsWith("blob:") || reference.imageUrl.startsWith("data:");
          if (!reference.imageArtifactId || !shouldHydrateReferenceUrl) return reference;

          const asset = await loadAsset(reference.imageArtifactId);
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
          const shouldHydrateArtifactUrl =
            !artifact.url || artifact.url.startsWith("blob:") || artifact.url.startsWith("data:");
          if (artifact.kind !== "image" || !shouldHydrateArtifactUrl) return artifact;

          const asset = await loadAsset(artifact.id);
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
    })
  );
}
