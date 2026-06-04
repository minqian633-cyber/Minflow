import { createCanvasSnapshot, type CanvasSelectionSnapshot, type CanvasSnapshot } from "./canvas-history";
import type { WorkflowCanvasAssetRef, WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "./workflow-types";

export type WorkflowCanvasSnapshotDefaults = {
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
};

export type WorkflowCanvasSnapshotOverrides = Partial<WorkflowCanvasSnapshotDefaults>;

export function createWorkflowCanvasSnapshotWithDefaults(
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  defaults: WorkflowCanvasSnapshotDefaults,
  overrides: WorkflowCanvasSnapshotOverrides = {}
): CanvasSnapshot {
  return createCanvasSnapshot(
    nodes,
    edges,
    selection,
    overrides.canvasGroups ?? defaults.canvasGroups,
    overrides.canvasAssetRefs ?? defaults.canvasAssetRefs
  );
}
