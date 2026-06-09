import type { CanvasGroupBounds } from "../canvas-groups";
import type { NodeSnapInput } from "../node-snapping";
import type { WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "../workflow-types";
import { getGroupBounds, getSelectedNodesBounds } from "./use-canvas-group-actions";

type GetNodeSnapInput = (node: WorkflowCanvasNode) => NodeSnapInput;

export type CanvasGroupView = {
  group: WorkflowCanvasGroup;
  bounds: CanvasGroupBounds;
};

export function getCanvasGroupViewState({
  canvasGroups,
  nodes,
  selectedNodeIds,
  selectedGroupId,
  getNodeSnapInput,
}: {
  canvasGroups: WorkflowCanvasGroup[];
  nodes: WorkflowCanvasNode[];
  selectedNodeIds: string[];
  selectedGroupId: string | null;
  getNodeSnapInput: GetNodeSnapInput;
}) {
  const selectedNodesBounds =
    selectedNodeIds.length >= 2 && !selectedGroupId ? getSelectedNodesBounds(nodes, selectedNodeIds, getNodeSnapInput) : null;
  const groupViews: CanvasGroupView[] = canvasGroups.flatMap((group) => {
    const bounds = getGroupBounds(group, nodes, getNodeSnapInput);
    return bounds ? [{ group, bounds }] : [];
  });
  const selectedGroup = canvasGroups.find((group) => group.id === selectedGroupId) ?? null;
  const selectedGroupBounds = selectedGroup ? getGroupBounds(selectedGroup, nodes, getNodeSnapInput) : null;

  return {
    selectedNodesBounds,
    groupViews,
    selectedGroup,
    selectedGroupBounds,
  };
}

export function getHiddenCanvasGroupNodeIds(canvasGroups: readonly WorkflowCanvasGroup[]) {
  const hiddenNodeIds = new Set<string>();

  for (const group of canvasGroups) {
    if (!group.hidden) continue;
    group.nodeIds.forEach((nodeId) => hiddenNodeIds.add(nodeId));
  }

  return hiddenNodeIds;
}

export function getRenderableCanvasNodesForGroups(
  nodes: WorkflowCanvasNode[],
  hiddenNodeIds: ReadonlySet<string>
): WorkflowCanvasNode[] {
  if (hiddenNodeIds.size === 0) return nodes;
  return nodes.filter((node) => !hiddenNodeIds.has(node.id));
}

export function getRenderableCanvasEdgesForGroups(
  edges: WorkflowCanvasEdge[],
  hiddenNodeIds: ReadonlySet<string>
): WorkflowCanvasEdge[] {
  if (hiddenNodeIds.size === 0) return edges;
  return edges.filter((edge) => !hiddenNodeIds.has(edge.source) && !hiddenNodeIds.has(edge.target));
}
