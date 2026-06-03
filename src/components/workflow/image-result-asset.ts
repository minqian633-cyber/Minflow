import {
  createWorkflowAssetObjectUrl,
  storeWorkflowImageUrl,
  type WorkflowAssetDimensions,
} from "./workflow-storage";

export type PreparedRemoteImageResultAsset = {
  sourceUrl: string;
  displayUrl: string;
  assetId?: string;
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

  try {
    const generatedAsset = await storeWorkflowImageUrl(input.imageUrl, input.imageName, dimensions, "generated");
    const displayUrl = input.trackAssetObjectUrl(createWorkflowAssetObjectUrl(generatedAsset));

    return {
      sourceUrl: input.imageUrl,
      displayUrl,
      assetId: generatedAsset.id,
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
