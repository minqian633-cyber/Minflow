"use client";

import { useCallback, useMemo, useState } from "react";
import { assetService } from "../asset-history-service";
import type { CanvasSnapshot } from "../canvas-history";
import {
  buildWorkflowAssetPayloadFromGroup,
  type ConcreteWorkflowAssetCategory,
} from "../canvas-core/workflow-asset-snapshot";
import type { WorkflowModal } from "../workflow-types";
import type { WorkflowPanelRefreshOptions } from "./use-workflows-panel";

type WorkflowCreationDialogState = {
  groupId: string;
  nodeCount: number;
  edgeCount: number;
};

type UseWorkflowAssetCreationDialogOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  projectId?: string;
  selectedGroupId: string | null;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  clearWorkflowListCache: () => void;
  refreshWorkflows: (options?: WorkflowPanelRefreshOptions) => Promise<void> | void;
  showNotice: (message: string) => void;
};

export function useWorkflowAssetCreationDialog({
  activeCanvasId,
  activeModal,
  projectId,
  selectedGroupId,
  getCurrentCanvasSnapshot,
  clearWorkflowListCache,
  refreshWorkflows,
  showNotice,
}: UseWorkflowAssetCreationDialogOptions) {
  const [workflowCreationDialog, setWorkflowCreationDialog] = useState<WorkflowCreationDialogState | null>(null);
  const [workflowCreationName, setWorkflowCreationName] = useState("");
  const [workflowCreationCategory, setWorkflowCreationCategory] = useState<ConcreteWorkflowAssetCategory>("ecommerce_detail");
  const [workflowCreationSaving, setWorkflowCreationSaving] = useState(false);

  const openWorkflowAssetCreationDialog = useCallback(() => {
    const groupId = selectedGroupId;
    if (!groupId) {
      showNotice("请先选中一个分组");
      return;
    }

    const snapshot = getCurrentCanvasSnapshot();
    const group = snapshot.canvasGroups.find((item) => item.id === groupId);
    if (!group) {
      showNotice("当前分组已不存在");
      return;
    }

    const groupNodeIds = new Set(group.nodeIds);
    const nodeCount = snapshot.nodes.filter((node) => groupNodeIds.has(node.id)).length;
    if (nodeCount === 0) {
      showNotice("当前分组没有可保存的节点");
      return;
    }

    const edgeCount = snapshot.edges.filter((edge) => groupNodeIds.has(edge.source) && groupNodeIds.has(edge.target)).length;
    setWorkflowCreationName((group.name || "我的工作流").slice(0, 20));
    setWorkflowCreationCategory("ecommerce_detail");
    setWorkflowCreationDialog({
      groupId,
      nodeCount,
      edgeCount,
    });
  }, [getCurrentCanvasSnapshot, selectedGroupId, showNotice]);

  const closeWorkflowAssetCreationDialog = useCallback(() => {
    if (workflowCreationSaving) return;
    setWorkflowCreationDialog(null);
  }, [workflowCreationSaving]);

  const confirmWorkflowAssetCreation = useCallback(async () => {
    if (!workflowCreationDialog || workflowCreationSaving) return;

    const name = workflowCreationName.trim();
    if (!name) {
      showNotice("请先填写工作流名称");
      return;
    }

    const snapshot = getCurrentCanvasSnapshot();
    const payload = buildWorkflowAssetPayloadFromGroup({
      name,
      category: workflowCreationCategory,
      projectId: projectId ?? null,
      canvasId: activeCanvasId,
      snapshot,
      groupId: workflowCreationDialog.groupId,
    });

    if (!payload) {
      showNotice("当前分组已失效，无法创建工作流");
      return;
    }

    setWorkflowCreationSaving(true);
    try {
      await assetService.createAsset(payload);
      clearWorkflowListCache();
      if (activeModal === "workflows") {
        void refreshWorkflows({ force: true });
      }
      setWorkflowCreationDialog(null);
      showNotice("已创建工作流");
    } catch (error) {
      console.warn("[workflow-canvas] failed to create workflow asset", error);
      showNotice("创建工作流失败，请稍后再试");
    } finally {
      setWorkflowCreationSaving(false);
    }
  }, [
    activeCanvasId,
    activeModal,
    clearWorkflowListCache,
    getCurrentCanvasSnapshot,
    projectId,
    refreshWorkflows,
    showNotice,
    workflowCreationCategory,
    workflowCreationDialog,
    workflowCreationName,
    workflowCreationSaving,
  ]);

  const workflowCreationDialogProps = useMemo(
    () =>
      workflowCreationDialog
        ? {
            name: workflowCreationName,
            category: workflowCreationCategory,
            nodeCount: workflowCreationDialog.nodeCount,
            edgeCount: workflowCreationDialog.edgeCount,
            saving: workflowCreationSaving,
            onNameChange: setWorkflowCreationName,
            onCategoryChange: setWorkflowCreationCategory,
            onClose: closeWorkflowAssetCreationDialog,
            onConfirm: () => void confirmWorkflowAssetCreation(),
          }
        : null,
    [
      closeWorkflowAssetCreationDialog,
      confirmWorkflowAssetCreation,
      workflowCreationCategory,
      workflowCreationDialog,
      workflowCreationName,
      workflowCreationSaving,
    ]
  );

  return {
    workflowCreationDialog,
    workflowCreationDialogProps,
    workflowCreationSaving,
    openWorkflowAssetCreationDialog,
    closeWorkflowAssetCreationDialog,
    confirmWorkflowAssetCreation,
  };
}
