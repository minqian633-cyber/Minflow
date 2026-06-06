"use client";

import { useCallback, useEffect, type Dispatch, type SetStateAction } from "react";
import type { ImageContextMenuState } from "./use-image-context-menu-actions";

type CanvasMenuPosition = { x: number; y: number };
type ReferenceMenuState = { position: CanvasMenuPosition; sourceNodeId: string };
type NullableStateSetter<T> = Dispatch<SetStateAction<T | null>>;

type UseCanvasMenuActionsParams = {
  imageContextMenu: ImageContextMenuState | null;
  setAddMenuPosition: NullableStateSetter<CanvasMenuPosition>;
  setReferenceMenu: NullableStateSetter<ReferenceMenuState>;
  setImageContextMenu: NullableStateSetter<ImageContextMenuState>;
  setSelectedGroupId: NullableStateSetter<string>;
};

export function useCanvasMenuActions({
  imageContextMenu,
  setAddMenuPosition,
  setReferenceMenu,
  setImageContextMenu,
  setSelectedGroupId,
}: UseCanvasMenuActionsParams) {
  useEffect(() => {
    if (!imageContextMenu) return;

    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest(".mf-image-context-menu")) return;
      setImageContextMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setImageContextMenu(null);
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [imageContextMenu, setImageContextMenu]);

  const clearImageEditContextMenu = useCallback(() => {
    setImageContextMenu(null);
  }, [setImageContextMenu]);

  const clearGroupDragMenus = useCallback(() => {
    setAddMenuPosition(null);
    setReferenceMenu(null);
    setImageContextMenu(null);
  }, [setAddMenuPosition, setImageContextMenu, setReferenceMenu]);

  const clearReferenceMenu = useCallback(() => {
    setReferenceMenu(null);
  }, [setReferenceMenu]);

  const clearConnectStartMenus = useCallback(() => {
    setAddMenuPosition(null);
    setReferenceMenu(null);
  }, [setAddMenuPosition, setReferenceMenu]);

  const openReferenceMenu = useCallback(
    (position: CanvasMenuPosition, sourceNodeId: string) => {
      setReferenceMenu({ position, sourceNodeId });
    },
    [setReferenceMenu]
  );

  const clearNodeDragMenus = useCallback(() => {
    setAddMenuPosition(null);
    setReferenceMenu(null);
  }, [setAddMenuPosition, setReferenceMenu]);

  const clearImageFocusShortcutUi = useCallback(() => {
    setAddMenuPosition(null);
    setReferenceMenu(null);
    setImageContextMenu(null);
  }, [setAddMenuPosition, setImageContextMenu, setReferenceMenu]);

  const clearDeletedSelectionUi = useCallback(() => {
    setReferenceMenu(null);
    setAddMenuPosition(null);
    setSelectedGroupId(null);
  }, [setAddMenuPosition, setReferenceMenu, setSelectedGroupId]);

  return {
    clearImageEditContextMenu,
    clearGroupDragMenus,
    clearReferenceMenu,
    clearConnectStartMenus,
    openReferenceMenu,
    clearNodeDragMenus,
    clearImageFocusShortcutUi,
    clearDeletedSelectionUi,
  };
}
