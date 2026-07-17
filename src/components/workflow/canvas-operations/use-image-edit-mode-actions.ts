import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import {
  getActiveImageEditModeStateFromIds,
  getActiveImageEditNodeIds,
  getImageEditContextState,
  shouldClearActiveImageEditNode,
  type ImageEditMode,
} from "../image-edit-mode";
import {
  createDefaultMultiAngleEditorValue,
  type MultiAngleEditorValue,
} from "../multi-angle/multi-angle-editor-state";
import type { WorkflowCanvasNode, WorkflowImageParams, WorkflowModal } from "../workflow-types";

type UseImageEditModeActionsOptions = {
  nodes: WorkflowCanvasNode[];
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedEdgeIds: Dispatch<SetStateAction<string[]>>;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
  setActiveModal: Dispatch<SetStateAction<WorkflowModal>>;
  clearImageContextMenu: () => void;
  showNotice: (message: string) => void;
};

function getMissingSourceNotice(mode: ImageEditMode) {
  if (mode === "redraw") return "这个图片节点还没有可重绘的图片。";
  if (mode === "expand") return "这个图片节点还没有可扩图的图片。";
  if (mode === "multi-angle") return "这个图片节点还没有可进行多角度处理的图片。";
  return "这个图片节点还没有可裁剪的图片。";
}

