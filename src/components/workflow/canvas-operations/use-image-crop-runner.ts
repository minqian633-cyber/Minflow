import { useCallback, type MutableRefObject } from "react";
import { addEdge } from "@xyflow/react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { createHistoryWriteFailureNotice, createSafeErrorDiagnostic } from "../canvas-operation-notices";
import { executeCropCommand } from "../crop/crop-command-executor";
import { planCropCommandDryRun } from "../crop/crop-command-dry-run";
import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "../crop/crop-geometry";
import { buildRedrawCommandResultNodePosition } from "../redraw/redraw-command-executor";
import { historyService } from "../asset-history-service";
import { createWorkflowNode } from "../workflow-data";
import { ensureReferenceForEdge } from "../workflow-reference-sync";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowModal,
} from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

export type ImageCropRunnerInput = {
  nodeId: string;
  sourceFrameSize: CropSize;
  sourceNaturalSize: CropSize;
  cropFrameRect: CropRect;
  cropPixelRect: CropPixelRect;
  aspectRatioPreset: CropAspectPreset;
};

type UseImageCropRunnerOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearHistoryListCache: () => void;
  refreshHistory: (options?: { force?: boolean; append?: boolean }) => Promise<void>;
  showNotice: (message: string) => void;
  stabilizeWorkflowImageNodeSource: (node: WorkflowCanvasNode) => Promise<unknown>;
  trackAssetObjectUrl: (url: string) => string;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
};

function getCropAspectRatioLabel(cropPixelRect: CropPixelRect, aspectRatioPreset: CropAspectPreset, fallback: string) {
  if (aspectRatioPreset !== "custom" && aspectRatioPreset !== "original") return aspectRatioPreset;
  if (cropPixelRect.width <= 0 || cropPixelRect.height <= 0) return fallback;

  const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));
  const roundedWidth = Math.max(1, Math.round(cropPixelRect.width));
  const roundedHeight = Math.max(1, Math.round(cropPixelRect.height));
  const divisor = gcd(roundedWidth, roundedHeight);
  return `${Math.round(roundedWidth / divisor)}:${Math.round(roundedHeight / divisor)}`;
}

function getSafeMetadataImageUrl(url: string | undefined) {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return undefined;
  return url;
}

function getCropResultNodePosition(sourceNode: WorkflowCanvasNode, sourceParams: WorkflowImageParams) {
  return buildRedrawCommandResultNodePosition({ sourceNode, sourceImageParams: sourceParams }).resultNodePosition;
}

