import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { addEdge } from "@xyflow/react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { shouldKeepRedrawOverlayAfterSubmit } from "../image-edit-mode";
import {
  buildRedrawCommandFailureHistoryPatch,
  buildRedrawCommandFailurePatch,
  buildRedrawCommandRequestParams,
  buildRedrawCommandResultNodePosition,
  buildRedrawCommandRunOptions,
  buildRedrawCommandRunningOperation,
  buildRedrawCommandSuccessHistoryWriteRequests,
  executeRedrawCommand,
} from "../redraw/redraw-command-executor";
import { historyService } from "../asset-history-service";
import { createWorkflowNode } from "../workflow-data";
import { ensureReferenceForEdge } from "../workflow-reference-sync";
import type {
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowModal,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

export type ImageRedrawProcessMode = "auto" | "manual";

export type ImageRedrawRunnerInput = {
  nodeId: string;
  prompt: string;
  maskDataUrl: string;
  maskWidth: number;
  maskHeight: number;
  multiplier?: string;
  processMode?: ImageRedrawProcessMode;
};

type ReadImageDimensions = (imageUrl: string) => Promise<{ width?: number; height?: number }>;
type ResolveModelImageUrl = (url: string, options?: { preserveDimensions?: boolean }) => Promise<string>;
type ResolvePixelLockSourceImageUrl = (url: string) => Promise<string | undefined>;
type UpsertNodeArtifact = (artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) => WorkflowArtifact[];
type UpsertNodeHistoryEntry = (
  history: WorkflowNodeRunHistoryEntry[],
  entry: WorkflowNodeRunHistoryEntry
) => WorkflowNodeRunHistoryEntry[];
type UpdateNodeOutputArtifacts = (
  outputs: WorkflowCanvasNode["data"]["outputs"],
  outputId: string,
  artifactIds: string[]
) => WorkflowCanvasNode["data"]["outputs"];

type UseImageRedrawRunnerOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  activeRedrawNodeId: string | null;
  createCanvasSnapshotRef: MutableRefObject<
    (nodes: WorkflowCanvasNode[], edges: WorkflowCanvasEdge[], selection: CanvasSelectionSnapshot) => CanvasSnapshot
  >;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearHistoryListCache: () => void;
  refreshHistory: (options?: { force?: boolean; append?: boolean }) => Promise<void>;
  showNotice: (message: string) => void;
  stabilizeWorkflowImageNodeSource: (node: WorkflowCanvasNode) => Promise<unknown>;
  trackAssetObjectUrl: (url: string) => string;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  edgesRef: MutableRefObject<WorkflowCanvasEdge[]>;
  selectionRef: MutableRefObject<CanvasSelectionSnapshot>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  setEdges: Dispatch<SetStateAction<WorkflowCanvasEdge[]>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedEdgeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  setActiveRedrawNodeId: Dispatch<SetStateAction<string | null>>;
  getImageModelId: (model: string) => string;
  getImageModelConfigId: (model: string) => string | undefined;
  resolveModelImageUrl: ResolveModelImageUrl;
  resolvePixelLockSourceImageUrl: ResolvePixelLockSourceImageUrl;
  readImageDimensions: ReadImageDimensions;
  upsertNodeArtifact: UpsertNodeArtifact;
  upsertNodeHistoryEntry: UpsertNodeHistoryEntry;
  updateNodeOutputArtifacts: UpdateNodeOutputArtifacts;
};

const REDRAW_RUNNING_NOTICE_MESSAGE = "局部重绘中，已从原图接出新的图片节点。";
const REDRAW_SUCCESS_NOTICE_MESSAGE = "局部重绘完成，已从原图接出新图片节点。";

