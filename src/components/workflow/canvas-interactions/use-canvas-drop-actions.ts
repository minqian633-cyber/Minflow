import { useCallback, type DragEvent } from "react";
import type { MediaInsertPayload } from "../asset-history-types";
import { assetService } from "../asset-history-service";
import { hasAssetDragTransfer, readAssetDragPayload } from "./canvas-asset-drag-helpers";
import {
  getFirstWorkflowProjectPackageFile,
  hasWorkflowProjectPackageTransfer,
} from "./canvas-project-package-drop-helpers";

type CanvasPoint = {
  x: number;
  y: number;
};

type RefreshAssets = (options?: { force?: boolean }) => Promise<void>;

type ProjectPackageDropHandler = (file: File, screenPoint: CanvasPoint) => void;

type UseCanvasDropActionsOptions = {
  activeCanvasId: string;
  clearAssetListCache: () => void;
  insertMediaNodeToCanvas: (payload: MediaInsertPayload, screenPoint?: CanvasPoint) => boolean;
  onProjectPackageDrop: ProjectPackageDropHandler;
  onCanvasImageDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onCanvasImageDrop: (event: DragEvent<HTMLDivElement>) => void;
  refreshAssets: RefreshAssets;
  showNotice: (message: string) => void;
};

export function useCanvasDropActions({
  activeCanvasId,
  clearAssetListCache,
  insertMediaNodeToCanvas,
  onProjectPackageDrop,
  onCanvasImageDragOver,
  onCanvasImageDrop,
  refreshAssets,
  showNotice,
}: UseCanvasDropActionsOptions) {
  const onCanvasDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (hasAssetDragTransfer(event.dataTransfer)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        return;
      }

      if (hasWorkflowProjectPackageTransfer(event.dataTransfer)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        return;
      }

      onCanvasImageDragOver(event);
    },
    [onCanvasImageDragOver]
  );

  const onCanvasDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      const assetPayload = readAssetDragPayload(event.dataTransfer);
      if (assetPayload) {
        event.preventDefault();
        event.stopPropagation();
        const inserted = insertMediaNodeToCanvas(
          {
            sourceType: "asset",
            sourceId: assetPayload.assetId,
            mediaType:
              assetPayload.mediaType === "image" ||
              assetPayload.mediaType === "video" ||
              assetPayload.mediaType === "audio"
                ? assetPayload.mediaType
                : "image",
            url: assetPayload.url,
            thumbnailUrl: assetPayload.thumbnailUrl,
            name: assetPayload.name,
            width: assetPayload.width,
            height: assetPayload.height,
          },
          { x: event.clientX, y: event.clientY }
        );
        if (inserted) {
          void assetService.recordUse(assetPayload.assetId, activeCanvasId, "drag_to_canvas").then(() => {
            clearAssetListCache();
            return refreshAssets({ force: true });
          });
          showNotice("资产已添加到画布，并已自动选中。");
        }
        return;
      }

      const projectPackageFile = getFirstWorkflowProjectPackageFile(event.dataTransfer.files);
      if (projectPackageFile) {
        event.preventDefault();
        event.stopPropagation();
        onProjectPackageDrop(projectPackageFile, { x: event.clientX, y: event.clientY });
        return;
      }

      onCanvasImageDrop(event);
    },
    [
      activeCanvasId,
      clearAssetListCache,
      insertMediaNodeToCanvas,
      onCanvasImageDrop,
      onProjectPackageDrop,
      refreshAssets,
      showNotice,
    ]
  );

  return {
    onCanvasDragOver,
    onCanvasDrop,
  };
}
