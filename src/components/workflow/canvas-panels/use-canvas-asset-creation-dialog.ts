import { useCallback, useMemo, useState, type MutableRefObject } from "react";
import { assetService, historyService } from "../asset-history-service";
import type { HistoryItem } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { blobToDataUrl } from "../canvas-operations/model-reference-image-helpers";
import {
  addCanvasAssetRefs,
  buildSavedFromCanvasAssetPayload,
  detectDuplicateCanvasAssetRefs,
  extractCanvasAssetSourceFromHistory,
  extractCanvasAssetSourceFromNode,
  getCanvasAssetCandidateNodes,
  isImageAssetCandidate,
  type CanvasAssetGroup,
  type CanvasAssetSource,
} from "../canvas-assets";
import { getWorkflowAsset } from "../workflow-storage";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowModal,
} from "../workflow-types";
import type { AddCanvasAssetsDialogCandidate, AddCanvasAssetsDialogState } from "./AddCanvasAssetsDialog";
import { ASSET_HISTORY_PAGE_LIMIT } from "./asset-history-panel-constants";
import { buildAddCanvasAssetsDialogStats } from "./asset-creation-dialog-helpers";
import type { AssetPanelRefreshOptions } from "./use-assets-panel";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseCanvasAssetCreationDialogOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  canvasAssetRefs: WorkflowCanvasAssetRef[];
  projectId?: string;
  selectedGroupId: string | null;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearAssetListCache: () => void;
  refreshAssets: (options?: AssetPanelRefreshOptions) => Promise<void> | void;
  showNotice: (message: string) => void;
};

async function resolveCanvasAssetSourceForWrite(node: WorkflowCanvasNode, source: CanvasAssetSource): Promise<CanvasAssetSource> {
  if (!source.url.startsWith("blob:")) return source;

  const params = node.data.params as WorkflowImageParams;
  let sourceBlob: Blob | null = null;
  if (params.sourceImageArtifactId) {
    const storedAsset = await getWorkflowAsset(params.sourceImageArtifactId).catch(() => null);
    sourceBlob = storedAsset?.blob ?? null;
  }
  if (!sourceBlob) {
    const response = await fetch(source.url);
    if (!response.ok) throw new Error("canvas-asset-blob-fetch-failed");
    sourceBlob = await response.blob();
  }
  if (!sourceBlob || sourceBlob.size === 0) throw new Error("canvas-asset-empty-blob");

  const dataUrl = await blobToDataUrl(sourceBlob);
  return {
    ...source,
    url: dataUrl,
    previewUrl: dataUrl,
    thumbnailUrl: source.thumbnailUrl?.startsWith("blob:") ? undefined : source.thumbnailUrl,
    mediaRef: undefined,
    thumbnailRef: undefined,
    previewRef: undefined,
    mimeType: sourceBlob.type || source.mimeType,
    sizeBytes: sourceBlob.size || source.sizeBytes,
  };
}

