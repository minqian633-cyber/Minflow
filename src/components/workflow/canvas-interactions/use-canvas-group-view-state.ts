"use client";

import { useMemo } from "react";
import type { NodeSnapInput } from "../node-snapping";
import type { WorkflowCanvasGroup, WorkflowCanvasNode } from "../workflow-types";
import { getCanvasGroupViewState } from "./canvas-group-view-helpers";

type GetNodeSnapInput = (node: WorkflowCanvasNode) => NodeSnapInput;

type UseCanvasGroupViewStateParams = {
  canvasGroups: WorkflowCanvasGroup[];
  nodes: WorkflowCanvasNode[];
  selectedGroupId: string | null;
  selectedNodeIds: string[];
  getNodeSnapInput: GetNodeSnapInput;
};

export function useCanvasGroupViewState({
  canvasGroups,
  nodes,
  selectedGroupId,
  selectedNodeIds,
  getNodeSnapInput,
}: UseCanvasGroupViewStateParams) {
  return useMemo(
    () =>
      getCanvasGroupViewState({
        canvasGroups,
        nodes,
        selectedNodeIds,
        selectedGroupId,
        getNodeSnapInput,
      }),
    [canvasGroups, getNodeSnapInput, nodes, selectedGroupId, selectedNodeIds]
  );
}
