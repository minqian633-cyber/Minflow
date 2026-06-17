import {
  createWorkflowAssetObjectUrl,
  storeWorkflowImageUrl,
  type WorkflowAssetDimensions,
} from "./workflow-storage";
import { canUseDesktopAssetStorage, storeDesktopAssetMedia } from "./desktop-asset-storage";

export type PreparedRemoteImageResultStorage = "asset-media" | "indexeddb" | "url";

export type PreparedRemoteImageResultAsset = {
  sourceUrl: string;
  displayUrl: string;
  assetId?: string;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
  storage: PreparedRemoteImageResultStorage;
  width?: number;
  height?: number;
  storageSucceeded: boolean;
  fallbackUsed: boolean;
  diagnostics: {
    imageName: string;
    dimensionsRead: boolean;
    dimensionsReadFailed: boolean;
    storageFailed: boolean;
  };
};

type PrepareRemoteImageResultAssetInput = {
  imageUrl: string;
  imageName: string;
  initialDimensions?: WorkflowAssetDimensions;
  readImageDimensions: (imageUrl: string) => Promise<WorkflowAssetDimensions>;
  trackAssetObjectUrl: (url: string) => string;
};

type RemoteImageDimensionsResult = {
  dimensions: WorkflowAssetDimensions;
  dimensionsRead: boolean;
  dimensionsReadFailed: boolean;
};

function normalizeRemoteResultMimeType(blob: Blob) {
  return blob.type || "image/png";
}

async function resolveRemoteImageDimensions(
  imageUrl: string,
  initialDimensions: WorkflowAssetDimensions | undefined,
  readImageDimensions: (imageUrl: string) => Promise<WorkflowAssetDimensions>
): Promise<RemoteImageDimensionsResult> {
  if (initialDimensions?.width && initialDimensions.height) {
    return {
      dimensions: initialDimensions,
      dimensionsRead: false,
      dimensionsReadFailed: false,
    };
  }

  try {
    return {
      dimensions: await readImageDimensions(imageUrl),
      dimensionsRead: true,
      dimensionsReadFailed: false,
    };
  } catch {
    return {
      dimensions: {},
      dimensionsRead: true,
      dimensionsReadFailed: true,
    };
  }
}

export async function prepareRemoteImageResultAsset(
  input: PrepareRemoteImageResultAssetInput
): Promise<PreparedRemoteImageResultAsset> {
  const { dimensions, dimensionsRead, dimensionsReadFailed } = await resolveRemoteImageDimensions(
    input.imageUrl,
    input.initialDimensions,
    input.readImageDimensions
  );

  if (canUseDesktopAssetStorage()) {
    try {
      const response = await fetch(input.imageUrl);
      if (!response.ok) throw new Error("desktop-remote-image-fetch-failed");
      const blob = await response.blob();
      const mimeType = normalizeRemoteResultMimeType(blob);
      const storedMedia = await storeDesktopAssetMedia(blob.type ? blob : blob.slice(0, blob.size, mimeType), input.imageName, mimeType);

      return {
        sourceUrl: input.imageUrl,
        displayUrl: storedMedia.imageUrl,
        mediaRef: storedMedia.mediaRef,
        thumbnailUrl: storedMedia.thumbnailUrl,
        thumbnailRef: storedMedia.mediaRef,
        previewUrl: storedMedia.previewUrl,
        previewRef: storedMedia.mediaRef,
        mimeType: storedMedia.mimeType,
        sizeBytes: storedMedia.sizeBytes,
        storage: "asset-media",
        width: dimensions.width,
        height: dimensions.height,
        storageSucceeded: true,
        fallbackUsed: false,
        diagnostics: {
          imageName: input.imageName,
          dimensionsRead,
          dimensionsReadFailed,
          storageFailed: false,
        },
      };
    } catch {
      // Keep the Web/IndexedDB path as a resilience fallback when desktop media storage is unavailable.
    }
  }

  try {
    const generatedAsset = await storeWorkflowImageUrl(input.imageUrl, input.imageName, dimensions, "generated");
    const displayUrl = input.trackAssetObjectUrl(createWorkflowAssetObjectUrl(generatedAsset));

    return {
      sourceUrl: input.imageUrl,
      displayUrl,
      assetId: generatedAsset.id,
      storage: "indexeddb",
      width: dimensions.width,
      height: dimensions.height,
      storageSucceeded: true,
      fallbackUsed: false,
      diagnostics: {
        imageName: input.imageName,
        dimensionsRead,
        dimensionsReadFailed,
        storageFailed: false,
      },
    };
  } catch {
    return {
      sourceUrl: input.imageUrl,
      displayUrl: input.imageUrl,
      storage: "url",
      width: dimensions.width,
      height: dimensions.height,
      storageSucceeded: false,
      fallbackUsed: true,
      diagnostics: {
        imageName: input.imageName,
        dimensionsRead,
        dimensionsReadFailed,
        storageFailed: true,
      },
    };
  }
}
