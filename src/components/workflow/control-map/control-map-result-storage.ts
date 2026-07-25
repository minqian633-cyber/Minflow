import {
  canUseDesktopAssetStorage,
  storeDesktopAssetMedia,
} from "../desktop-asset-storage";
import {
  createWorkflowAssetObjectUrl,
  storeWorkflowImageBlob,
} from "../workflow-storage";
import type { WorkflowControlMapProcessor } from "../workflow-types";
import type { ControlMapProcessResult } from "./control-map-process-contract";
import type { ControlMapStoredResult } from "./control-map-result-operation";

type StoreControlMapResultInput = {
  nodeId: string;
  processor: WorkflowControlMapProcessor;
  generatedAt: number;
  result: ControlMapProcessResult;
  trackObjectUrl: (url: string) => string;
};

export async function storeControlMapResult(
  input: StoreControlMapResultInput
): Promise<ControlMapStoredResult> {
  if (canUseDesktopAssetStorage()) {
    try {
      const stored = await storeDesktopAssetMedia(
        input.result.blob,
        input.result.fileName,
        input.result.mimeType,
        {
          trackObjectUrl: input.trackObjectUrl,
          preferBlobUrl: true,
        }
      );
      return {
        assetId: `artifact-${input.nodeId}-control-map-${input.processor}-${input.generatedAt}`,
        displayUrl: stored.imageUrl,
        imageName: input.result.fileName,
        width: input.result.width,
        height: input.result.height,
        runtimeName: input.result.runtimeName,
        storage: "asset-media",
        mediaRef: stored.mediaRef,
        thumbnailUrl: stored.thumbnailUrl,
        thumbnailRef: stored.mediaRef,
        previewUrl: stored.previewUrl,
        previewRef: stored.mediaRef,
        mimeType: stored.mimeType ?? input.result.mimeType,
        sizeBytes: stored.sizeBytes ?? input.result.blob.size,
      };
    } catch {
      // Keep local processing usable when desktop asset storage is temporarily unavailable.
    }
  }

  const asset = await storeWorkflowImageBlob(
    input.result.blob,
    input.result.fileName,
    { width: input.result.width, height: input.result.height },
    "generated"
  );
  return {
    assetId: asset.id,
    displayUrl: input.trackObjectUrl(createWorkflowAssetObjectUrl(asset)),
    imageName: input.result.fileName,
    width: input.result.width,
    height: input.result.height,
    runtimeName: input.result.runtimeName,
    storage: "indexeddb",
    mimeType: asset.mimeType,
    sizeBytes: asset.blob.size,
  };
}
