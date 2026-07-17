import type { WorkflowCanvasNode } from "./workflow-types";

export type ImageEditMode = "redraw" | "expand" | "crop" | "multi-angle";

export type ActiveImageEditNodeIds = {
  activeRedrawNodeId: string | null;
  activeExpandNodeId: string | null;
  activeCropNodeId: string | null;
  activeMultiAngleNodeId: string | null;
};

export type ActiveImageEditModeState = {
  activeNodeId: string | null;
  activeMode: ImageEditMode | null;
};

export function getImageEditContextState(activeState: ActiveImageEditModeState): ActiveImageEditModeState {
  return {
    activeNodeId: activeState.activeNodeId,
    activeMode: activeState.activeMode,
  };
}

export function getActiveImageEditModeStateFromIds(
  activeRedrawNodeId: string | null,
  activeExpandNodeId: string | null,
  activeCropNodeId: string | null,
  activeMultiAngleNodeId: string | null
): ActiveImageEditModeState {
  return getActiveImageEditModeState({
    activeRedrawNodeId,
    activeExpandNodeId,
    activeCropNodeId,
    activeMultiAngleNodeId,
  });
}

export function getActiveImageEditModeState(input: ActiveImageEditNodeIds): ActiveImageEditModeState {
  if (input.activeRedrawNodeId) {
    return { activeNodeId: input.activeRedrawNodeId, activeMode: "redraw" };
  }

  if (input.activeExpandNodeId) {
    return { activeNodeId: input.activeExpandNodeId, activeMode: "expand" };
  }

  if (input.activeCropNodeId) {
    return { activeNodeId: input.activeCropNodeId, activeMode: "crop" };
  }

  if (input.activeMultiAngleNodeId) {
    return { activeNodeId: input.activeMultiAngleNodeId, activeMode: "multi-angle" };
  }

  return { activeNodeId: null, activeMode: null };
}

export function getActiveImageEditNodeIds(mode: ImageEditMode, nodeId: string): ActiveImageEditNodeIds {
  return {
    activeRedrawNodeId: mode === "redraw" ? nodeId : null,
    activeExpandNodeId: mode === "expand" ? nodeId : null,
    activeCropNodeId: mode === "crop" ? nodeId : null,
    activeMultiAngleNodeId: mode === "multi-angle" ? nodeId : null,
  };
}

export function isActiveImageEditNode(state: ActiveImageEditModeState, nodeId: string | null | undefined) {
  return Boolean(nodeId && state.activeMode && state.activeNodeId === nodeId);
}

export function isActiveImageEditMode(
  state: ActiveImageEditModeState,
  mode: ImageEditMode,
  nodeId?: string | null
) {
  return state.activeMode === mode && (nodeId == null || state.activeNodeId === nodeId);
}

export function isActiveRedrawMode(state: ActiveImageEditModeState, nodeId?: string | null) {
  return isActiveImageEditMode(state, "redraw", nodeId);
}

export function isActiveExpandMode(state: ActiveImageEditModeState, nodeId?: string | null) {
  return isActiveImageEditMode(state, "expand", nodeId);
}

export function isActiveCropMode(state: ActiveImageEditModeState, nodeId?: string | null) {
  return isActiveImageEditMode(state, "crop", nodeId);
}

export function isActiveMultiAngleMode(state: ActiveImageEditModeState, nodeId?: string | null) {
  return isActiveImageEditMode(state, "multi-angle", nodeId);
}

export function shouldClearActiveImageEditNode(input: {
  activeNodeId: string | null;
  activeNode: WorkflowCanvasNode | undefined;
  selectedNodeIds: readonly string[];
  selectedEdgeCount: number;
}) {
  if (!input.activeNodeId) return false;

  const selectedDifferentNode =
    input.selectedNodeIds.length > 0 && !input.selectedNodeIds.includes(input.activeNodeId);

  return (
    !input.activeNode ||
    input.activeNode.data.kind !== "image" ||
    input.activeNode.data.status === "running" ||
    selectedDifferentNode ||
    input.selectedEdgeCount > 0
  );
}

export function shouldKeepRedrawOverlayAfterSubmit(input: {
  activeRedrawNodeId: string | null;
  sourceNodeId: string;
}) {
  return input.activeRedrawNodeId === input.sourceNodeId;
}
