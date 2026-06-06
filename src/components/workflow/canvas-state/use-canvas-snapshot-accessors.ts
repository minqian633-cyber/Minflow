"use client";

import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import {
  createCanvasSnapshotFromState,
  prepareCanvasSnapshotForApply,
} from "../canvas-core/canvas-snapshot-controller";
import type { WorkflowCanvasAssetRef, WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  groups?: WorkflowCanvasGroup[],
  refs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseCanvasSnapshotAccessorsParams = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  edgesRef: MutableRefObject<WorkflowCanvasEdge[]>;
  canvasGroupsRef: MutableRefObject<WorkflowCanvasGroup[]>;
  canvasAssetRefsRef: MutableRefObject<WorkflowCanvasAssetRef[]>;
  selectionRef: MutableRefObject<CanvasSelectionSnapshot>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  setEdges: Dispatch<SetStateAction<WorkflowCanvasEdge[]>>;
  setCanvasGroups: Dispatch<SetStateAction<WorkflowCanvasGroup[]>>;
  setCanvasAssetRefs: Dispatch<SetStateAction<WorkflowCanvasAssetRef[]>>;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedEdgeIds: Dispatch<SetStateAction<string[]>>;
};

export function useCanvasSnapshotAccessors({
  nodesRef,
  edgesRef,
  canvasGroupsRef,
  canvasAssetRefsRef,
  selectionRef,
  setNodes,
  setEdges,
  setCanvasGroups,
  setCanvasAssetRefs,
  setSelectedGroupId,
  setSelectedNodeId,
  setSelectedNodeIds,
  setSelectedEdgeIds,
}: UseCanvasSnapshotAccessorsParams) {
  const createCanvasSnapshotRef = useRef<CreateCanvasSnapshot>(
    (
      snapshotNodes: WorkflowCanvasNode[],
      snapshotEdges: WorkflowCanvasEdge[],
      selection: CanvasSelectionSnapshot,
      snapshotGroups?: WorkflowCanvasGroup[],
      snapshotAssetRefs?: WorkflowCanvasAssetRef[]
    ) =>
      createCanvasSnapshotFromState(
        {
          nodes: snapshotNodes,
          edges: snapshotEdges,
          selection,
          canvasGroups: canvasGroupsRef.current,
          canvasAssetRefs: canvasAssetRefsRef.current,
        },
        {
          canvasGroups: snapshotGroups,
          canvasAssetRefs: snapshotAssetRefs,
        }
      )
  );

  const getCurrentCanvasSnapshot = useCallback(
    () =>
      createCanvasSnapshotRef.current(
        nodesRef.current,
        edgesRef.current,
        selectionRef.current,
        canvasGroupsRef.current,
        canvasAssetRefsRef.current
      ),
    [canvasAssetRefsRef, canvasGroupsRef, edgesRef, nodesRef, selectionRef]
  );

  const applyCanvasSnapshot = useCallback(
    (snapshot: CanvasSnapshot) => {
      const {
        snapshot: nextSnapshot,
        canvasGroups: nextGroups,
        canvasAssetRefs: nextAssetRefs,
      } = prepareCanvasSnapshotForApply(snapshot);
      nodesRef.current = nextSnapshot.nodes;
      edgesRef.current = nextSnapshot.edges;
      canvasGroupsRef.current = nextGroups;
      canvasAssetRefsRef.current = nextAssetRefs;
      selectionRef.current = nextSnapshot.selection;
      setNodes(nextSnapshot.nodes);
      setEdges(nextSnapshot.edges);
      setCanvasGroups(nextGroups);
      setCanvasAssetRefs(nextAssetRefs);
      setSelectedGroupId((current) => (current && nextGroups.some((group) => group.id === current) ? current : null));
      setSelectedNodeId(nextSnapshot.selection.selectedNodeId);
      setSelectedNodeIds(nextSnapshot.selection.selectedNodeIds);
      setSelectedEdgeIds(nextSnapshot.selection.selectedEdgeIds);
    },
    [
      canvasAssetRefsRef,
      canvasGroupsRef,
      edgesRef,
      nodesRef,
      selectionRef,
      setCanvasAssetRefs,
      setCanvasGroups,
      setEdges,
      setNodes,
      setSelectedEdgeIds,
      setSelectedGroupId,
      setSelectedNodeId,
      setSelectedNodeIds,
    ]
  );

  return {
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasSnapshot,
  };
}
