"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { ImageContextMenuState } from "../canvas-interactions/use-image-context-menu-actions";
import type { WorkflowModal } from "../workflow-types";

type CanvasMenuPosition = { x: number; y: number };
type ReferenceMenuState = { position: CanvasMenuPosition; sourceNodeId: string };
type NullableStateSetter<T> = Dispatch<SetStateAction<T | null>>;

type UseCanvasShellUiActionsParams = {
  setActiveModal: Dispatch<SetStateAction<WorkflowModal>>;
  setAddMenuPosition: NullableStateSetter<CanvasMenuPosition>;
  setReferenceMenu: NullableStateSetter<ReferenceMenuState>;
  setImageContextMenu: NullableStateSetter<ImageContextMenuState>;
  setSelectedGroupId: NullableStateSetter<string>;
};

export function useCanvasShellUiActions({
  setActiveModal,
  setAddMenuPosition,
  setReferenceMenu,
  setImageContextMenu,
  setSelectedGroupId,
}: UseCanvasShellUiActionsParams) {
  const closeActiveModal = useCallback(() => {
    setActiveModal(null);
  }, [setActiveModal]);

  const openAddNodeMenu = useCallback(() => {
    setReferenceMenu(null);
    setAddMenuPosition({ x: 78, y: Math.max(140, window.innerHeight / 2 - 250) });
  }, [setAddMenuPosition, setReferenceMenu]);

  const toggleWorkflowModal = useCallback(
    (modal: Exclude<WorkflowModal, null>) => {
      setAddMenuPosition(null);
      setReferenceMenu(null);
      setActiveModal((current) => (current === modal ? null : modal));
    },
    [setActiveModal, setAddMenuPosition, setReferenceMenu]
  );

  const selectCanvasGroup = useCallback(
    (groupId: string) => {
      setSelectedGroupId(groupId);
      setAddMenuPosition(null);
      setReferenceMenu(null);
      setImageContextMenu(null);
    },
    [setAddMenuPosition, setImageContextMenu, setReferenceMenu, setSelectedGroupId]
  );

  return {
    closeActiveModal,
    openAddNodeMenu,
    toggleWorkflowModal,
    selectCanvasGroup,
  };
}
