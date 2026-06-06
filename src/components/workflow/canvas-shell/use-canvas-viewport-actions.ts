"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { ReactFlowInstance } from "@xyflow/react";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowDocument } from "../workflow-types";

type CanvasPoint = { x: number; y: number };
type CanvasCenterOptions = { zoom: number; duration: number };
type CanvasViewportOptions = { duration: number };

type UseCanvasViewportActionsParams<TPreview> = {
  reactFlow: ReactFlowInstance<WorkflowCanvasNode, WorkflowCanvasEdge>;
  setNodeImagePreview: Dispatch<SetStateAction<TPreview | null>>;
};

export function useCanvasViewportActions<TPreview>({
  reactFlow,
  setNodeImagePreview,
}: UseCanvasViewportActionsParams<TPreview>) {
  const getWorkflowDocumentViewport = useCallback(() => reactFlow.toObject().viewport, [reactFlow]);

  const setCanvasViewport = useCallback(
    (viewport: WorkflowDocument["viewport"], options: CanvasViewportOptions) => reactFlow.setViewport(viewport, options),
    [reactFlow]
  );

  const restoreCanvasViewport = useCallback(
    (viewport: WorkflowDocument["viewport"]) => reactFlow.setViewport(viewport, { duration: 0 }),
    [reactFlow]
  );

  const setCanvasCenter = useCallback(
    (x: number, y: number, options: CanvasCenterOptions) => reactFlow.setCenter(x, y, options),
    [reactFlow]
  );

  const screenToFlowPosition = useCallback((point: CanvasPoint) => reactFlow.screenToFlowPosition(point), [reactFlow]);

  const getCanvasZoom = useCallback(() => reactFlow.getZoom(), [reactFlow]);

  const closeNodeImagePreview = useCallback(() => {
    setNodeImagePreview(null);
  }, [setNodeImagePreview]);

  return {
    closeNodeImagePreview,
    getCanvasZoom,
    getWorkflowDocumentViewport,
    restoreCanvasViewport,
    screenToFlowPosition,
    setCanvasCenter,
    setCanvasViewport,
  };
}
