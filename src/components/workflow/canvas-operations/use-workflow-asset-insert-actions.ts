"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import { assetService } from "../asset-history-service";
import type { Asset } from "../asset-history-types";
import type { CanvasSnapshot } from "../canvas-history";
import { buildWorkflowAssetInsertSnapshot } from "../canvas-core/workflow-asset-snapshot";
import type { NodeSnapInput } from "../node-snapping";
import type { WorkflowCanvasNode, WorkflowModal } from "../workflow-types";

type UseWorkflowAssetInsertActionsOptions = {
  activeCanvasId: string;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number };
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  setActiveModal: Dispatch<SetStateAction<WorkflowModal>>;
  showNotice: (message: string) => void;
};

function getViewportInsertCenter(screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number }) {
  if (typeof window === "undefined") return { x: 0, y: 0 };

  return screenToFlowPosition({
    x: window.innerWidth * 0.54,
    y: window.innerHeight * 0.5,
  });
}

export function useWorkflowAssetInsertActions({
  activeCanvasId,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  screenToFlowPosition,
  getNodeSnapInput,
  setSelectedGroupId,
  setActiveModal,
  showNotice,
}: UseWorkflowAssetInsertActionsOptions) {
  const applyWorkflowAssetToCanvas = useCallback(
    async (asset: Asset) => {
      const before = getCurrentCanvasSnapshot();
      const result = buildWorkflowAssetInsertSnapshot({
        asset,
        before,
        insertCenter: getViewportInsertCenter(screenToFlowPosition),
        getNodeSnapInput,
      });

      if (!result) {
        showNotice("工作流数据已失效，无法应用");
        return;
      }

      applyCanvasStateChange("插入工作流", result.snapshot, before);
      setSelectedGroupId(result.groupId);
      setActiveModal(null);
      showNotice("已应用工作流");

      try {
        await assetService.recordUse(asset.id, activeCanvasId, "click_use");
      } catch (error) {
        console.warn("[workflow-canvas] failed to record workflow asset use", error);
      }
    },
    [
      activeCanvasId,
      applyCanvasStateChange,
      getCurrentCanvasSnapshot,
      getNodeSnapInput,
      screenToFlowPosition,
      setActiveModal,
      setSelectedGroupId,
      showNotice,
    ]
  );

  return {
    applyWorkflowAssetToCanvas,
  };
}
