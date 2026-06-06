import { useEffect } from "react";
import type { WorkflowModal } from "../workflow-types";

type UseCanvasModalRefreshOptions = {
  activeModal: WorkflowModal;
  refreshAssets: () => void | Promise<void>;
  refreshHistory: () => void | Promise<void>;
};

export function useCanvasModalRefresh({ activeModal, refreshAssets, refreshHistory }: UseCanvasModalRefreshOptions) {
  useEffect(() => {
    if (activeModal !== "assets") return;
    void refreshAssets();
  }, [activeModal, refreshAssets]);

  useEffect(() => {
    if (activeModal !== "history") return;
    void refreshHistory();
  }, [activeModal, refreshHistory]);
}
