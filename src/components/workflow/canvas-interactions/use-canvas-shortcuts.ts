import { useEffect, type MutableRefObject } from "react";
import {
  getCanvasHistoryKeyboardIntent,
  isCanvasEditableEventTarget,
  type CanvasSelectionSnapshot,
  type CanvasSnapshot,
} from "../canvas-history";
import {
  getCanvasAssetRefsForSnapshotNodes,
  getCanvasGroupsForSnapshotNodes,
} from "../canvas-core/canvas-snapshot-controller";
import { removeReferenceForEdge, syncTextModeWithReferences } from "../workflow-reference-sync";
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

type UseCanvasShortcutsOptions = {
  disabled?: boolean;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  selectionRef: MutableRefObject<CanvasSelectionSnapshot>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  undoCanvasAction: () => void;
  redoCanvasAction: () => void;
  focusImageNodeOnCanvas: (node: WorkflowCanvasNode) => void;
  clearImageFocusUi: () => void;
  clearDeletedSelectionUi: () => void;
  showNotice: (message: string) => void;
};

export function useCanvasShortcuts({
  disabled = false,
  selectedNodeIds,
  selectedEdgeIds,
  nodesRef,
  selectionRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  undoCanvasAction,
  redoCanvasAction,
  focusImageNodeOnCanvas,
  clearImageFocusUi,
  clearDeletedSelectionUi,
  showNotice,
}: UseCanvasShortcutsOptions) {
  const selectedNodeCount = selectedNodeIds.length;
  const selectedEdgeCount = selectedEdgeIds.length;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (disabled) return;

      const historyIntent = getCanvasHistoryKeyboardIntent(event);
      if (historyIntent) {
        event.preventDefault();
        if (historyIntent === "undo") {
          undoCanvasAction();
        } else {
          redoCanvasAction();
        }
        return;
      }

      const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
      const isImageFocusShortcut = key === "z" && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (isImageFocusShortcut) {
        if (isCanvasEditableEventTarget(event.target)) return;
        const selection = selectionRef.current;
        const preferredNodeIds = Array.from(
          new Set([selection.selectedNodeId, ...selection.selectedNodeIds].filter((nodeId): nodeId is string => Boolean(nodeId)))
        );
        const targetNode = preferredNodeIds
          .map((nodeId) => nodesRef.current.find((node) => node.id === nodeId))
          .find((node): node is WorkflowCanvasNode => Boolean(node && node.data.kind === "image"));

        if (!targetNode) return;
        event.preventDefault();
        clearImageFocusUi();
        focusImageNodeOnCanvas(targetNode);
        return;
      }

      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (isCanvasEditableEventTarget(event.target)) return;
      if (selectedNodeCount === 0 && selectedEdgeCount === 0) return;

      event.preventDefault();
      const before = getCurrentCanvasSnapshot();
      const nodeIds = new Set(before.selection.selectedNodeIds);
      const edgeIds = new Set(before.selection.selectedEdgeIds);
      const remainingEdges = before.edges.filter(
        (edge) => !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)
      );
      const removedEdges = before.edges.filter((edge) => !remainingEdges.some((remainingEdge) => remainingEdge.id === edge.id));

      const nextNodes = removedEdges
        .reduce((nodesAfterEdgeRemoval, removedEdge) => removeReferenceForEdge(nodesAfterEdgeRemoval, removedEdge, remainingEdges), before.nodes)
        .filter((node) => !nodeIds.has(node.id))
        .map((node) => {
          const references = node.data.references ?? [];
          const nextReferences = references.filter((reference) => !nodeIds.has(reference.sourceNodeId));
          return nextReferences.length === references.length ? node : syncTextModeWithReferences(node, nextReferences);
        });
      const nextGroups = getCanvasGroupsForSnapshotNodes(before.canvasGroups, nextNodes);
      const nextAssetRefs = getCanvasAssetRefsForSnapshotNodes(before.canvasAssetRefs, nextNodes);

      applyCanvasStateChange(
        nodeIds.size > 0 ? "删除节点" : "删除连线",
        createCanvasSnapshotRef.current(nextNodes, remainingEdges, {
          selectedNodeId: null,
          selectedNodeIds: [],
          selectedEdgeIds: [],
        }, nextGroups, nextAssetRefs),
        before
      );
      clearDeletedSelectionUi();
      showNotice(nodeIds.size > 0 ? "已删除节点，并同步断开相关引用。" : "已删除选中连线，并同步断开引用。");
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    applyCanvasStateChange,
    clearDeletedSelectionUi,
    clearImageFocusUi,
    createCanvasSnapshotRef,
    disabled,
    focusImageNodeOnCanvas,
    getCurrentCanvasSnapshot,
    nodesRef,
    redoCanvasAction,
    selectedEdgeCount,
    selectedNodeCount,
    selectionRef,
    showNotice,
    undoCanvasAction,
  ]);
}
