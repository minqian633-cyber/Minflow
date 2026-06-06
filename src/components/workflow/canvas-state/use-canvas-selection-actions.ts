import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { CanvasSelectionSnapshot } from "../canvas-history";
import { createCanvasSelectionSnapshot } from "../canvas-selection";
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";

type UseCanvasSelectionActionsOptions = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  edgesRef: MutableRefObject<WorkflowCanvasEdge[]>;
  selectionRef: MutableRefObject<CanvasSelectionSnapshot>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedEdgeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  setEdges: Dispatch<SetStateAction<WorkflowCanvasEdge[]>>;
};

export function useCanvasSelectionActions({
  nodesRef,
  edgesRef,
  selectionRef,
  setSelectedNodeIds,
  setSelectedEdgeIds,
  setSelectedNodeId,
  setSelectedGroupId,
  setNodes,
  setEdges,
}: UseCanvasSelectionActionsOptions) {
  const applyCanvasSelectionState = useCallback(
    (nodeIds: string[], edgeIds: string[]) => {
      const selectedNodeIdSet = new Set(nodeIds);
      const selectedEdgeIdSet = new Set(edgeIds);
      const nextSelection = createCanvasSelectionSnapshot(nodeIds, edgeIds);

      selectionRef.current = nextSelection;
      setSelectedNodeIds(nodeIds);
      setSelectedEdgeIds(edgeIds);
      setSelectedNodeId(nextSelection.selectedNodeId);
      setSelectedGroupId(null);

      setNodes((current) => {
        let changed = false;
        const nextNodes = current.map((node) => {
          const selected = selectedNodeIdSet.has(node.id);
          if (node.selected === selected) return node;
          changed = true;
          return { ...node, selected };
        });

        if (changed) nodesRef.current = nextNodes;
        return changed ? nextNodes : current;
      });

      setEdges((current) => {
        let changed = false;
        const nextEdges = current.map((edge) => {
          const selected = selectedEdgeIdSet.has(edge.id);
          if (edge.selected === selected) return edge;
          changed = true;
          return { ...edge, selected };
        });

        if (changed) edgesRef.current = nextEdges;
        return changed ? nextEdges : current;
      });
    },
    [
      edgesRef,
      nodesRef,
      selectionRef,
      setEdges,
      setNodes,
      setSelectedEdgeIds,
      setSelectedGroupId,
      setSelectedNodeId,
      setSelectedNodeIds,
    ]
  );

  return { applyCanvasSelectionState };
}
