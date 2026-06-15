"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CANVAS_INTERACTION_RESTORE_DELAY_MS = 120;
const CANVAS_INTERACTION_MOVE_IDLE_DELAY_MS = 180;

export function useCanvasInteractionMode() {
  const [viewportInteractionActive, setViewportInteractionActive] = useState(false);
  const viewportInteractionActiveRef = useRef(false);
  const restoreTimerRef = useRef<number | null>(null);

  const clearRestoreTimer = useCallback(() => {
    if (restoreTimerRef.current !== null) {
      window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
  }, []);

  const setViewportInteractionState = useCallback((active: boolean) => {
    viewportInteractionActiveRef.current = active;
    setViewportInteractionActive(active);
  }, []);

  const activateViewportInteraction = useCallback(() => {
    if (!viewportInteractionActiveRef.current) {
      setViewportInteractionState(true);
    }
  }, [setViewportInteractionState]);

  const scheduleViewportInteractionRestore = useCallback(
    (delayMs: number) => {
      clearRestoreTimer();
      restoreTimerRef.current = window.setTimeout(() => {
        restoreTimerRef.current = null;
        setViewportInteractionState(false);
      }, delayMs);
    },
    [clearRestoreTimer, setViewportInteractionState]
  );

  const startViewportInteraction = useCallback(() => {
    clearRestoreTimer();
    activateViewportInteraction();
  }, [activateViewportInteraction, clearRestoreTimer]);

  const continueViewportInteraction = useCallback(() => {
    activateViewportInteraction();
    scheduleViewportInteractionRestore(CANVAS_INTERACTION_MOVE_IDLE_DELAY_MS);
  }, [activateViewportInteraction, scheduleViewportInteractionRestore]);

  const stopViewportInteraction = useCallback(() => {
    clearRestoreTimer();
    restoreTimerRef.current = window.setTimeout(() => {
      restoreTimerRef.current = null;
      setViewportInteractionState(false);
    }, CANVAS_INTERACTION_RESTORE_DELAY_MS);
  }, [clearRestoreTimer, setViewportInteractionState]);

  useEffect(
    () => () => {
      clearRestoreTimer();
    },
    [clearRestoreTimer]
  );

  return {
    viewportInteractionActive,
    startViewportInteraction,
    continueViewportInteraction,
    stopViewportInteraction,
  };
}
