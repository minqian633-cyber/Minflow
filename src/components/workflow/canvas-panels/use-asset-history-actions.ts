import { useCallback, type Dispatch, type DragEvent, type MutableRefObject, type SetStateAction } from "react";
import { assetService, historyService } from "../asset-history-service";
import type { Asset, AssetCategory, AssetDragPayload, HistoryItem, MediaInsertPayload } from "../asset-history-types";
import { canUseDesktopAssetStorage, saveDesktopImageToDownloads } from "../desktop-asset-storage";
import type { WorkflowCanvasAssetRef } from "../workflow-types";
import type { AssetPanelRefreshOptions } from "./use-assets-panel";
import type { HistoryPanelRefreshOptions } from "./use-history-panel";

type RefreshAssets = (options?: AssetPanelRefreshOptions) => Promise<void> | void;
type RefreshHistory = (options?: HistoryPanelRefreshOptions) => Promise<void> | void;

type UseCanvasAssetHistoryActionsParams = {
  activeCanvasId: string;
  assetCategory: AssetCategory;
  assetDragMime: string;
  historyItems: HistoryItem[];
  selectedHistoryIds: string[];
  insertMediaNodeToCanvas: (payload: MediaInsertPayload) => boolean;
  closeActiveModal: () => void;
  setCanvasAssetRefs: Dispatch<SetStateAction<WorkflowCanvasAssetRef[]>>;
  canvasAssetRefsRef: MutableRefObject<WorkflowCanvasAssetRef[]>;
  setSelectedHistoryIds: Dispatch<SetStateAction<string[]>>;
  setHistoryBatchMode: Dispatch<SetStateAction<boolean>>;
  clearAssetListCache: () => void;
  refreshAssets: RefreshAssets;
  clearHistoryListCache: () => void;
  removeHistoryItemsFromList: (ids: string[]) => void;
  refreshHistory: RefreshHistory;
  showNotice: (message: string) => void;
};

