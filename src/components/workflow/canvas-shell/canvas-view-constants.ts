import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";

export type WorkflowTheme = "dark" | "light";

export const CANVAS_MIN_ZOOM = 0.05;
export const CANVAS_MAX_ZOOM = 1.8;
export const CANVAS_ZOOM_CONTROL_BASE = 100;
export const CANVAS_ZOOM_CONTROL_MIN = Math.round(CANVAS_MIN_ZOOM * CANVAS_ZOOM_CONTROL_BASE);
export const CANVAS_ZOOM_CONTROL_MAX = Math.round(CANVAS_MAX_ZOOM * CANVAS_ZOOM_CONTROL_BASE);
export const CANVAS_IMAGE_FOCUS_ZOOM = 1.15;
export const CANVAS_IMAGE_FOCUS_DURATION_MS = 320;
export const DEFAULT_CANVAS_VIEWPORT = { x: 0, y: 0, zoom: 1 };

export function clampCanvasZoom(zoom: number) {
  return Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, zoom));
}

export function zoomToControlValue(zoom: number) {
  return Math.round(clampCanvasZoom(zoom) * CANVAS_ZOOM_CONTROL_BASE);
}

export function getCanvasMinimapNodeColor(theme: WorkflowTheme, node: WorkflowCanvasNode) {
  if (node.data.kind === "control-map") {
    return theme === "light" ? "#5bbfa8" : "#367f70";
  }

  if (node.data.kind === "model3d") {
    return theme === "light" ? "#9ca3af" : "#5f6671";
  }

  return theme === "light"
    ? node.data.kind === "image"
      ? "#cbd5e1"
      : "#e2e8f0"
    : node.data.kind === "image"
      ? "#45464d"
      : "#34353b";
}

export function getCanvasGridDotColor(theme: WorkflowTheme) {
  return theme === "light" ? "rgba(71, 85, 105, 0.24)" : "rgba(148, 163, 184, 0.28)";
}

export function buildWorkflowStyledEdges(
  edges: WorkflowCanvasEdge[],
  selectedNodeIds: string[],
  selectedEdgeIds: string[],
  edgeFlowEnabled: boolean
) {
  const activeNodeIds = new Set(selectedNodeIds);
  const activeEdgeIds = new Set(selectedEdgeIds);

  return edges.map((edge) => {
    const isActive = activeEdgeIds.has(edge.id) || activeNodeIds.has(edge.source) || activeNodeIds.has(edge.target);

    return {
      ...edge,
      type: "workflow",
      animated: false,
      className: isActive ? "workflow-edge workflow-edge-active" : "workflow-edge",
      data: {
        ...(edge.data ?? {}),
        active: isActive,
        flowEnabled: edgeFlowEnabled,
      },
      zIndex: isActive ? 12 : 1,
    };
  });
}
