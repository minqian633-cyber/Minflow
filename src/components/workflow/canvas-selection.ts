import type { NodeChange } from "@xyflow/react";

import type { CanvasSelectionSnapshot } from "./canvas-history";
import type { WorkflowCanvasNode } from "./workflow-types";

export type CanvasSelectionIds = {
  nodeIds: string[];
  edgeIds: string[];
};

export function getPrimarySelectedNodeId(nodeIds: readonly string[]): string | null {
  return nodeIds[0] ?? null;
}

export function createCanvasSelectionSnapshot(nodeIds: string[], edgeIds: string[]): CanvasSelectionSnapshot {
  return {
    selectedNodeId: getPrimarySelectedNodeId(nodeIds),
    selectedNodeIds: nodeIds,
    selectedEdgeIds: edgeIds,
  };
}

export function getSelectedImageNodeIds(
  nodes: readonly WorkflowCanvasNode[],
  selectedNodeIds: readonly string[]
): string[] {
  const selectedNodeIdSet = new Set(selectedNodeIds);
  return nodes
    .filter((node) => selectedNodeIdSet.has(node.id) && node.data.kind === "image")
    .map((node) => node.id);
}

export function getPrimarySelectedImageNode(
  nodes: readonly WorkflowCanvasNode[],
  selectedNodeId: string | null,
  selectedNodeIds: readonly string[]
): WorkflowCanvasNode | null {
  const preferredIds = [selectedNodeId, ...selectedNodeIds].filter((id): id is string => Boolean(id));
  return (
    preferredIds
      .map((id) => nodes.find((node) => node.id === id))
      .find((node): node is WorkflowCanvasNode => Boolean(node && node.data.kind === "image")) ?? null
  );
}

export function shouldPreserveSelectionForActiveEditMode(
  activeNodeId: string | null,
  changes: readonly NodeChange<WorkflowCanvasNode>[]
): activeNodeId is string {
  return (
    Boolean(activeNodeId) &&
    !changes.some((change) => change.type === "select" && change.selected && change.id !== activeNodeId)
  );
}

export function shouldRestoreActiveEditSelectionOnEmptySelection(
  activeNodeId: string | null,
  selectedNodeIds: readonly string[],
  selectedEdgeIds: readonly string[]
): activeNodeId is string {
  return Boolean(activeNodeId) && selectedNodeIds.length === 0 && selectedEdgeIds.length === 0;
}

export function shouldPreserveActiveEditSelectionOnPaneClick(activeNodeId: string | null): activeNodeId is string {
  return Boolean(activeNodeId);
}

export function getActiveEditPaneSelection(activeNodeId: string): CanvasSelectionIds {
  return {
    nodeIds: [activeNodeId],
    edgeIds: [],
  };
}

export function shouldClearAgentImageReferencesOnPaneClick(agentReferencesPinned: boolean): boolean {
  return !agentReferencesPinned;
}

export function shouldOpenAddMenuForPaneClick(detail: number): boolean {
  return detail === 2;
}

export function shouldClearRedrawModeOnPaneClick(activeNodeId: string | null): boolean {
  return !shouldPreserveActiveEditSelectionOnPaneClick(activeNodeId);
}
