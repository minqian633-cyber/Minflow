import { useCallback, type MutableRefObject } from "react";
import { addEdge } from "@xyflow/react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { createSafeErrorDiagnostic } from "../canvas-operation-notices";
import { historyService } from "../asset-history-service";
import {
  buildControlMapResultOperation,
  type ControlMapStoredResult,
} from "../control-map/control-map-result-operation";
import { createWorkflowNode } from "../workflow-data";
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowControlMapProcessor,
  WorkflowModal,
} from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot
) => CanvasSnapshot;

export type CommitControlMapResultInput = {
  controlMapNodeId: string;
  processor: WorkflowControlMapProcessor;
  result: ControlMapStoredResult;
  generatedAt: number;
  runId: string;
  startedAt: string;
  completedAt: string;
  beforeRunControlMapNode?: WorkflowCanvasNode;
};

type UseControlMapResultCommitOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearHistoryListCache: () => void;
  refreshHistory: (options?: { force?: boolean; append?: boolean }) => Promise<void>;
  showNotice: (message: string) => void;
  trackAssetObjectUrl: (url: string) => string;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
};

export function useControlMapResultCommit({
  activeCanvasId,
  activeModal,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearHistoryListCache,
  refreshHistory,
  showNotice,
  trackAssetObjectUrl,
  normalizeWorkflowRunErrorMessage,
}: UseControlMapResultCommitOptions) {
  const commitControlMapResult = useCallback(
    async (input: CommitControlMapResultInput) => {
      try {
        const currentBefore = getCurrentCanvasSnapshot();
        const beforeRunNode = input.beforeRunControlMapNode;
        const before = beforeRunNode?.data.kind === "control-map"
          ? {
              ...currentBefore,
              nodes: currentBefore.nodes.map((node) =>
                node.id === input.controlMapNodeId && node.data.kind === "control-map"
                  ? {
                      ...node,
                      data: {
                        ...node.data,
                        status: beforeRunNode.data.status,
                        runningStartedAt: beforeRunNode.data.runningStartedAt,
                        canCancelGeneration: beforeRunNode.data.canCancelGeneration,
                        params: beforeRunNode.data.params,
                        error: beforeRunNode.data.error,
                      },
                    }
                  : node
              ),
            }
          : currentBefore;
        const controlMapNode = before.nodes.find((node) => node.id === input.controlMapNodeId);
        if (!controlMapNode || controlMapNode.data.kind !== "control-map") {
          throw new Error("没有找到要运行的 ControlNet 节点。");
        }

        const sourceImageNodeId = controlMapNode.data.references.find(
          (reference) => reference.sourceNodeKind === "image"
        )?.sourceNodeId;
        const sourceImageNode = before.nodes.find((node) => node.id === sourceImageNodeId);
        if (!sourceImageNode || sourceImageNode.data.kind !== "image") {
          throw new Error("请先连接一张图片，再生成控制图。");
        }

        const trackedDisplayUrl = trackAssetObjectUrl(input.result.displayUrl);
        const operation = buildControlMapResultOperation({
          activeCanvasId,
          beforeSnapshot: before,
          controlMapNode,
          sourceImageNode,
          processor: input.processor,
          result: {
            ...input.result,
            displayUrl: trackedDisplayUrl,
          },
          generatedAt: input.generatedAt,
          runId: input.runId,
          startedAt: input.startedAt,
          completedAt: input.completedAt,
          createImageNode: (position, index) => createWorkflowNode("image", position, index),
          addResultEdge: (resultEdge, currentEdges) => addEdge(resultEdge, currentEdges),
          createSnapshot: (nodes, edges, selection) =>
            createCanvasSnapshotRef.current(nodes, edges, selection),
        });

        applyCanvasStateChange("生成控制图", operation.afterSnapshot, before);
        showNotice(operation.noticeMessage);

        void historyService
          .createHistoryItem(operation.historyItemPayload)
          .catch((error) => {
            console.warn("[workflow-canvas] failed to create control-map history item", {
              nodeId: operation.resultNode.id,
              runId: input.runId,
              ...createSafeErrorDiagnostic(error),
            });
            showNotice("控制图已生成，但历史记录写入失败。");
          })
          .finally(() => {
            clearHistoryListCache();
            if (activeModal === "history") void refreshHistory({ force: true });
          });

        return operation;
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "控制图结果提交失败");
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
      trackAssetObjectUrl,
    ]
  );

  return { commitControlMapResult };
}
