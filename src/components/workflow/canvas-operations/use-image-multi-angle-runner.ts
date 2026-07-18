import { addEdge } from "@xyflow/react";
import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { historyService } from "../asset-history-service";
import { createSafeErrorDiagnostic } from "../canvas-operation-notices";
import { prepareRemoteImageResultAsset } from "../image-result-asset";
import type { MultiAngleEditorValue } from "../multi-angle/multi-angle-editor-state";
import { requestMultiAngleGeneration } from "../multi-angle/multi-angle-generation-client";
import {
  buildMultiAngleGenerationFailureOperation,
  buildMultiAngleGenerationStartOperation,
  buildMultiAngleGenerationSuccessOperation,
  type MultiAngleLifecycleHistoryItemEntry,
  type MultiAngleLifecycleHistoryPatchEntry,
} from "../multi-angle/multi-angle-generation-lifecycle";
import { buildMultiAngleGenerationRequest } from "../multi-angle/multi-angle-generation-request";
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
  imageGenerationControllersRef: MutableRefObject<globalThis.Map<string, AbortController>>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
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

function getInputArtifactIds(sourceNode: WorkflowCanvasNode, imageParams: WorkflowImageParams) {
  return [imageParams.sourceImageArtifactId || sourceNode.id].filter(
    (id): id is string => Boolean(id)
  );
}

function getHistoryEntryByNodeId(
  entries: MultiAngleLifecycleHistoryItemEntry[],
  nodeId: string
) {
  return entries.find((entry) => entry.nodeId === nodeId);
}

async function createRunningHistoryItems(entries: MultiAngleLifecycleHistoryItemEntry[]) {
  const historyIdsByNodeId = new Map<string, string>();
  let writeFailed = false;

  for (const entry of entries) {
    try {
      const historyItem = await historyService.createHistoryItem(entry.payload);
      historyIdsByNodeId.set(entry.nodeId, historyItem.id);
    } catch (error) {
      writeFailed = true;
      console.warn("[workflow-canvas] failed to create running multi-angle history item", {
        nodeId: entry.nodeId,
        batchIndex: entry.batchIndex,
        ...createSafeErrorDiagnostic(error),
      });
    }
  }

  return { historyIdsByNodeId, writeFailed };
}

async function writeCompletedHistoryItems(input: {
  runningEntries: MultiAngleLifecycleHistoryItemEntry[];
  historyIdsByNodeId: Map<string, string>;
  successEntries: MultiAngleLifecycleHistoryItemEntry[];
  failurePatches: MultiAngleLifecycleHistoryPatchEntry[];
}) {
  let writeFailed = false;

  for (const entry of input.successEntries) {
    try {
      const historyId = input.historyIdsByNodeId.get(entry.nodeId);
      if (historyId) {
        await historyService.updateHistoryItem(historyId, entry.payload);
      } else {
        await historyService.createHistoryItem(entry.payload);
      }
    } catch (error) {
      writeFailed = true;
      console.warn("[workflow-canvas] failed to settle multi-angle success history item", {
        nodeId: entry.nodeId,
        batchIndex: entry.batchIndex,
        ...createSafeErrorDiagnostic(error),
      });
    }
  }

  for (const entry of input.failurePatches) {
    try {
      const historyId = input.historyIdsByNodeId.get(entry.nodeId);
      if (historyId) {
        await historyService.updateHistoryItem(historyId, entry.patch);
        continue;
      }

      const runningEntry = getHistoryEntryByNodeId(input.runningEntries, entry.nodeId);
      const status = entry.patch.status;
      if (!runningEntry || (status !== "failed" && status !== "cancelled")) continue;
      await historyService.createHistoryItem({
        ...runningEntry.payload,
        ...entry.patch,
        status,
      });
    } catch (error) {
      writeFailed = true;
      console.warn("[workflow-canvas] failed to settle multi-angle failure history item", {
        nodeId: entry.nodeId,
        batchIndex: entry.batchIndex,
        ...createSafeErrorDiagnostic(error),
      });
    }
  }

  return { writeFailed };
}

