import { addEdge } from "@xyflow/react";
import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { historyService } from "../asset-history-service";
import { createSafeErrorDiagnostic } from "../canvas-operation-notices";
import { prepareRemoteImageResultAsset } from "../image-result-asset";
import type { MultiAngleEditorValue } from "../multi-angle/multi-angle-editor-state";
import { requestMultiAngleGeneration } from "../multi-angle/multi-angle-generation-client";
import { buildMultiAngleGenerationOperation } from "../multi-angle/multi-angle-generation-operation";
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

type ReadImageDimensions = (imageUrl: string) => Promise<{ width?: number; height?: number }>;
type ResolveModelImageUrl = (url: string, options?: { preserveDimensions?: boolean }) => Promise<string>;

export type ImageMultiAngleRunnerInput = {
  nodeId: string;
  editorValue: MultiAngleEditorValue;
};

type UseImageMultiAngleRunnerOptions = {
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
  getImageModelId: (model: string) => string;
  getImageModelConfigId: (model: string) => string | undefined;
  resolveModelImageUrl: ResolveModelImageUrl;
  resultNodeGap: number;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
};

function getSafeMetadataImageUrl(url: string | undefined) {
  if (!url || url.startsWith("blob:") || url.startsWith("data:")) return undefined;
  return url;
}

function createCancelledError() {
  const error = new Error("MULTI_ANGLE_GENERATION_CANCELLED");
  error.name = "AbortError";
  return error;
}

function isCancelledError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

export function useImageMultiAngleRunner({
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
  resolveModelImageUrl,
  resultNodeGap,
  normalizeWorkflowRunErrorMessage,
}: UseImageMultiAngleRunnerOptions) {
  const abortControllerRef = useRef<AbortController | null>(null);

  const cancelImageMultiAngle = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  useEffect(() => cancelImageMultiAngle, [cancelImageMultiAngle]);

  const runImageMultiAngle = useCallback(
    async (input: ImageMultiAngleRunnerInput) => {
      let beforeSnapshot = getCurrentCanvasSnapshot();
      let sourceNode = beforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!sourceNode || sourceNode.data.kind !== "image") {
        throw new Error("没有找到可进行多角度生成的图片节点。");
      }

      await stabilizeWorkflowImageNodeSource(sourceNode);
      beforeSnapshot = getCurrentCanvasSnapshot();
      sourceNode = beforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!sourceNode || sourceNode.data.kind !== "image") {
        throw new Error("没有找到可进行多角度生成的图片节点。");
      }

      const imageParams = sourceNode.data.params as WorkflowImageParams;
      const sourceImageUrl = imageParams.sourceImageUrl;
      if (!sourceImageUrl) {
        throw new Error("这个图片节点没有可进行多角度生成的原图。");
      }

      abortControllerRef.current?.abort();
      const abortController = new AbortController();
      abortControllerRef.current = abortController;
      const providerId = input.editorValue.providerId?.trim() || undefined;
      const requestEditorValue: MultiAngleEditorValue = {
        ...input.editorValue,
        model: providerId ? input.editorValue.model : getImageModelId(input.editorValue.model),
        ...(providerId ? { providerId } : { providerId: undefined }),
      };
      const runId = `run-${sourceNode.id}-multi-angle-${Date.now()}`;
      const startedAt = new Date().toISOString();
      showNotice("多角度生成中，正在按当前相机视角处理原图。");

      try {
        const generation = await requestMultiAngleGeneration(
          {
            editorValue: requestEditorValue,
            sourceImageUrl,
            sourceWidth: imageParams.sourceImageWidth,
            sourceHeight: imageParams.sourceImageHeight,
            fallbackAspectRatio: imageParams.aspectRatio,
            fallbackResolution: imageParams.resolution,
            quality: imageParams.quality,
            modelConfigId: providerId ? undefined : getImageModelConfigId(input.editorValue.model),
          },
          {
            signal: abortController.signal,
            resolveSourceImageUrl: resolveModelImageUrl,
          }
        );
        if (abortController.signal.aborted) throw createCancelledError();

        const generatedAt = Date.now();
        const results = await Promise.all(
          generation.imageUrls.map(async (imageUrl, index) => {
            const imageName =
              generation.imageUrls.length > 1
                ? `multi-angle-${generatedAt}-${index + 1}.png`
                : `multi-angle-${generatedAt}.png`;
            const preparedAsset = await prepareRemoteImageResultAsset({
              imageUrl,
              imageName,
              readImageDimensions,
              trackAssetObjectUrl,
            });

            return {
              ...preparedAsset,
              imageName,
              completedAt: new Date().toISOString(),
            };
          })
        );
        if (abortController.signal.aborted) throw createCancelledError();

        const operation = buildMultiAngleGenerationOperation({
          activeCanvasId,
          beforeSnapshot,
          sourceNode,
          sourceImageParams: imageParams,
          safeSourceImageUrl: getSafeMetadataImageUrl(sourceImageUrl),
          editorValue: requestEditorValue,
          prompt: generation.prompt,
          outputSize: generation.outputSize,
          requestedCount: generation.request.count,
          generatedAt,
          runId,
          startedAt,
          resultNodeGap,
          results,
          createImageNode: (position, index) => createWorkflowNode("image", position, index),
          addResultEdge: (edge, currentEdges) => addEdge(edge, currentEdges),
          ensureReferenceForResultEdge: ensureReferenceForEdge,
          createSnapshot: (nodes, edges, selection) =>
            createCanvasSnapshotRef.current(nodes, edges, selection),
        });

        let historyWriteFailed = false;
        await Promise.all(
          operation.historyItemPayloads.map(async (historyItem) => {
            try {
              await historyService.createHistoryItem(historyItem.payload);
            } catch (error) {
              historyWriteFailed = true;
              console.warn("[workflow-canvas] failed to create multi-angle history item", {
                nodeId: historyItem.nodeId,
                runId,
                batchIndex: historyItem.batchIndex,
                ...createSafeErrorDiagnostic(error),
              });
            }
          })
        );
        clearHistoryListCache();
        if (activeModal === "history") void refreshHistory({ force: true });

        applyCanvasStateChange(operation.historyLabel, operation.afterSnapshot, beforeSnapshot);
        showNotice(
          historyWriteFailed
            ? "多角度生成完成，但历史库写入失败。"
            : operation.noticeMessage
        );
        return operation;
      } catch (error) {
        const message = isCancelledError(error)
          ? "已取消多角度生成。"
          : normalizeWorkflowRunErrorMessage(error, "多角度图片生成失败，请稍后重试。");
        showNotice(message);
        throw new Error(message);
      } finally {
        if (abortControllerRef.current === abortController) {
          abortControllerRef.current = null;
        }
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
      resolveModelImageUrl,
      resultNodeGap,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );

  return { runImageMultiAngle, cancelImageMultiAngle };
}
