import { useEffect } from "react";
import type { WorkflowModal } from "../workflow-types";

type UseCanvasModalRefreshOptions = {
  activeModal: WorkflowModal;
  refreshAssets: () => void | Promise<void>;
  refreshHistory: () => void | Promise<void>;
  refreshWorkflows?: () => void | Promise<void>;
};

export function useCanvasModalRefresh({ activeModal, refreshAssets, refreshHistory, refreshWorkflows }: UseCanvasModalRefreshOptions) {
  useEffect(() => {
    if (activeModal !== "assets") return;
    void refreshAssets();
  }, [activeModal, refreshAssets]);

  useEffect(() => {
    if (activeModal !== "history") return;
    void refreshHistory();
  }, [activeModal, refreshHistory]);

  useEffect(() => {
    if (activeModal !== "workflows" || !refreshWorkflows) return;
    void refreshWorkflows();
  }, [activeModal, refreshWorkflows]);
}
