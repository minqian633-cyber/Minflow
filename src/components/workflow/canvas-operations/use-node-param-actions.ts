import { useCallback, type MutableRefObject } from "react";
import type { CanvasSnapshot } from "../canvas-history";
import {
  IMAGE_PROMPT_BOX_MIN_HEIGHT,
  clampImagePromptBoxHeight,
  shouldTrackNodeParamsHistory,
} from "../canvas-core/workflow-node-param-helpers";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams, WorkflowNodeParams } from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSnapshot["selection"]
) => CanvasSnapshot;

type UseNodeParamActionsOptions = {
  selectedNodeId: string | null;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
};

export function useNodeParamActions({
  selectedNodeId,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasSnapshot,
  applyCanvasStateChange,
}: UseNodeParamActionsOptions) {
  const updateSelectedNodeParams = useCallback(
    (params: Partial<WorkflowNodeParams>) => {
      if (!selectedNodeId) return;

      const before = getCurrentCanvasSnapshot();
      const nextNodes = before.nodes.map((node): WorkflowCanvasNode =>
        node.id === selectedNodeId
          ? {
              ...node,
              data: {
                ...node.data,
                status: "ready",
                params: {
                  ...node.data.params,
                  ...params,
                },
              },
            }
          : node
      );
      const after = createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection);

      if (shouldTrackNodeParamsHistory(params)) {
        applyCanvasStateChange("修改节点配置", after, before);
        return;
      }

      applyCanvasSnapshot(after);
    },
    [applyCanvasSnapshot, applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, selectedNodeId]
  );

  const updateSelectedImagePromptBoxHeight = useCallback(
    (height: number) => {
      if (!selectedNodeId) return;

      const nextHeight = clampImagePromptBoxHeight(height);
      const before = getCurrentCanvasSnapshot();
      let changed = false;
      const nextNodes = before.nodes.map((node): WorkflowCanvasNode => {
        if (node.id !== selectedNodeId || node.data.kind !== "image") return node;

        const imageParams = node.data.params as WorkflowImageParams;
        if (Math.abs((imageParams.promptBoxHeight ?? IMAGE_PROMPT_BOX_MIN_HEIGHT) - nextHeight) < 1) {
          return node;
        }

        changed = true;
        return {
          ...node,
          data: {
            ...node.data,
            params: {
              ...imageParams,
              promptBoxHeight: nextHeight,
            },
          },
        };
      });

      if (!changed) return;
      applyCanvasSnapshot(createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection));
    },
    [applyCanvasSnapshot, createCanvasSnapshotRef, getCurrentCanvasSnapshot, selectedNodeId]
  );

  return {
    updateSelectedNodeParams,
    updateSelectedImagePromptBoxHeight,
  };
}
