"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { ImageContextMenuState } from "../canvas-interactions/use-image-context-menu-actions";
import type { WorkflowModal } from "../workflow-types";
import type { CanvasStudioSidebarItemId } from "./CanvasStudioSidebar";

type CanvasMenuPosition = { x: number; y: number };
type ReferenceMenuState = { position: CanvasMenuPosition; sourceNodeId: string };
type NullableStateSetter<T> = Dispatch<SetStateAction<T | null>>;

type UseCanvasShellUiActionsParams = {
  setActiveModal: Dispatch<SetStateAction<WorkflowModal>>;
  setActiveStudioSidebarItem: Dispatch<SetStateAction<CanvasStudioSidebarItemId>>;
  setApiSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setProjectHomeOpen: Dispatch<SetStateAction<boolean>>;
  setAddMenuPosition: NullableStateSetter<CanvasMenuPosition>;
  setReferenceMenu: NullableStateSetter<ReferenceMenuState>;
  setImageContextMenu: NullableStateSetter<ImageContextMenuState>;
  setSelectedGroupId: NullableStateSetter<string>;
  assistantOpen: boolean;
  toggleAssistantOpen: () => void;
  showNotice: (message: string) => void;
};

export function useCanvasShellUiActions({
  setActiveModal,
  setActiveStudioSidebarItem,
  setApiSettingsOpen,
  setProjectHomeOpen,
  setAddMenuPosition,
  setReferenceMenu,
  setImageContextMenu,
  setSelectedGroupId,
  assistantOpen,
  toggleAssistantOpen,
  showNotice,
}: UseCanvasShellUiActionsParams) {
  const closeTransientShellUi = useCallback(() => {
    setAddMenuPosition(null);
    setReferenceMenu(null);
    setImageContextMenu(null);
  }, [setAddMenuPosition, setImageContextMenu, setReferenceMenu]);

  const closeAssistantIfOpen = useCallback(() => {
    if (assistantOpen) toggleAssistantOpen();
  }, [assistantOpen, toggleAssistantOpen]);

  const openAssistantIfClosed = useCallback(() => {
    if (!assistantOpen) toggleAssistantOpen();
  }, [assistantOpen, toggleAssistantOpen]);

  const closeActiveModal = useCallback(() => {
    setActiveModal(null);
    setProjectHomeOpen(false);
    setActiveStudioSidebarItem("canvas");
  }, [setActiveModal, setActiveStudioSidebarItem, setProjectHomeOpen]);

  const closeApiSettings = useCallback(() => {
    setApiSettingsOpen(false);
    setProjectHomeOpen(false);
    setActiveStudioSidebarItem("canvas");
  }, [setActiveStudioSidebarItem, setApiSettingsOpen, setProjectHomeOpen]);

  const openAddNodeMenu = useCallback(() => {
    setReferenceMenu(null);
    setAddMenuPosition({ x: 78, y: Math.max(140, window.innerHeight / 2 - 250) });
  }, [setAddMenuPosition, setReferenceMenu]);

  const toggleWorkflowModal = useCallback(
    (modal: Exclude<WorkflowModal, null>) => {
      setAddMenuPosition(null);
      setReferenceMenu(null);
      setApiSettingsOpen(false);
      setProjectHomeOpen(false);
      closeAssistantIfOpen();
      setActiveStudioSidebarItem("canvas");
      setActiveModal((current) => (current === modal ? null : modal));
    },
    [
      closeAssistantIfOpen,
      setActiveModal,
      setActiveStudioSidebarItem,
      setAddMenuPosition,
      setApiSettingsOpen,
      setProjectHomeOpen,
      setReferenceMenu,
    ]
  );

  const selectStudioSidebarItem = useCallback(
    (itemId: CanvasStudioSidebarItemId) => {
      setActiveStudioSidebarItem(itemId);
      closeTransientShellUi();
      setSelectedGroupId(null);
      setProjectHomeOpen(false);

      if (itemId === "chat") {
        setActiveModal(null);
        setApiSettingsOpen(false);
        openAssistantIfClosed();
        return;
      }

      closeAssistantIfOpen();

      if (itemId === "assets") {
        setApiSettingsOpen(false);
        setActiveModal("assets");
        return;
      }

      if (itemId === "api-settings") {
        setActiveModal(null);
        setApiSettingsOpen(true);
        return;
      }

      if (itemId === "online" || itemId === "text-to-image") {
        setActiveModal(null);
        setApiSettingsOpen(false);
        setAddMenuPosition({ x: 236, y: Math.max(140, window.innerHeight / 2 - 250) });
        return;
      }

      if (itemId === "enhance" || itemId === "image-edit" || itemId === "angle") {
        setActiveStudioSidebarItem("canvas");
        setActiveModal(null);
        setApiSettingsOpen(false);
        showNotice("这个入口会在后续单独接入，现在已回到画布。");
        return;
      }

      if (itemId === "canvas") {
        setActiveModal(null);
        setApiSettingsOpen(false);
        return;
      }

      if (itemId === "version") {
        setActiveModal(null);
        setApiSettingsOpen(false);
      }
    },
    [
      closeAssistantIfOpen,
      closeTransientShellUi,
      openAssistantIfClosed,
      setActiveModal,
      setActiveStudioSidebarItem,
      setAddMenuPosition,
      setApiSettingsOpen,
      setProjectHomeOpen,
      setSelectedGroupId,
      showNotice,
    ]
  );

  const selectCanvasGroup = useCallback(
    (groupId: string) => {
      setSelectedGroupId(groupId);
      closeTransientShellUi();
    },
    [closeTransientShellUi, setSelectedGroupId]
  );

  return {
    closeActiveModal,
    closeApiSettings,
    openAddNodeMenu,
    toggleWorkflowModal,
    selectStudioSidebarItem,
    selectCanvasGroup,
  };
}