export function useCanvasAssetCreationDialog({
  activeCanvasId,
  activeModal,
  canvasAssetRefs,
  projectId,
  selectedGroupId,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearAssetListCache,
  refreshAssets,
  showNotice,
}: UseCanvasAssetCreationDialogOptions) {
  const [assetCreationDialog, setAssetCreationDialog] = useState<AddCanvasAssetsDialogState | null>(null);
  const [assetCreationGroup, setAssetCreationGroup] = useState<CanvasAssetGroup | "all">("other");
  const [assetCreationSaving, setAssetCreationSaving] = useState(false);

  const openCanvasAssetCreationDialog = useCallback(async (targetNodeIds?: string[]) => {
    const snapshot = getCurrentCanvasSnapshot();
    const selectedNodes = getCanvasAssetCandidateNodes(snapshot.nodes, targetNodeIds ?? snapshot.selection.selectedNodeIds);

    if (selectedNodes.length === 0) {
      showNotice(selectedGroupId ? "请先选中组内图片节点后再创建资产" : "当前选区没有可添加的图片节点");
      return;
    }

    const imageNodes = selectedNodes.filter(isImageAssetCandidate);
    const skippedNonImage = selectedNodes.length - imageNodes.length;
    if (imageNodes.length === 0) {
      showNotice("当前选区没有可添加的图片节点");
      return;
    }

    let historyItemsForMatch: HistoryItem[] = [];
    const nodesNeedingHistory = imageNodes.filter((node) => !extractCanvasAssetSourceFromNode(node));
    if (nodesNeedingHistory.length > 0) {
      try {
        const historyResult = await historyService.listHistory({
          canvasId: activeCanvasId,
          mediaType: "image",
          sort: "desc",
          limit: ASSET_HISTORY_PAGE_LIMIT,
        });
        historyItemsForMatch = historyResult.items;
      } catch (error) {
        console.warn("[workflow-canvas] failed to inspect image history for canvas asset creation", error);
      }
    }

    const candidates: AddCanvasAssetsDialogCandidate[] = [];
    let skippedUnstable = 0;
    for (const node of imageNodes) {
      const source = extractCanvasAssetSourceFromNode(node) ?? extractCanvasAssetSourceFromHistory(node, historyItemsForMatch);
      if (!source) {
        skippedUnstable += 1;
        continue;
      }
      candidates.push({ node, source });
    }

    if (skippedNonImage > 0 || skippedUnstable > 0) {
      const parts = [
        skippedNonImage > 0 ? `已跳过 ${skippedNonImage} 个非图片节点` : "",
        skippedUnstable > 0 ? `部分图片缺少可保存的图片来源，已跳过 ${skippedUnstable} 个` : "",
      ].filter(Boolean);
      showNotice(parts.join(" / "));
    }

    setAssetCreationGroup("other");
    setAssetCreationDialog({
      candidates,
      selectedCount: selectedNodes.length,
      imageCount: imageNodes.length,
      skippedNonImage,
      skippedUnstable,
    });
  }, [activeCanvasId, getCurrentCanvasSnapshot, selectedGroupId, showNotice]);

  const closeCanvasAssetCreationDialog = useCallback(() => {
    if (assetCreationSaving) return;
    setAssetCreationDialog(null);
  }, [assetCreationSaving]);

  const confirmCanvasAssetCreation = useCallback(async () => {
    if (!assetCreationDialog) return;
    if (assetCreationGroup === "all") {
      showNotice("请选择具体资产分组后再添加");
      return;
    }

    const before = getCurrentCanvasSnapshot();
    const liveNodesById = new globalThis.Map(before.nodes.map((node) => [node.id, node]));
    const activeAssetIds = await assetService
      .listAssets({ scope: "personal", limit: 1000 })
      .then((result) => new Set(result.items.map((asset) => asset.id)))
      .catch(() => null);
    const baseCanvasAssetRefs = activeAssetIds
      ? before.canvasAssetRefs.filter((ref) => activeAssetIds.has(ref.assetId))
      : before.canvasAssetRefs;
    const createdAssets: Array<{ assetId: string; sourceNodeId: string }> = [];
    let duplicateCount = 0;
    let failedCount = 0;

    setAssetCreationSaving(true);
    try {
      for (const candidate of assetCreationDialog.candidates) {
        if (detectDuplicateCanvasAssetRefs(baseCanvasAssetRefs, candidate.node.id, assetCreationGroup)) {
          duplicateCount += 1;
          continue;
        }

        const liveNode = liveNodesById.get(candidate.node.id);
        if (!liveNode || !isImageAssetCandidate(liveNode)) {
          failedCount += 1;
          continue;
        }

        try {
          const writableSource = await resolveCanvasAssetSourceForWrite(liveNode, candidate.source);
          const payload = buildSavedFromCanvasAssetPayload(liveNode, assetCreationGroup, projectId ?? null, activeCanvasId, writableSource);
          const asset = await assetService.createAsset(payload);
          createdAssets.push({ assetId: asset.id, sourceNodeId: liveNode.id });
        } catch (error) {
          failedCount += 1;
          console.warn("[workflow-canvas] failed to create saved canvas asset", error);
        }
      }

      const result = addCanvasAssetRefs(baseCanvasAssetRefs, createdAssets, assetCreationGroup);
      const addedCount = result.addedCount;
      const totalDuplicateCount = duplicateCount + result.duplicateCount;

      if (addedCount > 0) {
        applyCanvasStateChange(
          "创建资产",
          createCanvasSnapshotRef.current(before.nodes, before.edges, before.selection, before.canvasGroups, result.refs),
          before
        );
        clearAssetListCache();
        if (activeModal === "assets") {
          void refreshAssets({ force: true });
        }
      }

      const noticeParts = [
        addedCount > 0 ? `已添加 ${addedCount} 个资产` : "",
        totalDuplicateCount > 0 ? `已跳过 ${totalDuplicateCount} 个已存在资产` : "",
        failedCount > 0 ? `有 ${failedCount} 个资产添加失败` : "",
      ].filter(Boolean);
      showNotice(noticeParts.join(" / ") || "已存在的资产已跳过");
      setAssetCreationDialog(null);
    } finally {
      setAssetCreationSaving(false);
    }
  }, [
    activeCanvasId,
    activeModal,
    applyCanvasStateChange,
    assetCreationDialog,
    assetCreationGroup,
    clearAssetListCache,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    projectId,
    refreshAssets,
    showNotice,
  ]);

  const assetCreationStats = useMemo(
    () =>
      buildAddCanvasAssetsDialogStats({
        dialog: assetCreationDialog,
        group: assetCreationGroup,
        canvasAssetRefs,
      }),
    [assetCreationDialog, assetCreationGroup, canvasAssetRefs]
  );

  return {
    assetCreationDialog,
    assetCreationGroup,
    assetCreationSaving,
    assetCreationStats,
    setAssetCreationGroup,
    openCanvasAssetCreationDialog,
    closeCanvasAssetCreationDialog,
    confirmCanvasAssetCreation,
  };
}