export function useImageEditModeActions({
  nodes,
  selectedNodeIds,
  selectedEdgeIds,
  setSelectedNodeId,
  setSelectedNodeIds,
  setSelectedEdgeIds,
  setSelectedGroupId,
  setActiveModal,
  clearImageContextMenu,
  showNotice,
}: UseImageEditModeActionsOptions) {
  const [activeRedrawNodeId, setActiveRedrawNodeId] = useState<string | null>(null);
  const [activeExpandNodeId, setActiveExpandNodeId] = useState<string | null>(null);
  const [activeCropNodeId, setActiveCropNodeId] = useState<string | null>(null);
  const [activeMultiAngleNodeId, setActiveMultiAngleNodeId] = useState<string | null>(null);
  const [multiAngleEditorValue, setMultiAngleEditorValue] = useState<MultiAngleEditorValue>(
    createDefaultMultiAngleEditorValue
  );

  const startImageEditMode = useCallback(
    (mode: ImageEditMode, nodeId: string) => {
      const node = nodes.find((currentNode) => currentNode.id === nodeId);
      if (!node || node.data.kind !== "image") return;

      const imageParams = node.data.params as WorkflowImageParams;
      if (!imageParams.sourceImageUrl) {
        showNotice(getMissingSourceNotice(mode));
        return;
      }

      const activeEditNodeIds = getActiveImageEditNodeIds(mode, node.id);
      setSelectedNodeId(node.id);
      setSelectedNodeIds([node.id]);
      setSelectedEdgeIds([]);
      setSelectedGroupId(null);
      setActiveRedrawNodeId(activeEditNodeIds.activeRedrawNodeId);
      setActiveExpandNodeId(activeEditNodeIds.activeExpandNodeId);
      setActiveCropNodeId(activeEditNodeIds.activeCropNodeId);
      setActiveMultiAngleNodeId(activeEditNodeIds.activeMultiAngleNodeId);
      if (mode === "multi-angle") {
        setMultiAngleEditorValue(
          createDefaultMultiAngleEditorValue({
            model: imageParams.model,
            providerId: imageParams.providerId,
            count: imageParams.multiplier,
          })
        );
      }
      clearImageContextMenu();
      setActiveModal(null);
    },
    [
      clearImageContextMenu,
      nodes,
      setActiveModal,
      setSelectedEdgeIds,
      setSelectedGroupId,
      setSelectedNodeId,
      setSelectedNodeIds,
      showNotice,
    ]
  );

  const startImageRedraw = useCallback((nodeId: string) => startImageEditMode("redraw", nodeId), [startImageEditMode]);
  const startImageExpand = useCallback((nodeId: string) => startImageEditMode("expand", nodeId), [startImageEditMode]);
  const startImageCrop = useCallback((nodeId: string) => startImageEditMode("crop", nodeId), [startImageEditMode]);
  const startImageMultiAngle = useCallback(
    (nodeId: string) => startImageEditMode("multi-angle", nodeId),
    [startImageEditMode]
  );

  const activeImageEditModeState = useMemo(
    () =>
      getActiveImageEditModeStateFromIds(
        activeRedrawNodeId,
        activeExpandNodeId,
        activeCropNodeId,
        activeMultiAngleNodeId
      ),
    [activeCropNodeId, activeExpandNodeId, activeMultiAngleNodeId, activeRedrawNodeId]
  );

  const redrawContextValue = useMemo(
    () => ({
      ...getImageEditContextState(activeImageEditModeState),
      startRedraw: startImageRedraw,
      startExpand: startImageExpand,
      startCrop: startImageCrop,
      startMultiAngle: startImageMultiAngle,
    }),
    [activeImageEditModeState, startImageCrop, startImageExpand, startImageMultiAngle, startImageRedraw]
  );

  useEffect(() => {
    if (!activeRedrawNodeId) return;
    const shouldClear = shouldClearActiveImageEditNode({
      activeNodeId: activeRedrawNodeId,
      activeNode: nodes.find((node) => node.id === activeRedrawNodeId),
      selectedNodeIds,
      selectedEdgeCount: selectedEdgeIds.length,
    });
    if (!shouldClear) return;

    const timer = window.setTimeout(() => {
      setActiveRedrawNodeId((current) => (current === activeRedrawNodeId ? null : current));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeRedrawNodeId, nodes, selectedEdgeIds.length, selectedNodeIds]);

  useEffect(() => {
    if (!activeExpandNodeId) return;
    const shouldClear = shouldClearActiveImageEditNode({
      activeNodeId: activeExpandNodeId,
      activeNode: nodes.find((node) => node.id === activeExpandNodeId),
      selectedNodeIds,
      selectedEdgeCount: selectedEdgeIds.length,
    });
    if (!shouldClear) return;

    const timer = window.setTimeout(() => {
      setActiveExpandNodeId((current) => (current === activeExpandNodeId ? null : current));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeExpandNodeId, nodes, selectedEdgeIds.length, selectedNodeIds]);

  useEffect(() => {
    if (!activeCropNodeId) return;
    const shouldClear = shouldClearActiveImageEditNode({
      activeNodeId: activeCropNodeId,
      activeNode: nodes.find((node) => node.id === activeCropNodeId),
      selectedNodeIds,
      selectedEdgeCount: selectedEdgeIds.length,
    });
    if (!shouldClear) return;

    const timer = window.setTimeout(() => {
      setActiveCropNodeId((current) => (current === activeCropNodeId ? null : current));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeCropNodeId, nodes, selectedEdgeIds.length, selectedNodeIds]);

  useEffect(() => {
    if (!activeMultiAngleNodeId) return;
    const shouldClear = shouldClearActiveImageEditNode({
      activeNodeId: activeMultiAngleNodeId,
      activeNode: nodes.find((node) => node.id === activeMultiAngleNodeId),
      selectedNodeIds,
      selectedEdgeCount: selectedEdgeIds.length,
    });
    if (!shouldClear) return;

    const timer = window.setTimeout(() => {
      setActiveMultiAngleNodeId((current) => (current === activeMultiAngleNodeId ? null : current));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [activeMultiAngleNodeId, nodes, selectedEdgeIds.length, selectedNodeIds]);

  return {
    activeRedrawNodeId,
    activeExpandNodeId,
    activeCropNodeId,
    activeMultiAngleNodeId,
    setActiveRedrawNodeId,
    setActiveExpandNodeId,
    setActiveCropNodeId,
    setActiveMultiAngleNodeId,
    multiAngleEditorValue,
    setMultiAngleEditorValue,
    activeImageEditModeState,
    redrawContextValue,
  };
}
