"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  applyWorkflowImageStableSourceToNode,
  ensureWorkflowImageStableSourceUrl,
} from "../workflow-image-source";
import type { WorkflowCanvasNode } from "../workflow-types";

type UseWorkflowImageSourceStabilizerParams = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
};

export function useWorkflowImageSourceStabilizer({
  nodesRef,
  setNodes,
}: UseWorkflowImageSourceStabilizerParams) {
  return useCallback(
    async (node: WorkflowCanvasNode) => {
      const stableSource = await ensureWorkflowImageStableSourceUrl(node);
      if (!stableSource.changed) return stableSource;

      const nextNodes = nodesRef.current.map((currentNode) =>
        currentNode.id === node.id ? applyWorkflowImageStableSourceToNode(currentNode, stableSource) : currentNode
      );
      nodesRef.current = nextNodes;
      setNodes(nextNodes);
      return stableSource;
    },
    [nodesRef, setNodes]
  );
}
