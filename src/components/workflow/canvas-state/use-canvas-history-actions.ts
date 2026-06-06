"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import {
  redoCanvasHistory,
  undoCanvasHistory,
  type CanvasHistoryState,
  type CanvasSnapshot,
} from "../canvas-history";
import { commitCanvasSnapshotHistory } from "../canvas-core/canvas-snapshot-controller";

type UseCanvasHistoryActionsParams = {
  canvasHistory: CanvasHistoryState;
  setCanvasHistory: Dispatch<SetStateAction<CanvasHistoryState>>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
  showNotice: (message: string) => void;
};

export function useCanvasHistoryActions({
  canvasHistory,
  setCanvasHistory,
  getCurrentCanvasSnapshot,
  applyCanvasSnapshot,
  showNotice,
}: UseCanvasHistoryActionsParams) {
  const commitCanvasHistory = useCallback(
    (label: string, before: CanvasSnapshot, after: CanvasSnapshot) => {
      setCanvasHistory((current) => commitCanvasSnapshotHistory(current, label, before, after));
    },
    [setCanvasHistory]
  );

  const applyCanvasStateChange = useCallback(
    (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => {
      const previousSnapshot = before ?? getCurrentCanvasSnapshot();
      applyCanvasSnapshot(after);
      commitCanvasHistory(label, previousSnapshot, after);
    },
    [applyCanvasSnapshot, commitCanvasHistory, getCurrentCanvasSnapshot]
  );

  const applyCanvasHistoryResult = useCallback(
    (kind: "undo" | "redo") => {
      const result = kind === "undo" ? undoCanvasHistory(canvasHistory) : redoCanvasHistory(canvasHistory);
      if (!result.snapshot) return;
      setCanvasHistory(result.state);
      applyCanvasSnapshot(result.snapshot);
      showNotice(kind === "undo" ? `已撤销：${result.action?.label}` : `已重做：${result.action?.label}`);
    },
    [applyCanvasSnapshot, canvasHistory, setCanvasHistory, showNotice]
  );

  const undoCanvasAction = useCallback(() => {
    applyCanvasHistoryResult("undo");
  }, [applyCanvasHistoryResult]);

  const redoCanvasAction = useCallback(() => {
    applyCanvasHistoryResult("redo");
  }, [applyCanvasHistoryResult]);

  return {
    commitCanvasHistory,
    applyCanvasStateChange,
    undoCanvasAction,
    redoCanvasAction,
  };
}
