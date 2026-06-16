"use client";

import { useMemo } from "react";
import type { ImageContextMenuState } from "../canvas-interactions/use-image-context-menu-actions";
import type { WorkflowCanvasNode } from "../workflow-types";

type UseCanvasNodeViewStateParams = {
  imageContextMenu: ImageContextMenuState | null;
  nodes: WorkflowCanvasNode[];
  selectedNodeId: string | null;
  selectedNodeLookupPaused?: boolean;
};

export function useCanvasNodeViewState({
  imageContextMenu,
  nodes,
  selectedNodeId,
  selectedNodeLookupPaused = false,
}: UseCanvasNodeViewStateParams) {
  const selectedNode = useMemo(
    () => (selectedNodeLookupPaused ? null : nodes.find((node) => node.id === selectedNodeId) ?? null),
    [nodes, selectedNodeId, selectedNodeLookupPaused]
  );

  const imageContextMenuNode = useMemo(() => {
    if (!imageContextMenu) return null;
    const node = nodes.find((currentNode) => currentNode.id === imageContextMenu.nodeId);
    return node?.data.kind === "image" ? node : null;
  }, [imageContextMenu, nodes]);

  return { imageContextMenuNode, selectedNode };
}
