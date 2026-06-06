import {
  useCallback,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import {
  getActiveEditPaneSelection,
  shouldClearAgentImageReferencesOnPaneClick,
  shouldClearRedrawModeOnPaneClick,
  shouldOpenAddMenuForPaneClick,
  shouldPreserveActiveEditSelectionOnPaneClick,
} from "../canvas-selection";
import type { WorkflowModal } from "../workflow-types";
import type { ImageContextMenuState } from "./use-image-context-menu-actions";

type CanvasPoint = { x: number; y: number };
type ReferenceMenuState = { position: CanvasPoint; sourceNodeId: string } | null;

type UsePaneClickActionsOptions = {
  skipNextPaneClickRef: MutableRefObject<boolean>;
  activeImageEditNodeId: string | null;
  agentImageReferencesPinned: boolean;
  applyCanvasSelectionState: (nodeIds: string[], edgeIds: string[]) => void;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  setAddMenuPosition: Dispatch<SetStateAction<CanvasPoint | null>>;
  setReferenceMenu: Dispatch<SetStateAction<ReferenceMenuState>>;
  setImageContextMenu: Dispatch<SetStateAction<ImageContextMenuState | null>>;
  setActiveModal: Dispatch<SetStateAction<WorkflowModal>>;
  setAgentImageReferenceNodeIds: Dispatch<SetStateAction<string[]>>;
  setActiveRedrawNodeId: Dispatch<SetStateAction<string | null>>;
};

export function usePaneClickActions({
  skipNextPaneClickRef,
  activeImageEditNodeId,
  agentImageReferencesPinned,
  applyCanvasSelectionState,
  setSelectedGroupId,
  setAddMenuPosition,
  setReferenceMenu,
  setImageContextMenu,
  setActiveModal,
  setAgentImageReferenceNodeIds,
  setActiveRedrawNodeId,
}: UsePaneClickActionsOptions) {
  const handlePaneClick = useCallback(
    (event: ReactMouseEvent) => {
      if (skipNextPaneClickRef.current) {
        skipNextPaneClickRef.current = false;
        return;
      }

      if (shouldPreserveActiveEditSelectionOnPaneClick(activeImageEditNodeId)) {
        const activeEditSelection = getActiveEditPaneSelection(activeImageEditNodeId);
        applyCanvasSelectionState(activeEditSelection.nodeIds, activeEditSelection.edgeIds);
        setSelectedGroupId(null);
        setAddMenuPosition(null);
        setReferenceMenu(null);
        setImageContextMenu(null);
        setActiveModal(null);
        return;
      }

      const shouldClearAgentReferences = shouldClearAgentImageReferencesOnPaneClick(agentImageReferencesPinned);
      const shouldOpenAddMenu = shouldOpenAddMenuForPaneClick(event.detail);
      const shouldClearRedrawMode = shouldClearRedrawModeOnPaneClick(activeImageEditNodeId);
      setSelectedGroupId(null);
      if (shouldOpenAddMenu) {
        if (shouldClearAgentReferences) setAgentImageReferenceNodeIds([]);
        if (shouldClearRedrawMode) setActiveRedrawNodeId(null);
        setAddMenuPosition({ x: event.clientX, y: event.clientY });
        setReferenceMenu(null);
        setImageContextMenu(null);
        return;
      }
      if (shouldClearAgentReferences) setAgentImageReferenceNodeIds([]);
      if (shouldClearRedrawMode) setActiveRedrawNodeId(null);
      setAddMenuPosition(null);
      setReferenceMenu(null);
      setImageContextMenu(null);
      setActiveModal(null);
    },
    [
      activeImageEditNodeId,
      agentImageReferencesPinned,
      applyCanvasSelectionState,
      setActiveModal,
      setActiveRedrawNodeId,
      setAddMenuPosition,
      setAgentImageReferenceNodeIds,
      setImageContextMenu,
      setReferenceMenu,
      setSelectedGroupId,
      skipNextPaneClickRef,
    ]
  );

  return { handlePaneClick };
}
