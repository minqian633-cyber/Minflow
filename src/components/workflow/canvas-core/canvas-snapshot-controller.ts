import { cleanupCanvasAssetRefsAfterNodeDelete } from "../canvas-assets";
import { cleanupWorkflowCanvasGroups } from "../canvas-groups";
import {
  cloneCanvasSnapshot,
  commitCanvasHistoryAction,
  type CanvasHistoryState,
  type CanvasSelectionSnapshot,
  type CanvasSnapshot,
} from "../canvas-history";
import { createWorkflowCanvasSnapshotWithDefaults } from "../canvas-snapshot";
import type { WorkflowCanvasAssetRef, WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "../workflow-types";

export type WorkflowCanvasSnapshotState = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selection: CanvasSelectionSnapshot;
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
};

export type WorkflowCanvasSnapshotOverrides = Partial<Pick<WorkflowCanvasSnapshotState, "canvasGroups" | "canvasAssetRefs">>;

export type PreparedCanvasSnapshot = {
  snapshot: CanvasSnapshot;
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
};

export function createCanvasSnapshotFromState(
  state: WorkflowCanvasSnapshotState,
  overrides: WorkflowCanvasSnapshotOverrides = {}
): CanvasSnapshot {
  return createWorkflowCanvasSnapshotWithDefaults(
    state.nodes,
    state.edges,
    state.selection,
    {
      canvasGroups: state.canvasGroups,
      canvasAssetRefs: state.canvasAssetRefs,
    },
    overrides
  );
}

export function getCanvasGroupsForSnapshotNodes(groups: WorkflowCanvasGroup[], nodes: WorkflowCanvasNode[]) {
  return cleanupWorkflowCanvasGroups(groups, nodes.map((node) => node.id));
}

export function getCanvasAssetRefsForSnapshotNodes(refs: WorkflowCanvasAssetRef[], nodes: WorkflowCanvasNode[]) {
  return cleanupCanvasAssetRefsAfterNodeDelete(refs, nodes);
}

export function prepareCanvasSnapshotForApply(snapshot: CanvasSnapshot): PreparedCanvasSnapshot {
  const nextSnapshot = cloneCanvasSnapshot(snapshot);
  const canvasGroups = getCanvasGroupsForSnapshotNodes(nextSnapshot.canvasGroups, nextSnapshot.nodes);
  const canvasAssetRefs = getCanvasAssetRefsForSnapshotNodes(nextSnapshot.canvasAssetRefs, nextSnapshot.nodes);

  return {
    snapshot: nextSnapshot,
    canvasGroups,
    canvasAssetRefs,
  };
}

export function commitCanvasSnapshotHistory(
  state: CanvasHistoryState,
  label: string,
  before: CanvasSnapshot,
  after: CanvasSnapshot
): CanvasHistoryState {
  // Snapshots reaching this controller are already detached by the snapshot accessors.
  return commitCanvasHistoryAction(state, label, before, after, { cloneSnapshots: false });
}
