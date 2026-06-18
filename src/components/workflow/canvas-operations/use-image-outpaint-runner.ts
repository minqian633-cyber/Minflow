import { useCallback, type MutableRefObject } from "react";
import { addEdge } from "@xyflow/react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { createHistoryWriteFailureNotice, createSafeErrorDiagnostic } from "../canvas-operation-notices";
import { executeOutpaintCommand } from "../expand/outpaint-command-executor";
import { planOutpaintCommandDryRun } from "../expand/outpaint-command-dry-run";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "../expand/expand-geometry";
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

type ReadImageDimensions = (sourceImageUrl: string) => Promise<{ width?: number; height?: number }>;
type ResolveImageModelId = (model: string) => string;
type ResolveImageModelConfigId = (model: string) => string | undefined;

export type ImageOutpaintRunnerInput = {
  nodeId: string;
  prompt: string;
  sourceFrameSize: ExpandSize;
  sourceNaturalSize?: ExpandSize;
  targetFrameRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  aspectRatioPreset: ExpandAspectPreset;
  model: string;
  resolution: WorkflowImageParams["resolution"];
  count: number;
};

type UseImageOutpaintRunnerOptions = {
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
  readImageDimensions: ReadImageDimensions;
  getImageModelId: ResolveImageModelId;
  getImageModelConfigId: ResolveImageModelConfigId;
  resultNodeGap: number;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
};

function getOutpaintAspectRatioLabel(targetFrameRect: ExpandRect, aspectRatioPreset: ExpandAspectPreset, fallback: string) {
  if (aspectRatioPreset !== "custom" && aspectRatioPreset !== "original") return aspectRatioPreset;
  if (targetFrameRect.width <= 0 || targetFrameRect.height <= 0) return fallback;

  const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));
  const roundedWidth = Math.max(1, Math.round(targetFrameRect.width));
  const roundedHeight = Math.max(1, Math.round(targetFrameRect.height));
  const divisor = gcd(roundedWidth, roundedHeight);
  return `${Math.round(roundedWidth / divisor)}:${Math.round(roundedHeight / divisor)}`;
}

function getSafeMetadataImageUrl(url: string | undefined) {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return undefined;
  return url;
}

