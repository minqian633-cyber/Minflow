import { useCallback, type Dispatch, type MouseEvent as ReactMouseEvent, type MutableRefObject, type SetStateAction } from "react";
import { applyEdgeChanges, type EdgeChange } from "@xyflow/react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { removeReferenceForEdge, reorderWorkflowNodeReferences, syncTextModeWithReferences } from "../workflow-reference-sync";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
} from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type SelectableChange = {
  type: string;
};

type UseEdgeMutationsOptions = {
  selectedNodeId: string | null;
  edgesRef: MutableRefObject<WorkflowCanvasEdge[]>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  setEdges: Dispatch<SetStateAction<WorkflowCanvasEdge[]>>;
  shouldIgnoreSelectionOnlyChanges: (changes: readonly SelectableChange[]) => boolean;
  showNotice: (message: string) => void;
};

export function useEdgeMutations({
  selectedNodeId,
  edgesRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  setEdges,
  shouldIgnoreSelectionOnlyChanges,
  showNotice,
}: UseEdgeMutationsOptions) {
  const onEdgesChange = useCallback(
    (changes: EdgeChange<WorkflowCanvasEdge>[]) => {
      if (shouldIgnoreSelectionOnlyChanges(changes)) return;

      const before = getCurrentCanvasSnapshot();
      const nextEdges = applyEdgeChanges(changes, before.edges);
      const removedEdges = before.edges.filter(
        (edge) => !nextEdges.some((nextEdge) => nextEdge.id === edge.id)
      );
      const hasStructuralChange = changes.some((change) => change.type !== "select");

      if (!hasStructuralChange) {
        edgesRef.current = nextEdges;
        setEdges(nextEdges);
        return;
      }

      let nextNodes = before.nodes;
      for (const removedEdge of removedEdges) {
        nextNodes = removeReferenceForEdge(nextNodes, removedEdge, nextEdges);
      }

      applyCanvasStateChange(
        removedEdges.length > 0 ? "删除连线" : "修改连线",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: before.selection.selectedNodeId,
          selectedNodeIds: before.selection.selectedNodeIds,
          selectedEdgeIds: before.selection.selectedEdgeIds.filter((edgeId) => nextEdges.some((edge) => edge.id === edgeId)),
        }),
        before
      );
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, edgesRef, getCurrentCanvasSnapshot, setEdges, shouldIgnoreSelectionOnlyChanges]
  );

  const deleteEdgeById = useCallback(
    (edgeId: string) => {
      const before = getCurrentCanvasSnapshot();
      const edgeToDelete = before.edges.find((edge) => edge.id === edgeId);
      if (!edgeToDelete) return;

      const nextEdges = before.edges.filter((edge) => edge.id !== edgeId);
      const nextNodes = removeReferenceForEdge(before.nodes, edgeToDelete, nextEdges);
      applyCanvasStateChange(
        "删除连线",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: before.selection.selectedNodeId,
          selectedNodeIds: before.selection.selectedNodeIds,
          selectedEdgeIds: before.selection.selectedEdgeIds.filter((id) => id !== edgeId),
        }),
        before
      );
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot]
  );

  const removeSelectedNodeReference = useCallback(
    (sourceNodeId: string) => {
      if (!selectedNodeId) return;

      const before = getCurrentCanvasSnapshot();
      const targetNode = before.nodes.find((node) => node.id === selectedNodeId);
      if (!targetNode) return;

      const references = targetNode.data.references ?? [];
      if (!references.some((reference) => reference.sourceNodeId === sourceNodeId)) return;

      const nextEdges = before.edges.filter((edge) => !(edge.source === sourceNodeId && edge.target === targetNode.id));
      const nextEdgeIds = new Set(nextEdges.map((edge) => edge.id));
      const nextNodes = before.nodes.map((node) => {
        if (node.id !== targetNode.id) return node;

        const nextReferences = (node.data.references ?? []).filter((reference) => reference.sourceNodeId !== sourceNodeId);
        return syncTextModeWithReferences(node, nextReferences);
      });

      applyCanvasStateChange(
        "移除上游引用",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: before.selection.selectedNodeId,
          selectedNodeIds: before.selection.selectedNodeIds,
          selectedEdgeIds: before.selection.selectedEdgeIds.filter((id) => nextEdgeIds.has(id)),
        }),
        before
      );
      showNotice("已移除上游引用。");
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, selectedNodeId, showNotice]
  );

  const reorderSelectedNodeReferences = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!selectedNodeId) return;

      const before = getCurrentCanvasSnapshot();
      const targetNode = before.nodes.find((node) => node.id === selectedNodeId);
      if (!targetNode || targetNode.data.kind !== "image") return;

      const references = targetNode.data.references ?? [];
      const nextReferences = reorderWorkflowNodeReferences(references, fromIndex, toIndex);
      if (nextReferences === references) return;

      const nextNodes = before.nodes.map((node) =>
        node.id === targetNode.id ? syncTextModeWithReferences(node, nextReferences) : node
      );

      applyCanvasStateChange(
        "调整参考图顺序",
        createCanvasSnapshotRef.current(nextNodes, before.edges, {
          selectedNodeId: before.selection.selectedNodeId,
          selectedNodeIds: before.selection.selectedNodeIds,
          selectedEdgeIds: before.selection.selectedEdgeIds,
        }),
        before
      );
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, selectedNodeId]
  );

  const onEdgeDoubleClick = useCallback(
    (event: ReactMouseEvent, edge: WorkflowCanvasEdge) => {
      event.preventDefault();
      event.stopPropagation();
      deleteEdgeById(edge.id);
      showNotice("已断开连线。");
    },
    [deleteEdgeById, showNotice]
  );

  return {
    onEdgesChange,
    onEdgeDoubleClick,
    removeSelectedNodeReference,
    reorderSelectedNodeReferences,
  };
}
