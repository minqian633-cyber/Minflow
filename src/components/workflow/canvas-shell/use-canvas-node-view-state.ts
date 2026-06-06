"use client";

import { useMemo } from "react";
import type { ImageContextMenuState } from "../canvas-interactions/use-image-context-menu-actions";
import type { WorkflowCanvasNode } from "../workflow-types";

type UseCanvasNodeViewStateParams = {
  imageContextMenu: ImageContextMenuState | null;
  nodes: WorkflowCanvasNode[];
  selectedNodeId: string | null;
};

export function useCanvasNodeViewState({
  imageContextMenu,
  nodes,
  selectedNodeId,
}: UseCanvasNodeViewStateParams) {
  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const imageContextMenuNode = useMemo(() => {
    if (!imageContextMenu) return null;
    const node = nodes.find((currentNode) => currentNode.id === imageContextMenu.nodeId);
    return node?.data.kind === "image" ? node : null;
  }, [imageContextMenu, nodes]);

  return { imageContextMenuNode, selectedNode };
}
