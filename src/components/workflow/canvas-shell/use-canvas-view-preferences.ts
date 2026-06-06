import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { ReactFlowInstance } from "@xyflow/react";
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";
import {
  buildWorkflowStyledEdges,
  clampCanvasZoom,
  getCanvasGridDotColor,
  getCanvasMinimapNodeColor,
  type WorkflowTheme,
} from "./canvas-view-constants";

type UseCanvasViewPreferencesOptions = {
  canvasRootRef: RefObject<HTMLDivElement | null>;
  reactFlow: ReactFlowInstance<WorkflowCanvasNode, WorkflowCanvasEdge>;
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
};

export function useCanvasViewPreferences({
  canvasRootRef,
  reactFlow,
  edges,
  selectedNodeIds,
  selectedEdgeIds,
}: UseCanvasViewPreferencesOptions) {
  const [edgeFlowEnabled, setEdgeFlowEnabled] = useState(false);
  const [minimapVisible, setMinimapVisible] = useState(true);
  const [canvasSettingsRestored, setCanvasSettingsRestored] = useState(false);
  const [theme, setTheme] = useState<WorkflowTheme>("dark");
  const [themeRestored, setThemeRestored] = useState(false);
  const [historyShortcutLabels, setHistoryShortcutLabels] = useState({
    undo: "Ctrl+Z",
    redo: "Ctrl+Shift+Z",
  });

  useEffect(() => {
    const handleCanvasZoomWheel = (event: WheelEvent) => {
      const root = canvasRootRef.current;
      if (!root) return;
      if (!event.ctrlKey && !event.metaKey) return;
      if (!(event.target instanceof Node) || !root.contains(event.target)) return;

      event.preventDefault();
      event.stopPropagation();

      const currentViewport = reactFlow.getViewport();
      const zoomFactor = Math.min(1.2, Math.max(0.82, Math.exp(-event.deltaY * 0.0015)));
      const nextZoom = clampCanvasZoom(currentViewport.zoom * zoomFactor);
      if (Math.abs(nextZoom - currentViewport.zoom) < 0.001) return;

      const wrapper = root.querySelector<HTMLElement>(".react-flow") ?? root;
      const rect = wrapper.getBoundingClientRect();
      const pointer = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      const flowPosition = reactFlow.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      reactFlow.setViewport(
        {
          x: pointer.x - flowPosition.x * nextZoom,
          y: pointer.y - flowPosition.y * nextZoom,
          zoom: nextZoom,
        },
        { duration: 0 }
      );
    };

    document.addEventListener("wheel", handleCanvasZoomWheel, { passive: false, capture: true });
    return () => document.removeEventListener("wheel", handleCanvasZoomWheel, { capture: true });
  }, [canvasRootRef, reactFlow]);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      setEdgeFlowEnabled(localStorage.getItem("minflow.workflow.edgeFlowEnabled") === "true");
      setMinimapVisible(localStorage.getItem("minflow.workflow.minimapVisible") !== "false");
      setCanvasSettingsRestored(true);
    }, 0);

    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      const storedTheme = localStorage.getItem("minflow.theme");
      setTheme(storedTheme === "light" ? "light" : "dark");
      setThemeRestored(true);
    }, 0);

    return () => window.clearTimeout(restoreTimer);
  }, []);

  useEffect(() => {
    if (!canvasSettingsRestored) return;
    localStorage.setItem("minflow.workflow.edgeFlowEnabled", String(edgeFlowEnabled));
  }, [canvasSettingsRestored, edgeFlowEnabled]);

  useEffect(() => {
    if (!canvasSettingsRestored) return;
    localStorage.setItem("minflow.workflow.minimapVisible", String(minimapVisible));
  }, [canvasSettingsRestored, minimapVisible]);

  useEffect(() => {
    if (!themeRestored) return;
    localStorage.setItem("minflow.theme", theme);
  }, [theme, themeRestored]);

  useEffect(() => {
    if (!/Mac|iPhone|iPad|iPod/i.test(navigator.platform)) return;

    const shortcutTimer = window.setTimeout(() => {
      setHistoryShortcutLabels({
        undo: "⌘Z",
        redo: "⇧⌘Z",
      });
    }, 0);

    return () => window.clearTimeout(shortcutTimer);
  }, []);

  const minimapNodeColor = useCallback((node: WorkflowCanvasNode) => getCanvasMinimapNodeColor(theme, node), [theme]);
  const gridDotColor = getCanvasGridDotColor(theme);
  const styledEdges = useMemo(
    () => buildWorkflowStyledEdges(edges, selectedNodeIds, selectedEdgeIds, edgeFlowEnabled),
    [edgeFlowEnabled, edges, selectedEdgeIds, selectedNodeIds]
  );

  const toggleEdgeFlow = useCallback(() => setEdgeFlowEnabled((enabled) => !enabled), []);
  const toggleMinimap = useCallback(() => setMinimapVisible((visible) => !visible), []);
  const toggleTheme = useCallback(() => setTheme((current) => (current === "dark" ? "light" : "dark")), []);

  return {
    edgeFlowEnabled,
    minimapVisible,
    theme,
    historyShortcutLabels,
    minimapNodeColor,
    gridDotColor,
    styledEdges,
    toggleEdgeFlow,
    toggleMinimap,
    toggleTheme,
  };
}