export function useImageMultiAngleRunner({
  activeCanvasId,
  activeModal,
  imageGenerationControllersRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasSnapshot,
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
  const editorAbortControllerRef = useRef<AbortController | null>(null);

  const cancelImageMultiAngle = useCallback(() => {
    editorAbortControllerRef.current?.abort();
  }, []);

  useEffect(() => cancelImageMultiAngle, [cancelImageMultiAngle]);

  const runImageMultiAngle = useCallback(
    async (input: ImageMultiAngleRunnerInput) => {
      const abortController = new AbortController();
      editorAbortControllerRef.current = abortController;
      let generationStarted = false;

      try {
        let beforeSnapshot = getCurrentCanvasSnapshot();
        let sourceNode = beforeSnapshot.nodes.find((node) => node.id === input.nodeId);
        if (!sourceNode || sourceNode.data.kind !== "image") {
          throw new Error("没有找到可进行多角度生成的图片节点。");
        }

        await stabilizeWorkflowImageNodeSource(sourceNode);
        if (abortController.signal.aborted) throw createCancelledError();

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

        const providerId = input.editorValue.providerId?.trim() || undefined;
        const requestEditorValue: MultiAngleEditorValue = {
          ...input.editorValue,
          model: providerId ? input.editorValue.model : getImageModelId(input.editorValue.model),
          ...(providerId ? { providerId } : { providerId: undefined }),
        };
        const requestInput = {
          editorValue: requestEditorValue,
          sourceImageUrl,
          sourceWidth: imageParams.sourceImageWidth,
          sourceHeight: imageParams.sourceImageHeight,
          fallbackAspectRatio: imageParams.aspectRatio,
          fallbackResolution: imageParams.resolution,
          quality: imageParams.quality,
          modelConfigId: providerId ? undefined : getImageModelConfigId(input.editorValue.model),
        };
        const requestDecision = buildMultiAngleGenerationRequest(requestInput);
        if (abortController.signal.aborted) throw createCancelledError();

        const generatedAt = Date.now();
        const runId = `run-${sourceNode.id}-multi-angle-${generatedAt}`;
        const startedAt = new Date(generatedAt).toISOString();
        const safeSourceImageUrl = getSafeMetadataImageUrl(sourceImageUrl);
        const inputArtifactIds = getInputArtifactIds(sourceNode, imageParams);
        const startOperation = buildMultiAngleGenerationStartOperation({
          activeCanvasId,
          beforeSnapshot,
          sourceNode,
          sourceImageParams: imageParams,
          safeSourceImageUrl,
          editorValue: requestEditorValue,
          prompt: requestDecision.prompt,
          outputSize: requestDecision.outputSize,
          requestedCount: requestDecision.request.count,
          runId,
          startedAt,
          generatedAt,
          resultNodeGap,
          createImageNode: (position, index) => createWorkflowNode("image", position, index),
          addResultEdge: (edge, currentEdges) => addEdge(edge, currentEdges),
          ensureReferenceForResultEdge: ensureReferenceForEdge,
          createSnapshot: (nodes, edges, selection) =>
            createCanvasSnapshotRef.current(nodes, edges, selection),
        });

        startOperation.placeholderNodeIds.forEach((nodeId) => {
          imageGenerationControllersRef.current.set(nodeId, abortController);
        });
        applyCanvasSnapshot(startOperation.afterSnapshot);
        generationStarted = true;
        showNotice("多角度生成已开始，结果节点正在生成中。");

        const runGenerationInBackground = async () => {
          let historyWriteFailed = false;
          let historyIdsByNodeId = new Map<string, string>();

          try {
            const runningHistory = await createRunningHistoryItems(
              startOperation.historyItemPayloads
            );
            historyIdsByNodeId = runningHistory.historyIdsByNodeId;
            historyWriteFailed = runningHistory.writeFailed;
            clearHistoryListCache();
            if (activeModal === "history") void refreshHistory({ force: true });

            const generation = await requestMultiAngleGeneration(requestInput, {
              signal: abortController.signal,
              resolveSourceImageUrl: resolveModelImageUrl,
            });
            if (abortController.signal.aborted) throw createCancelledError();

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

            const successOperation = buildMultiAngleGenerationSuccessOperation({
              activeCanvasId,
              currentSnapshot: getCurrentCanvasSnapshot(),
              sourceNode,
              sourceImageParams: imageParams,
              safeSourceImageUrl,
              editorValue: requestEditorValue,
              prompt: generation.prompt,
              outputSize: generation.outputSize,
              requestedCount: generation.request.count,
              runId,
              startedAt,
              generatedAt,
              placeholderNodeIds: startOperation.placeholderNodeIds,
              results,
              createSnapshot: (nodes, edges, selection) =>
                createCanvasSnapshotRef.current(nodes, edges, selection),
            });
            const completedHistory = await writeCompletedHistoryItems({
              runningEntries: startOperation.historyItemPayloads,
              historyIdsByNodeId,
              successEntries: successOperation.historyItemPayloads,
              failurePatches: successOperation.historyFailurePatches,
            });
            historyWriteFailed = historyWriteFailed || completedHistory.writeFailed;
            clearHistoryListCache();
            if (activeModal === "history") void refreshHistory({ force: true });

            applyCanvasSnapshot(successOperation.afterSnapshot);
            showNotice(
              historyWriteFailed
                ? `${successOperation.noticeMessage} 但历史库写入失败。`
                : successOperation.noticeMessage
            );
          } catch (error) {
            const cancelled = isCancelledError(error);
            const message = cancelled
              ? "已取消多角度生成。"
              : normalizeWorkflowRunErrorMessage(
                  error,
                  "多角度图片生成失败，请稍后重试。"
                );
            const failureOperation = buildMultiAngleGenerationFailureOperation({
              currentSnapshot: getCurrentCanvasSnapshot(),
              placeholderNodeIds: startOperation.placeholderNodeIds,
              inputArtifactIds,
              runId,
              startedAt,
              completedAt: new Date().toISOString(),
              message,
              cancelled,
              createSnapshot: (nodes, edges, selection) =>
                createCanvasSnapshotRef.current(nodes, edges, selection),
            });
            const completedHistory = await writeCompletedHistoryItems({
              runningEntries: startOperation.historyItemPayloads,
              historyIdsByNodeId,
              successEntries: [],
              failurePatches: failureOperation.historyPatches,
            });
            historyWriteFailed = historyWriteFailed || completedHistory.writeFailed;
            clearHistoryListCache();
            if (activeModal === "history") void refreshHistory({ force: true });

            applyCanvasSnapshot(failureOperation.afterSnapshot);
            showNotice(
              historyWriteFailed ? `${message} 历史库写入失败。` : message
            );
          } finally {
            startOperation.placeholderNodeIds.forEach((nodeId) => {
              if (imageGenerationControllersRef.current.get(nodeId) === abortController) {
                imageGenerationControllersRef.current.delete(nodeId);
              }
            });
          }
        };

        void runGenerationInBackground();
        if (editorAbortControllerRef.current === abortController) {
          // Placeholder nodes now own background cancellation through their per-node controllers.
          editorAbortControllerRef.current = null;
        }
        return { placeholderNodeIds: startOperation.placeholderNodeIds };
      } catch (error) {
        if (!generationStarted && editorAbortControllerRef.current === abortController) {
          editorAbortControllerRef.current = null;
        }
        const message = isCancelledError(error)
          ? "已取消多角度生成。"
          : normalizeWorkflowRunErrorMessage(
              error,
              "多角度图片生成失败，请稍后重试。"
            );
        showNotice(message);
        throw new Error(message);
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasSnapshot,
      clearHistoryListCache,
      createCanvasSnapshotRef,
      getCurrentCanvasSnapshot,
      getImageModelConfigId,
      getImageModelId,
      imageGenerationControllersRef,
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