export function useImageCropRunner({
  activeCanvasId,
  activeModal,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearHistoryListCache,
  refreshHistory,
  showNotice,
  stabilizeWorkflowImageNodeSource,
  trackAssetObjectUrl,
  normalizeWorkflowRunErrorMessage,
}: UseImageCropRunnerOptions) {
  const runImageCrop = useCallback(
    async (input: ImageCropRunnerInput) => {
      let generationBeforeSnapshot = getCurrentCanvasSnapshot();
      let generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可裁剪的图片节点。");
      }

      await stabilizeWorkflowImageNodeSource(generationTargetNode);
      generationBeforeSnapshot = getCurrentCanvasSnapshot();
      generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可裁剪的图片节点。");
      }

      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const sourceImageUrl = imageParams.sourceImageUrl;
      if (!sourceImageUrl) {
        throw new Error("这个图片节点没有可裁剪的原图。");
      }

      const cropPixelRect = {
        x: Math.max(0, Math.round(input.cropPixelRect.x)),
        y: Math.max(0, Math.round(input.cropPixelRect.y)),
        width: Math.max(1, Math.round(input.cropPixelRect.width)),
        height: Math.max(1, Math.round(input.cropPixelRect.height)),
      };
      const sourceNaturalWidth = Math.round(input.sourceNaturalSize?.width || imageParams.sourceImageWidth || 0);
      const sourceNaturalHeight = Math.round(input.sourceNaturalSize?.height || imageParams.sourceImageHeight || 0);
      if (sourceNaturalWidth <= 0 || sourceNaturalHeight <= 0) {
        throw new Error("无法读取原图尺寸，请重新生成或保存为画布资产后再裁剪。");
      }
      if (cropPixelRect.x >= sourceNaturalWidth || cropPixelRect.y >= sourceNaturalHeight) {
        throw new Error("裁剪区域超出原图范围，请重新选择裁剪框。");
      }

      cropPixelRect.width = Math.min(cropPixelRect.width, sourceNaturalWidth - cropPixelRect.x);
      cropPixelRect.height = Math.min(cropPixelRect.height, sourceNaturalHeight - cropPixelRect.y);
      if (cropPixelRect.width <= 0 || cropPixelRect.height <= 0) {
        throw new Error("裁剪区域太小，请重新选择裁剪框。");
      }

      const generatedAt = Date.now();
      const runId = `run-${generationTargetNode.id}-crop-${generatedAt}`;
      const startedAt = new Date().toISOString();
      const imageName = `crop-${generatedAt}.png`;
      const prompt = "本地裁剪";
      const aspectRatio = getCropAspectRatioLabel(cropPixelRect, input.aspectRatioPreset, imageParams.aspectRatio);
      const displayWidth = Math.min(720, Math.max(140, Math.round(input.cropFrameRect.width || Math.min(cropPixelRect.width, 360))));
      const displayHeight = Math.max(1, Math.round((displayWidth * cropPixelRect.height) / cropPixelRect.width));

      try {
        const cropCommandDryRun = planCropCommandDryRun({
          activeCanvasId,
          sourceNode: generationTargetNode,
          sourceImageParams: imageParams,
          sourceFrameSize: input.sourceFrameSize,
          sourceNaturalSize: { width: sourceNaturalWidth, height: sourceNaturalHeight },
          cropFrameRect: input.cropFrameRect,
          cropPixelRect,
          aspectRatioPreset: input.aspectRatioPreset,
          generatedAt,
        });
        if (process.env.NODE_ENV === "development") {
          console.info("[workflow-canvas] crop command dry-run", {
            commandId: cropCommandDryRun.command.commandId,
            commandType: cropCommandDryRun.command.type,
            sourceNodeId: cropCommandDryRun.command.sourceNodeId,
            diagnostic: cropCommandDryRun.diagnostic,
          });
        }
      } catch (error) {
        if (process.env.NODE_ENV === "development") {
          console.warn("[workflow-canvas] crop command dry-run failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      try {
        const { operation } = await executeCropCommand({
          activeCanvasId,
          beforeSnapshot: generationBeforeSnapshot,
          sourceNode: generationTargetNode,
          sourceImageParams: imageParams,
          sourceImageUrl,
          safeSourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
          sourceFrameSize: input.sourceFrameSize,
          sourceNaturalSize: { width: sourceNaturalWidth, height: sourceNaturalHeight },
          cropFrameRect: input.cropFrameRect,
          cropPixelRect,
          aspectRatioPreset: input.aspectRatioPreset,
          imageName,
          generatedAt,
          runId,
          startedAt,
          prompt,
          aspectRatio,
          displaySize: { width: displayWidth, height: displayHeight },
          resultNodePosition: getCropResultNodePosition(generationTargetNode, imageParams),
          adapters: {
            runtimeDisplayAdapter: {
              kind: "runtime-display",
              canCreateRuntimeDisplayUrl: true,
              canTrackRuntimeDisplayUrl: true,
              trackRuntimeDisplayUrl: trackAssetObjectUrl,
            },
            operationBuilderAdapter: {
              kind: "operation-builder",
              canBuildOperation: true,
              createImageNode: (position, index) => createWorkflowNode("image", position, index),
              addCropEdge: (cropEdge, currentEdges) => addEdge(cropEdge, currentEdges),
              ensureReferenceForCropEdge: ensureReferenceForEdge,
              createSnapshot: (snapshotNodes, snapshotEdges, selection) =>
                createCanvasSnapshotRef.current(snapshotNodes, snapshotEdges, selection),
            },
          },
        });

        applyCanvasStateChange("裁剪图片", operation.afterSnapshot, generationBeforeSnapshot);
        showNotice(operation.noticeMessage);

        void historyService
          .createHistoryItem(operation.historyItemPayload)
          .catch((error) => {
            console.warn("[workflow-canvas] failed to create crop history item", {
              nodeId: operation.cropNodeId,
              runId,
              ...createSafeErrorDiagnostic(error),
            });
            showNotice(createHistoryWriteFailureNotice("crop"));
          })
          .finally(() => {
            clearHistoryListCache();
            if (activeModal === "history") void refreshHistory({ force: true });
          });
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "裁剪失败");
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      clearHistoryListCache,
      createCanvasSnapshotRef,
      getCurrentCanvasSnapshot,
      normalizeWorkflowRunErrorMessage,
      refreshHistory,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );

  return { runImageCrop };
}
