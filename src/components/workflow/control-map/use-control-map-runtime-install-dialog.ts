"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ControlMapRuntimeInstallDialogProps } from "./ControlMapRuntimeInstallDialog";
import {
  CONTROL_MAP_RUNTIME_INSTALL_STATE_EVENT,
  dispatchControlMapRuntimeInstallAction,
  isControlMapRuntimeInstallState,
  type ControlMapRuntimeInstallAction,
  type ControlMapRuntimeInstallState,
  type ControlMapRuntimeInstallStateEventDetail,
} from "./control-map-events";

function isActiveInstallState(state: ControlMapRuntimeInstallState) {
  return (
    state.stage === "preparing" ||
    state.stage === "downloading" ||
    state.stage === "verifying" ||
    state.stage === "installing"
  );
}

export function useControlMapRuntimeInstallDialog() {
  const [state, setState] = useState<ControlMapRuntimeInstallState | null>(null);

  useEffect(() => {
    const handleInstallState = (event: Event) => {
      const detail = (event as CustomEvent<ControlMapRuntimeInstallStateEventDetail>).detail;
      if (!detail || detail.state === null) {
        setState(null);
        return;
      }
      if (isControlMapRuntimeInstallState(detail.state)) setState(detail.state);
    };

    window.addEventListener(CONTROL_MAP_RUNTIME_INSTALL_STATE_EVENT, handleInstallState);
    return () => window.removeEventListener(CONTROL_MAP_RUNTIME_INSTALL_STATE_EVENT, handleInstallState);
  }, []);

  const onAction = useCallback(
    (action: ControlMapRuntimeInstallAction) => {
      if (!state) return;
      dispatchControlMapRuntimeInstallAction(
        { nodeId: state.nodeId, processor: state.processor },
        action
      );
      if (action === "close") setState(null);
    },
    [state]
  );

  const onClose = useCallback(() => {
    if (!state) return;
    if (isActiveInstallState(state) && !state.canCancel) return;
    const action: ControlMapRuntimeInstallAction = isActiveInstallState(state) && state.canCancel
      ? "cancel"
      : "close";
    dispatchControlMapRuntimeInstallAction(
      { nodeId: state.nodeId, processor: state.processor },
      action
    );
    if (action === "close") setState(null);
  }, [state]);

  return useMemo<ControlMapRuntimeInstallDialogProps | null>(
    () => (state ? { state, onAction, onClose } : null),
    [onAction, onClose, state]
  );
}