export function useImageOutpaintRunner({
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
  readImageDimensions,
  getImageModelId,
  getImageModelConfigId,
  resultNodeGap,
  normalizeWorkflowRunErrorMessage,
}: UseImageOutpaintRunnerOptions) {
  const runImageExpand = useCallback(
    async (input: ImageOutpaintRunnerInput) => {
      let generationBeforeSnapshot = getCurrentCanvasSnapshot();
      let generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可扩图的图片节点。");
      }

      await stabilizeWorkflowImageNodeSource(generationTargetNode);
      generationBeforeSnapshot = getCurrentCanvasSnapshot();
      generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可扩图的图片节点。");
      }

      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const sourceImageUrl = imageParams.sourceImageUrl;
      if (!sourceImageUrl) {
        throw new Error("这个图片节点没有可扩图的原图。");
      }

      const sourceNaturalWidth = Math.round(input.sourceNaturalSize?.width || imageParams.sourceImageWidth || 0);
      const sourceNaturalHeight = Math.round(input.sourceNaturalSize?.height || imageParams.sourceImageHeight || 0);
      if (sourceNaturalWidth <= 0 || sourceNaturalHeight <= 0) {
        throw new Error("无法读取原图尺寸，请重新生成或保存为画布资产后再扩图。");
      }

      const expandTotal =
        input.marginsCanvas.left + input.marginsCanvas.top + input.marginsCanvas.right + input.marginsCanvas.bottom;
      if (expandTotal <= 0) {
        throw new Error("请先向外扩展画布范围后再生成。");
      }

      const count = Math.min(Math.max(Math.floor(input.count || 1), 1), 4);
      const runId = `run-${generationTargetNode.id}-outpaint-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const prompt = input.prompt.trim();
      const displayPrompt = prompt || "根据原图自然扩展画面";
      const aspectRatio = getOutpaintAspectRatioLabel(input.targetFrameRect, input.aspectRatioPreset, imageParams.aspectRatio);
      const providerId = typeof imageParams.providerId === "string" && imageParams.providerId.trim() ? imageParams.providerId.trim() : undefined;
      const requestModel = providerId ? imageParams.model : getImageModelId(input.model);
      const requestModelConfigId = providerId ? undefined : getImageModelConfigId(input.model);

      try {
        const outpaintCommandDryRun = planOutpaintCommandDryRun({
          activeCanvasId,
          sourceNode: generationTargetNode,
          sourceImageParams: imageParams,
          sourceFrameSize: input.sourceFrameSize,
          sourceNaturalSize: { width: sourceNaturalWidth, height: sourceNaturalHeight },
          targetFrameRect: input.targetFrameRect,
          marginsCanvas: input.marginsCanvas,
          aspectRatioPreset: input.aspectRatioPreset,
          model: requestModel,
          resolution: input.resolution,
          count,
          prompt,
          generatedAt: Date.now(),
        });
        if (process.env.NODE_ENV === "development") {
          console.info("[workflow-canvas] outpaint command dry-run", {
            commandId: outpaintCommandDryRun.command.commandId,
            commandType: outpaintCommandDryRun.command.type,
            sourceNodeId: outpaintCommandDryRun.command.sourceNodeId,
            diagnostic: outpaintCommandDryRun.diagnostic,
          });
        }
      } catch (error) {
        if (process.env.NODE_ENV === "development") {
          console.warn("[workflow-canvas] outpaint command dry-run failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      showNotice("扩图生成中，正在创建统一目标画布和合并 mask。");

      try {
        const { operation } = await executeOutpaintCommand({
          activeCanvasId,
          beforeSnapshot: generationBeforeSnapshot,
          sourceNode: generationTargetNode,
          sourceImageParams: imageParams,
          sourceImageUrl,
          safeSourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
          sourceFrameSize: input.sourceFrameSize,
          sourceNaturalSize: { width: sourceNaturalWidth, height: sourceNaturalHeight },
          targetFrameRect: input.targetFrameRect,
          marginsCanvas: input.marginsCanvas,
          aspectRatioPreset: input.aspectRatioPreset,
          model: requestModel,
          providerId,
          modelConfigId: requestModelConfigId,
          resolution: input.resolution,
          count,
          prompt,
          displayPrompt,
          aspectRatio,
          runId,
          startedAt,
          resultNodeGap,
          adapters: {
            apiAdapter: {
              kind: "outpaint-api",
              canRequestOutpaint: true,
            },
            resultAssetAdapter: {
              kind: "result-asset",
              canPrepareRemoteResultAsset: true,
              readImageDimensions,
              trackAssetObjectUrl,
            },
            operationBuilderAdapter: {
              kind: "operation-builder",
              canBuildOperation: true,
              createImageNode: (position, index) => createWorkflowNode("image", position, index),
              addOutpaintEdge: (outpaintEdge, currentEdges) => addEdge(outpaintEdge, currentEdges),
              ensureReferenceForOutpaintEdge: ensureReferenceForEdge,
              createSnapshot: (snapshotNodes, snapshotEdges, selection) =>
                createCanvasSnapshotRef.current(snapshotNodes, snapshotEdges, selection),
            },
          },
        });
        let historyFailureNoticeShown = false;
        operation.historyItemPayloads.forEach((historyItem) => {
          void historyService
            .createHistoryItem(historyItem.payload)
            .catch((error) => {
              console.warn("[workflow-canvas] failed to create outpaint history item", {
                nodeId: historyItem.nodeId,
                runId,
                batchIndex: historyItem.batchIndex,
                ...createSafeErrorDiagnostic(error),
              });
              if (!historyFailureNoticeShown) {
                historyFailureNoticeShown = true;
                showNotice(createHistoryWriteFailureNotice("outpaint"));
              }
            })
            .finally(() => {
              clearHistoryListCache();
              if (activeModal === "history") void refreshHistory({ force: true });
            });
        });

        applyCanvasStateChange(operation.historyLabel, operation.afterSnapshot, generationBeforeSnapshot);
        showNotice(operation.noticeMessage);
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "扩图生成失败，请稍后重试。");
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
      getImageModelConfigId,
      getImageModelId,
      normalizeWorkflowRunErrorMessage,
      readImageDimensions,
      refreshHistory,
      resultNodeGap,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );

  return { runImageExpand };
}