export function useImageRedrawRunner({
  activeCanvasId,
  activeModal,
  activeRedrawNodeId,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearHistoryListCache,
  refreshHistory,
  showNotice,
  stabilizeWorkflowImageNodeSource,
  trackAssetObjectUrl,
  normalizeWorkflowRunErrorMessage,
  nodesRef,
  edgesRef,
  selectionRef,
  setNodes,
  setEdges,
  setSelectedNodeId,
  setSelectedNodeIds,
  setSelectedEdgeIds,
  setSelectedGroupId,
  setActiveRedrawNodeId,
  getImageModelId,
  getImageModelConfigId,
  resolveModelImageUrl,
  resolvePixelLockSourceImageUrl,
  readImageDimensions,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
  updateNodeOutputArtifacts,
}: UseImageRedrawRunnerOptions) {
  const runImageRedraw = useCallback(
    async (input: ImageRedrawRunnerInput) => {
      let generationBeforeSnapshot = getCurrentCanvasSnapshot();
      let generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可重绘的图片节点。");
      }

      await stabilizeWorkflowImageNodeSource(generationTargetNode);
      generationBeforeSnapshot = getCurrentCanvasSnapshot();
      generationTargetNode = generationBeforeSnapshot.nodes.find((node) => node.id === input.nodeId);
      if (!generationTargetNode || generationTargetNode.data.kind !== "image") {
        throw new Error("没有找到可重绘的图片节点。");
      }

      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const sourceImageUrl = imageParams.sourceImageUrl;
      if (!sourceImageUrl) {
        throw new Error("这个图片节点没有可重绘的原图。");
      }

      if (
        imageParams.sourceImageWidth &&
        imageParams.sourceImageHeight &&
        (imageParams.sourceImageWidth !== input.maskWidth || imageParams.sourceImageHeight !== input.maskHeight)
      ) {
        throw new Error("重绘遮罩尺寸和原图不一致，请重新进入重绘后再试。");
      }

      const runId = `run-${generationTargetNode.id}-redraw-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const { runOptions } = buildRedrawCommandRunOptions({
        prompt: input.prompt,
        processMode: input.processMode,
        multiplier: input.multiplier,
        fallbackMultiplier: imageParams.multiplier,
      });
      const { redrawMultiplier } = runOptions;
      const { resultNodePosition } = buildRedrawCommandResultNodePosition({
        sourceNode: generationTargetNode,
        sourceImageParams: imageParams,
      });
      const { operation: runningOperation } = buildRedrawCommandRunningOperation({
        activeCanvasId,
        beforeSnapshot: generationBeforeSnapshot,
        sourceNode: generationTargetNode,
        sourceImageParams: imageParams,
        sourceImageUrl,
        maskWidth: input.maskWidth,
        maskHeight: input.maskHeight,
        ...runOptions,
        runId,
        startedAt,
        resultNodePosition,
        edgeCreatedAt: Date.now(),
        adapters: {
          runningOperationBuilderAdapter: {
            kind: "running-operation-builder",
            canBuildRunningOperation: true,
            createImageNode: (position, index) => createWorkflowNode("image", position, index),
            addRedrawEdge: (redrawEdge, currentEdges) => addEdge(redrawEdge, currentEdges),
            ensureReferenceForRedrawEdge: ensureReferenceForEdge,
          },
        },
      });
      const { resultBaseNode, edge: redrawEdge, historyParams, inputArtifactIds } = runningOperation;
      const shouldRestoreRedrawOverlayOnFailure = shouldKeepRedrawOverlayAfterSubmit({
        activeRedrawNodeId,
        sourceNodeId: generationTargetNode.id,
      });
      const runningNodes = shouldRestoreRedrawOverlayOnFailure
        ? runningOperation.runningNodes.map((currentNode): WorkflowCanvasNode => {
            if (currentNode.id === generationTargetNode.id) {
              return { ...currentNode, selected: true };
            }
            if (currentNode.id === resultBaseNode.id) {
              return { ...currentNode, selected: false };
            }
            return currentNode;
          })
        : runningOperation.runningNodes;
      let primaryHistoryId: string | null = null;
      let historyStartedAt = startedAt;
      nodesRef.current = runningNodes;
      edgesRef.current = runningOperation.runningEdges;
      setNodes(runningNodes);
      setEdges(runningOperation.runningEdges);
      if (shouldRestoreRedrawOverlayOnFailure) {
        selectionRef.current = {
          selectedNodeId: generationTargetNode.id,
          selectedNodeIds: [generationTargetNode.id],
          selectedEdgeIds: [],
        };
        setSelectedNodeId(generationTargetNode.id);
        setSelectedNodeIds([generationTargetNode.id]);
        setSelectedEdgeIds([]);
        setSelectedGroupId(null);
      }
      showNotice(runningOperation.noticeMessage || REDRAW_RUNNING_NOTICE_MESSAGE);

      try {
        const runningHistory = await historyService.createHistoryItem(runningOperation.runningHistoryItemPayload);
        primaryHistoryId = runningHistory.id;
        historyStartedAt = runningHistory.createdAt;
        clearHistoryListCache();
        if (activeModal === "history") void refreshHistory({ force: true });
      } catch {
        primaryHistoryId = null;
      }

      try {
        const { requestParams } = buildRedrawCommandRequestParams({
          sourceImageParams: imageParams,
          redrawMultiplier,
          model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model),
          providerId: imageParams.providerId,
          modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model),
        });
        const { operation: successOperation } = await executeRedrawCommand({
          activeCanvasId,
          getCurrentSnapshot: getCurrentCanvasSnapshot,
          sourceNode: generationTargetNode,
          sourceImageParams: imageParams,
          sourceImageUrl,
          resultBaseNode,
          edge: redrawEdge,
          historyParams,
          inputArtifactIds,
          runId,
          historyStartedAt,
          ...runOptions,
          maskDataUrl: input.maskDataUrl,
          ...requestParams,
          adapters: {
            modelImageAdapter: {
              kind: "model-image",
              canResolveModelImage: true,
              canResolvePixelLockSource: true,
              resolveModelImageUrl,
              resolvePixelLockSourceImageUrl,
            },
            apiAdapter: {
              kind: "redraw-api",
              canRequestRedraw: true,
            },
            resultAssetAdapter: {
              kind: "result-asset",
              canPrepareRemoteResultAsset: true,
              readImageDimensions,
              trackAssetObjectUrl,
            },
            successOperationBuilderAdapter: {
              kind: "success-operation-builder",
              canBuildSuccessOperation: true,
              addRedrawEdge: (redrawEdge, currentEdges) => addEdge(redrawEdge, currentEdges),
              ensureReferenceForRedrawEdge: ensureReferenceForEdge,
              createSnapshot: (snapshotNodes, snapshotEdges, selection) =>
                createCanvasSnapshotRef.current(snapshotNodes, snapshotEdges, selection),
              upsertNodeArtifact,
              upsertNodeHistoryEntry,
              updateNodeOutputArtifacts,
            },
          },
        });

        const { requests: successHistoryWriteRequests } = buildRedrawCommandSuccessHistoryWriteRequests({
          historyItemPayloads: successOperation.historyItemPayloads,
          primaryHistoryId,
        });
        await Promise.all(
          successHistoryWriteRequests.map(async (request) => {
            if (request.kind === "update") {
              return historyService.updateHistoryItem(request.historyId, request.patch);
            }

            return historyService.createHistoryItem(request.payload);
          })
        );
        clearHistoryListCache();
        if (activeModal === "history") void refreshHistory({ force: true });

        applyCanvasStateChange(successOperation.historyLabel, successOperation.afterSnapshot, generationBeforeSnapshot);
        showNotice(successOperation.noticeMessage || REDRAW_SUCCESS_NOTICE_MESSAGE);
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "局部重绘失败");
        const completedAt = new Date().toISOString();
        if (primaryHistoryId) {
          const { patch: failureHistoryPatch } = buildRedrawCommandFailureHistoryPatch({
            sourceNode: generationTargetNode,
            resultNodeId: resultBaseNode.id,
            historyParams,
          });
          void historyService
            .updateHistoryItem(primaryHistoryId, failureHistoryPatch)
            .finally(() => {
              clearHistoryListCache();
              if (activeModal === "history") void refreshHistory({ force: true });
            });
        }

        setNodes((current) => {
          const { patch: failurePatch } = buildRedrawCommandFailurePatch({
            nodes: current,
            resultNodeId: resultBaseNode.id,
            runId,
            startedAt,
            completedAt,
            inputArtifactIds,
            message,
            adapters: {
              failurePatchBuilderAdapter: {
                kind: "failure-patch-builder",
                canBuildFailurePatch: true,
                upsertNodeHistoryEntry,
              },
            },
          });
          const nextNodes = shouldRestoreRedrawOverlayOnFailure
            ? failurePatch.nodes.map((currentNode): WorkflowCanvasNode => {
                if (currentNode.id === generationTargetNode.id) {
                  return { ...currentNode, selected: true };
                }
                if (currentNode.id === resultBaseNode.id) {
                  return { ...currentNode, selected: false };
                }
                return currentNode;
              })
            : failurePatch.nodes;

          nodesRef.current = nextNodes;
          return nextNodes;
        });
        if (shouldRestoreRedrawOverlayOnFailure) {
          selectionRef.current = {
            selectedNodeId: generationTargetNode.id,
            selectedNodeIds: [generationTargetNode.id],
            selectedEdgeIds: [],
          };
          setSelectedNodeId(generationTargetNode.id);
          setSelectedNodeIds([generationTargetNode.id]);
          setSelectedEdgeIds([]);
          setSelectedGroupId(null);
          setActiveRedrawNodeId(generationTargetNode.id);
        }
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      activeCanvasId,
      activeModal,
      activeRedrawNodeId,
      applyCanvasStateChange,
      clearHistoryListCache,
      createCanvasSnapshotRef,
      edgesRef,
      getCurrentCanvasSnapshot,
      getImageModelConfigId,
      getImageModelId,
      nodesRef,
      normalizeWorkflowRunErrorMessage,
      readImageDimensions,
      refreshHistory,
      resolveModelImageUrl,
      resolvePixelLockSourceImageUrl,
      selectionRef,
      setActiveRedrawNodeId,
      setEdges,
      setSelectedEdgeIds,
      setSelectedGroupId,
      setSelectedNodeId,
      setSelectedNodeIds,
      setNodes,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
      updateNodeOutputArtifacts,
      upsertNodeArtifact,
      upsertNodeHistoryEntry,
    ]
  );

  return { runImageRedraw };
}
