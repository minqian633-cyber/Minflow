"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const CANVAS_INTERACTION_RESTORE_DELAY_MS = 120;
const CANVAS_INTERACTION_MOVE_IDLE_DELAY_MS = 100;

type CanvasViewportInteractionEvent = MouseEvent | TouchEvent | WheelEvent | null;

function isWheelViewportInteractionEvent(event?: CanvasViewportInteractionEvent): event is WheelEvent {
  return event?.type === "wheel";
}

function isActiveViewportInteractionEvent(event?: CanvasViewportInteractionEvent) {
  if (!event) return false;
  if (event.type === "mousemove" && "buttons" in event) return event.buttons > 0;
  return true;
}

function isPointerDragViewportInteractionEvent(event?: CanvasViewportInteractionEvent) {
  if (!event || isWheelViewportInteractionEvent(event)) return false;
  if ("touches" in event) return event.touches.length > 0;
  return "buttons" in event && event.buttons > 0;
}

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

  const startViewportInteraction = useCallback(
    (event?: CanvasViewportInteractionEvent) => {
      if (!isActiveViewportInteractionEvent(event)) return;
      activateViewportInteraction();
      if (isPointerDragViewportInteractionEvent(event)) {
        clearRestoreTimer();
      } else {
        scheduleViewportInteractionRestore(CANVAS_INTERACTION_MOVE_IDLE_DELAY_MS);
      }
    },
    [activateViewportInteraction, clearRestoreTimer, scheduleViewportInteractionRestore]
  );

  const continueViewportInteraction = useCallback(
    (event?: CanvasViewportInteractionEvent) => {
      if (!isActiveViewportInteractionEvent(event)) return;
      activateViewportInteraction();
      scheduleViewportInteractionRestore(CANVAS_INTERACTION_MOVE_IDLE_DELAY_MS);
    },
    [activateViewportInteraction, scheduleViewportInteractionRestore]
  );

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
