export type WorkflowTheme = "dark" | "light";

export const CANVAS_MIN_ZOOM = 0.05;
export const CANVAS_MAX_ZOOM = 1.8;
export const CANVAS_ZOOM_CONTROL_BASE = 100;
export const CANVAS_ZOOM_CONTROL_MIN = Math.round(CANVAS_MIN_ZOOM * CANVAS_ZOOM_CONTROL_BASE);
export const CANVAS_ZOOM_CONTROL_MAX = Math.round(CANVAS_MAX_ZOOM * CANVAS_ZOOM_CONTROL_BASE);
export const CANVAS_IMAGE_FOCUS_ZOOM = 1.15;
export const CANVAS_IMAGE_FOCUS_DURATION_MS = 320;

export function clampCanvasZoom(zoom: number) {
  return Math.min(CANVAS_MAX_ZOOM, Math.max(CANVAS_MIN_ZOOM, zoom));
}

export function zoomToControlValue(zoom: number) {
  return Math.round(clampCanvasZoom(zoom) * CANVAS_ZOOM_CONTROL_BASE);
}