export function useCanvasAssetHistoryActions({
  activeCanvasId,
  assetCategory,
  assetDragMime,
  historyItems,
  selectedHistoryIds,
  insertMediaNodeToCanvas,
  closeActiveModal,
  setCanvasAssetRefs,
  canvasAssetRefsRef,
  setSelectedHistoryIds,
  setHistoryBatchMode,
  clearAssetListCache,
  refreshAssets,
  clearHistoryListCache,
  removeHistoryItemsFromList,
  refreshHistory,
  showNotice,
}: UseCanvasAssetHistoryActionsParams) {
  const useAssetOnCanvas = useCallback(
    (asset: Asset) => {
      if (asset.mediaType !== "image" && asset.mediaType !== "video" && asset.mediaType !== "audio") {
        showNotice("这个资产类型暂时不能直接放入画布。");
        return;
      }

      const inserted = insertMediaNodeToCanvas({
        sourceType: "asset",
        sourceId: asset.id,
        mediaType: asset.mediaType,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl,
        name: asset.name,
        width: asset.width,
        height: asset.height,
        sourceLabel: asset.name,
        sourcePrompt: typeof asset.metadata?.prompt === "string" ? asset.metadata.prompt : undefined,
        sourceModelName: typeof asset.metadata?.modelName === "string" ? asset.metadata.modelName : undefined,
      });
      if (!inserted) return;
      void assetService.recordUse(asset.id, activeCanvasId, "click_use").then(() => {
        clearAssetListCache();
        return refreshAssets({ force: true });
      });
      closeActiveModal();
      showNotice("资产已添加到画布，并已自动选中。");
    },
    [activeCanvasId, clearAssetListCache, closeActiveModal, insertMediaNodeToCanvas, refreshAssets, showNotice]
  );

  const deleteAsset = useCallback(
    (asset: Asset) => {
      void assetService.deleteAsset(asset.id).then(() => {
        clearAssetListCache();
        setCanvasAssetRefs((current) => {
          const nextRefs = current.filter((ref) => ref.assetId !== asset.id);
          canvasAssetRefsRef.current = nextRefs;
          return nextRefs;
        });
        void refreshAssets({ force: true });
        showNotice("资产已删除。");
      });
    },
    [canvasAssetRefsRef, clearAssetListCache, refreshAssets, setCanvasAssetRefs, showNotice]
  );

  const uploadAsset = useCallback(
    async (file: File) => {
      try {
        await assetService.uploadAsset(file, assetCategory);
        clearAssetListCache();
        await refreshAssets({ force: true });
        showNotice("素材已上传到我的资产。");
      } catch {
        showNotice("上传失败，请换一个文件再试。");
      }
    },
    [assetCategory, clearAssetListCache, refreshAssets, showNotice]
  );

  const startAssetDrag = useCallback(
    (asset: Asset, event: DragEvent<HTMLElement>) => {
      const payload: AssetDragPayload = {
        type: "asset",
        assetId: asset.id,
        mediaType: asset.mediaType,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl,
        name: asset.name,
        width: asset.width,
        height: asset.height,
      };
      event.dataTransfer.setData(assetDragMime, JSON.stringify(payload));
      event.dataTransfer.effectAllowed = "copy";
    },
    [assetDragMime]
  );

  const useHistoryItemOnCanvas = useCallback(
    (item: HistoryItem) => {
      if (!item.url) {
        showNotice("这条历史还没有可用结果。");
        return;
      }

      const inserted = insertMediaNodeToCanvas({
        sourceType: "history",
        sourceId: item.id,
        mediaType: item.mediaType,
        url: item.url,
        thumbnailUrl: item.thumbnailUrl,
        name: item.title,
        width: item.width,
        height: item.height,
        sourceLabel: item.title,
        sourcePrompt: item.prompt,
        sourceModelName: item.modelName,
      });
      if (!inserted) return;
      void historyService.recordUse(item.id, activeCanvasId);
      showNotice("历史结果已添加到画布，并已自动选中。");
    },
    [activeCanvasId, insertMediaNodeToCanvas, showNotice]
  );

  const deleteHistoryItem = useCallback(
    (item: HistoryItem) => {
      void historyService.deleteHistoryItem(item.id).then(() => {
        removeHistoryItemsFromList([item.id]);
        void refreshHistory({ force: true });
        showNotice("历史记录已删除。");
      });
    },
    [refreshHistory, removeHistoryItemsFromList, showNotice]
  );

  const saveHistoryItemToAsset = useCallback(
    async (item: HistoryItem) => {
      await historyService.saveToAsset(item.id);
      clearHistoryListCache();
      clearAssetListCache();
      await refreshHistory({ force: true });
      await refreshAssets({ force: true });
      showNotice("历史结果已保存到我的资产。");
    },
    [clearAssetListCache, clearHistoryListCache, refreshAssets, refreshHistory, showNotice]
  );

  const batchDeleteHistory = useCallback(() => {
    if (selectedHistoryIds.length === 0) return;
    const idsToDelete = [...selectedHistoryIds];
    void historyService.batchDelete(idsToDelete).then(() => {
      removeHistoryItemsFromList(idsToDelete);
      setSelectedHistoryIds([]);
      setHistoryBatchMode(false);
      void refreshHistory({ force: true });
      showNotice("已批量删除历史记录。");
    });
  }, [refreshHistory, removeHistoryItemsFromList, selectedHistoryIds, setHistoryBatchMode, setSelectedHistoryIds, showNotice]);

  const batchDownloadHistory = useCallback(() => {
    const selected = new Set(selectedHistoryIds);
    const downloadableItems = historyItems.filter((item) => selected.has(item.id) && item.status === "success" && item.url);
    if (downloadableItems.length === 0) {
      showNotice("选中的历史里没有可下载结果。");
      return;
    }

    if (canUseDesktopAssetStorage()) {
      void (async () => {
        let savedCount = 0;
        for (const item of downloadableItems) {
          try {
            await saveDesktopImageToDownloads({
              mediaRef: item.mediaRef,
              imageUrl: item.url,
              fileName: item.title,
              mimeType: item.mimeType,
            });
            savedCount += 1;
          } catch {
            // Continue saving the rest of the selected history images.
          }
        }

        showNotice(savedCount > 0 ? `已保存 ${savedCount} 个历史结果。` : "历史结果保存失败。");
      })();
      return;
    }

    downloadableItems.forEach((item, index) => {
      window.setTimeout(() => {
        const link = document.createElement("a");
        link.href = item.url ?? "";
        link.download = item.title;
        document.body.appendChild(link);
        link.click();
        link.remove();
      }, index * 120);
    });
    showNotice(`已开始下载 ${downloadableItems.length} 个历史结果。`);
  }, [historyItems, selectedHistoryIds, showNotice]);

  const batchSaveHistoryToAssets = useCallback(async () => {
    if (selectedHistoryIds.length === 0) return;
    const selected = new Set(selectedHistoryIds);
    const saveableIds = historyItems.filter((item) => selected.has(item.id) && item.status === "success" && item.url).map((item) => item.id);
    if (saveableIds.length === 0) {
      showNotice("选中的历史里没有可保存结果。");
      return;
    }

    const assets = await historyService.batchSaveToAssets(saveableIds);
    clearHistoryListCache();
    clearAssetListCache();
    await refreshHistory({ force: true });
    await refreshAssets({ force: true });
    setSelectedHistoryIds([]);
    showNotice(`已保存 ${assets.length} 个历史结果到资产库。`);
  }, [clearAssetListCache, clearHistoryListCache, historyItems, refreshAssets, refreshHistory, selectedHistoryIds, setSelectedHistoryIds, showNotice]);

  return {
    useAssetOnCanvas,
    deleteAsset,
    uploadAsset,
    startAssetDrag,
    useHistoryItemOnCanvas,
    deleteHistoryItem,
    saveHistoryItemToAsset,
    batchDeleteHistory,
    batchDownloadHistory,
    batchSaveHistoryToAssets,
  };
}
