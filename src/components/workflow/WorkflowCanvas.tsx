"use client";

import { useCallback, useMemo, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from "react";
import {
  ReactFlowProvider,
  type NodeMouseHandler,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useViewport,
} from "@xyflow/react";
import { useCanvasAssetCreationDialog } from "./canvas-panels/use-canvas-asset-creation-dialog";
import { useCanvasPersistence } from "./canvas-persistence/use-canvas-persistence";
import { useWorkflowDocumentBuilder } from "./canvas-persistence/use-workflow-document-builder";
import { useCanvasProjectActions } from "./canvas-persistence/use-canvas-project-actions";
import { useCanvasModalRefresh } from "./canvas-panels/use-canvas-modal-refresh";
import { useAssetsPanel } from "./canvas-panels/use-assets-panel";
import { useWorkflowsPanel } from "./canvas-panels/use-workflows-panel";
import { useHistoryPanel } from "./canvas-panels/use-history-panel";
import { useCanvasAssetHistoryActions } from "./canvas-panels/use-asset-history-actions";
import { useWorkflowAssetCreationDialog } from "./canvas-panels/use-workflow-asset-creation-dialog";
import { useCanvasHistoryActions } from "./canvas-state/use-canvas-history-actions";
import { useCanvasSelectionActions } from "./canvas-state/use-canvas-selection-actions";
import { useCanvasSnapshotAccessors } from "./canvas-state/use-canvas-snapshot-accessors";
import { useCanvasGroupDragging } from "./canvas-interactions/use-canvas-group-dragging";
import { useEdgeReferenceConsistencyWarning } from "./canvas-interactions/use-edge-reference-consistency-warning";
import { useCanvasGroupActions } from "./canvas-interactions/use-canvas-group-actions";
import { useCanvasGroupViewState } from "./canvas-interactions/use-canvas-group-view-state";
import {
  getHiddenCanvasGroupNodeIds,
  getRenderableCanvasEdgesForGroups,
  getRenderableCanvasNodesForGroups,
} from "./canvas-interactions/canvas-group-view-helpers";
import { useEdgeMutations } from "./canvas-interactions/use-edge-mutations";
import { useNodeDragging } from "./canvas-interactions/use-node-dragging";
import { useCanvasShortcuts } from "./canvas-interactions/use-canvas-shortcuts";
import { useEdgeConnections } from "./canvas-interactions/use-edge-connections";
import { useSelectionDrag } from "./canvas-interactions/use-selection-drag";
import { useImageContextMenuActions, type ImageContextMenuState } from "./canvas-interactions/use-image-context-menu-actions";
import { useCanvasMenuActions } from "./canvas-interactions/use-canvas-menu-actions";
import { useCanvasImageInputActions } from "./canvas-interactions/use-canvas-image-input-actions";
import { useCanvasImageFocusActions } from "./canvas-interactions/use-canvas-image-focus-actions";
import { usePaneClickActions } from "./canvas-interactions/use-pane-click-actions";
import { useCanvasDropActions } from "./canvas-interactions/use-canvas-drop-actions";
import { useControlMapRuntimeInstallDialog } from "./control-map/use-control-map-runtime-install-dialog";
import { ASSET_DRAG_MIME } from "./canvas-interactions/canvas-asset-drag-helpers";
import { isEditableEventTarget } from "./canvas-interactions/canvas-editable-target-helpers";
import { readImageDimensions } from "./canvas-interactions/canvas-image-input-helpers";
import { useImageRedrawRunner } from "./canvas-operations/use-image-redraw-runner";
import { useImageEditModeActions } from "./canvas-operations/use-image-edit-mode-actions";
import { useImageCropRunner } from "./canvas-operations/use-image-crop-runner";
import { useImageOutpaintRunner } from "./canvas-operations/use-image-outpaint-runner";
import { useImageMultiAngleRunner } from "./canvas-operations/use-image-multi-angle-runner";
import { useImageGenerationRunner } from "./canvas-operations/use-image-generation-runner";
import { useAddNodeActions } from "./canvas-operations/use-add-node-actions";
import { useNodeParamActions } from "./canvas-operations/use-node-param-actions";
import { useWorkflowNodeEventListeners } from "./canvas-operations/use-workflow-node-event-listeners";
import { useCanvasImageInsertActions } from "./canvas-operations/use-canvas-image-insert-actions";
import { useWorkflowAssetInsertActions } from "./canvas-operations/use-workflow-asset-insert-actions";
import { useCodexApiImageGenerationRunner } from "./canvas-operations/use-codex-api-image-generation-runner";
import { useCodexGeneratedImageInsertActions } from "./canvas-operations/use-codex-generated-image-insert-actions";
import { useDetailPageGenerationRunner } from "./canvas-operations/use-detail-page-generation-runner";
import { useCodexImagePlaceholderActions } from "./canvas-operations/use-codex-image-placeholder-actions";
import { useNodeImageActions, type NodeImagePreviewState } from "./canvas-operations/use-node-image-actions";
import { useGeneratedImageResultCommit } from "./canvas-operations/use-generated-image-result-commit";
import { useControlMapResultCommit } from "./canvas-operations/use-control-map-result-commit";
import { useControlMapRunner } from "./canvas-operations/use-control-map-runner";
import { useWorkflowCheckActions } from "./canvas-operations/use-workflow-check-actions";
import { useWorkflowAgentNodeRunner } from "./canvas-operations/use-workflow-agent-node-runner";
import { useCanvasAgentImageReferences } from "./canvas-operations/use-canvas-agent-image-references";
import { useWorkflowImageSourceStabilizer } from "./canvas-operations/use-workflow-image-source-stabilizer";
import { REDRAW_RESULT_NODE_GAP } from "./canvas-operations/redraw-result-position-helpers";
import { useVisualReverseRunner } from "./canvas-operations/use-visual-reverse-runner";
import {
  logWorkflowImageGenerationDiagnostics,
  resolveModelImageUrl,
  resolvePixelLockSourceImageUrl,
} from "./canvas-operations/model-reference-image-helpers";
import {
  updateNodeOutputArtifacts,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
} from "./canvas-operations/workflow-node-result-helpers";
import {
  buildCancelledGenerationError,
  clearInterruptedImageGeneration,
  getImageNodeRestingStatus,
  isCancelledGenerationError,
  normalizeWorkflowRunErrorMessage,
} from "./canvas-operations/workflow-run-state-helpers";
import {
  isDetailPageScreenNode,
  isDetailPageStitchNode,
} from "./canvas-operations/detail-page-generation-helpers";
import { CanvasStage } from "./canvas-shell/CanvasStage";
import { CanvasOverlays } from "./canvas-shell/CanvasOverlays";
import { workflowCanvasEdgeTypes } from "./canvas-shell/WorkflowConnectionEdge";
import { workflowCanvasNodeTypes } from "./canvas-shell/WorkflowNodeTypes";
import type { CanvasStudioSidebarItemId } from "./canvas-shell/CanvasStudioSidebar";
import { DEFAULT_CANVAS_VIEWPORT } from "./canvas-shell/canvas-view-constants";
import { useCanvasNotice } from "./canvas-shell/use-canvas-notice";
import { useCanvasNodeViewState } from "./canvas-shell/use-canvas-node-view-state";
import { useCanvasRuntimeRefs, useCanvasRuntimeRefSync } from "./canvas-shell/use-canvas-runtime-refs";
import { useCanvasShellUiActions } from "./canvas-shell/use-canvas-shell-ui-actions";
import { useCanvasViewPreferences } from "./canvas-shell/use-canvas-view-preferences";
import { useCanvasViewportActions } from "./canvas-shell/use-canvas-viewport-actions";
import { useCanvasInteractionMode } from "./canvas-shell/use-canvas-interaction-mode";
import { WorkflowRedrawProvider } from "./redraw/redraw-context";
import type { RedrawSubmitPayload } from "./redraw/ImageRedrawOverlay";
import { useWorkflowAgent } from "./agent/use-workflow-agent";
import { API_SETTINGS_DEFAULT_MODELS, type ApiSettingsTab } from "@/lib/api-settings-defaults";
import { createCanvasHistoryState } from "./canvas-history";
import { CANVAS_LAYOUT_GAP, CODEX_RESULT_NODE_GAP, DEFAULT_CANVAS_ID, initialEdges, initialNodes } from "./canvas-core/workflow-canvas-defaults";
import { getWorkflowNodeSnapInput } from "./canvas-core/canvas-node-snap-input";
import { useCanvasObjectUrlRegistry } from "./canvas-core/use-canvas-object-url-registry";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowModal,
} from "./workflow-types";
import { pushWorkflowRoute, type WorkflowNavigation } from "./workflow-navigation";
import {
  NODE_IMAGE_REDRAW_EXIT_EVENT,
  NODE_IMAGE_REDRAW_SUBMIT_EVENT,
} from "./canvas-operations/workflow-node-event-contracts";

type WorkflowCanvasProps = {
  projectId?: string;
  initialProjectHomeOpen?: boolean;
  navigation?: WorkflowNavigation;
  onProjectHomeOpenChange?: (open: boolean) => void;
};

function findApiSettingsDefaultModel(tab: ApiSettingsTab, model: string) {
  const normalized = model.trim().toLowerCase();
  if (!normalized) return undefined;

  return API_SETTINGS_DEFAULT_MODELS[tab].find((item) => {
    return (
      item.id.toLowerCase() === normalized ||
      item.defaultModelId.toLowerCase() === normalized ||
      item.displayName.toLowerCase() === normalized
    );
  });
}

function getReasoningModelId(model: string) {
  const trimmed = model.trim();
  const defaultModel = findApiSettingsDefaultModel("chat", trimmed);
  if (defaultModel) return defaultModel.defaultModelId;

  return /^gpt[-_.a-z0-9]+$/i.test(trimmed) ? trimmed : "gpt-5.5";
}

function getReasoningModelConfigId(model: string) {
  return findApiSettingsDefaultModel("chat", model)?.id;
}

function getImageModelId(model: string) {
  const trimmed = model.trim();
  const defaultModel = findApiSettingsDefaultModel("image", trimmed);
  if (defaultModel) return defaultModel.defaultModelId;

  const normalized = trimmed.toLowerCase();
  if (normalized === "gpt image 2") return "gpt-image-2";
  if (normalized === "gpt-image-2") return "gpt-image-2";
  if (normalized === "nano banana pro") return "nano banana pro";
  if (normalized === "nano banana 2") return "nano banana 2";

  return /^gpt[-_.a-z0-9]+$/i.test(trimmed) ? trimmed : "gpt-image-2";
}

function getImageModelConfigId(model: string) {
  return findApiSettingsDefaultModel("image", getImageModelId(model))?.id ?? findApiSettingsDefaultModel("image", model)?.id;
}

function WorkflowCanvasInner({
  projectId,
  initialProjectHomeOpen = false,
  navigation,
  onProjectHomeOpenChange,
}: WorkflowCanvasProps) {
  const reactFlow = useReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>();
  const viewport = useViewport();
  const activeCanvasId = projectId ?? DEFAULT_CANVAS_ID;
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowCanvasNode>(initialNodes);
  const [edges, setEdges] = useEdgesState<WorkflowCanvasEdge>(initialEdges);
  const [canvasGroups, setCanvasGroups] = useState<WorkflowCanvasGroup[]>([]);
  const [canvasAssetRefs, setCanvasAssetRefs] = useState<WorkflowCanvasAssetRef[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [canvasHistory, setCanvasHistory] = useState(createCanvasHistoryState);
  const [activeModal, setActiveModal] = useState<WorkflowModal>(null);
  const {
    state: assetState,
    category: assetCategory,
    setCategory: setAssetCategory,
    setQuery: setAssetQuery,
    refreshAssets,
    clearAssetListCache,
  } = useAssetsPanel();
  const {
    state: workflowLibraryState,
    setActiveTab: setWorkflowLibraryTab,
    setCategory: setWorkflowLibraryCategory,
    setQuery: setWorkflowLibraryQuery,
    refreshWorkflows,
    clearWorkflowListCache,
    toggleWorkflowFavorite,
    deleteWorkflowAsset,
  } = useWorkflowsPanel();
  const {
    state: historyState,
    items: historyItems,
    selectedIds: selectedHistoryIds,
    setSelectedIds: setSelectedHistoryIds,
    setBatchMode: setHistoryBatchMode,
    setMediaType: setHistoryMediaType,
    setSort: setHistorySort,
    setZoomLevel: setHistoryZoomLevel,
    toggleBatchMode: toggleHistoryBatchMode,
    toggleSelected: toggleHistorySelected,
    clearSelected: clearSelectedHistory,
    selectAllVisible: selectAllVisibleHistory,
    invertVisibleSelection: invertVisibleHistorySelection,
    refreshHistory,
    clearHistoryListCache,
    removeHistoryItemsFromList,
  } = useHistoryPanel({ activeCanvasId });
  const [addMenuPosition, setAddMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [referenceMenu, setReferenceMenu] = useState<{ position: { x: number; y: number }; sourceNodeId: string } | null>(null);
  const [imageContextMenu, setImageContextMenu] = useState<ImageContextMenuState | null>(null);
  const [nodeImagePreview, setNodeImagePreview] = useState<NodeImagePreviewState | null>(null);
  const [workflowName, setWorkflowName] = useState("Untitled");
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [uncontrolledProjectHomeOpen, setUncontrolledProjectHomeOpen] = useState(initialProjectHomeOpen);
  const projectHomeOpen = onProjectHomeOpenChange ? initialProjectHomeOpen : uncontrolledProjectHomeOpen;
  const [activeStudioSidebarItem, setActiveStudioSidebarItem] = useState<CanvasStudioSidebarItemId>("canvas");
  const { notice, showNotice } = useCanvasNotice();
  const controlMapRuntimeInstallDialogProps = useControlMapRuntimeInstallDialog();

  const setProjectHomeOpen = useCallback(
    (open: boolean) => {
      if (onProjectHomeOpenChange) {
        onProjectHomeOpenChange(open);
        return;
      }

      setUncontrolledProjectHomeOpen(open);
    },
    [onProjectHomeOpenChange]
  );

  const projectHomeNavigation = useMemo<WorkflowNavigation | undefined>(() => {
    if (!navigation) return undefined;

    return {
      back: navigation.back,
      push: (href) => {
        setUncontrolledProjectHomeOpen(false);
        navigation.push(href);
      },
    };
  }, [navigation]);
  const {
    viewportInteractionActive,
    startViewportInteraction,
    continueViewportInteraction,
    stopViewportInteraction,
  } = useCanvasInteractionMode();
  const {
    canvasRootRef, workflowIdRef, pendingCodexReferenceNodeIdsRef, codexGenerationBeforeSnapshotByPlaceholderRef,
    nodesRef, edgesRef, canvasGroupsRef, canvasAssetRefsRef,
    selectionRef, skipNextPaneClickRef, imageGenerationControllersRef,
  } = useCanvasRuntimeRefs();
  const { trackObjectUrl: trackAssetObjectUrl } = useCanvasObjectUrlRegistry();

  const {
    edgeFlowEnabled,
    minimapVisible,
    theme,
    historyShortcutLabels,
    minimapNodeColor,
    gridDotColor,
    styledEdges,
    toggleEdgeFlow,
    toggleMinimap,
    toggleTheme,
  } = useCanvasViewPreferences({
    canvasRootRef,
    reactFlow,
    edges,
    selectedNodeIds,
    selectedEdgeIds,
  });

  const {
    clearImageEditContextMenu,
    clearGroupDragMenus,
    clearReferenceMenu,
    clearConnectStartMenus,
    openReferenceMenu,
    clearNodeDragMenus,
    clearImageFocusShortcutUi,
    clearDeletedSelectionUi,
  } = useCanvasMenuActions({
    imageContextMenu,
    setAddMenuPosition,
    setReferenceMenu,
    setImageContextMenu,
    setSelectedGroupId,
  });
  const {
    assistantOpen,
    agentImageReferences,
    selectedAgentImageReferences,
    agentContextSelectedNodeIds,
    agentContextFocusedNodeId,
    agentImageReferencesPinned,
    prepareAgentImageReferenceAttachments,
    onNodeClick: onAgentImageReferenceNodeClick,
    toggleAssistantOpen,
    pinAgentImageReferences,
    clearAgentImageReferences,
    clearAgentImageReferencePanel,
    removeAgentImageReference,
    addAgentImageReferenceFromAttachment,
    resolveAgentImageAttachmentUrl,
  } = useCanvasAgentImageReferences({
    nodes,
    selectedNodeId,
    selectedNodeIds,
    nodesRef,
    setNodes,
    setSelectedGroupId,
  });
  const {
    closeActiveModal,
    closeApiSettings,
    openAddNodeMenu,
    toggleWorkflowModal,
    selectStudioSidebarItem,
    selectCanvasGroup,
  } = useCanvasShellUiActions({
    setActiveModal,
    setActiveStudioSidebarItem,
    setApiSettingsOpen,
    setProjectHomeOpen,
    setAddMenuPosition,
    setReferenceMenu,
    setImageContextMenu,
    setSelectedGroupId,
    assistantOpen,
    toggleAssistantOpen,
    showNotice,
  });

  const {
    closeNodeImagePreview,
    getCanvasZoom,
    getWorkflowDocumentViewport,
    restoreCanvasViewport,
    screenToFlowPosition,
    setCanvasCenter,
    setCanvasViewport,
  } = useCanvasViewportActions({ reactFlow, setNodeImagePreview });

  useCanvasRuntimeRefSync({
    nodes, edges, canvasGroups, canvasAssetRefs,
    selectedNodeId, selectedNodeIds, selectedEdgeIds,
    nodesRef, edgesRef, canvasGroupsRef, canvasAssetRefsRef, selectionRef,
  });

  const { createCanvasSnapshotRef, getCurrentCanvasSnapshot, applyCanvasSnapshot } = useCanvasSnapshotAccessors({
    nodesRef, edgesRef, canvasGroupsRef, canvasAssetRefsRef, selectionRef,
    setNodes, setEdges, setCanvasGroups, setCanvasAssetRefs,
    setSelectedGroupId, setSelectedNodeId, setSelectedNodeIds, setSelectedEdgeIds,
  });

  const { commitCanvasHistory, applyCanvasStateChange, undoCanvasAction, redoCanvasAction } = useCanvasHistoryActions({
    canvasHistory,
    setCanvasHistory,
    getCurrentCanvasSnapshot,
    applyCanvasSnapshot,
    showNotice,
  });

  const { createDocument } = useWorkflowDocumentBuilder({
    projectId,
    workflowIdRef,
    workflowName,
    nodes,
    edges,
    canvasGroups,
    canvasAssetRefs,
    canvasHistory,
    getViewport: getWorkflowDocumentViewport,
  });

  const {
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
  } = useImageEditModeActions({
    nodes,
    selectedNodeIds,
    selectedEdgeIds,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setSelectedGroupId,
    setActiveModal,
    clearImageContextMenu: clearImageEditContextMenu,
    showNotice,
  });

  const { selectedNodesBounds, groupViews, selectedGroup, selectedGroupBounds } = useCanvasGroupViewState({
    canvasGroups, nodes, selectedNodeIds, selectedGroupId, getNodeSnapInput: getWorkflowNodeSnapInput,
  });

  const { closeImageContextMenu, handleCanvasContextMenu } = useImageContextMenuActions({
    nodesRef,
    setAddMenuPosition,
    setReferenceMenu,
    setImageContextMenu,
  });

  const {
    getBlankCanvasGroupIdAtClientPoint,
    createGroupFromSelection,
    renameCanvasGroup,
    ungroupCanvasGroup,
    layoutSelectedNodes,
    layoutGroupNodes,
    toggleImageNodeHighlight,
    toggleCanvasGroupHidden,
  } = useCanvasGroupActions({
    selectedNodeIds,
    canvasGroupsRef,
    nodesRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    screenToFlowPosition,
    getNodeSnapInput: getWorkflowNodeSnapInput,
    layoutGap: CANVAS_LAYOUT_GAP,
    setSelectedGroupId,
    closeImageContextMenu,
    showNotice,
  });

  const hiddenCanvasGroupNodeIds = useMemo(() => getHiddenCanvasGroupNodeIds(canvasGroups), [canvasGroups]);
  const renderedCanvasNodes = useMemo(
    () => getRenderableCanvasNodesForGroups(nodes, hiddenCanvasGroupNodeIds),
    [hiddenCanvasGroupNodeIds, nodes]
  );
  const renderedCanvasEdges = useMemo(
    () => getRenderableCanvasEdgesForGroups(styledEdges, hiddenCanvasGroupNodeIds),
    [hiddenCanvasGroupNodeIds, styledEdges]
  );

  const { startCanvasGroupDrag } = useCanvasGroupDragging({
    getCurrentCanvasSnapshot,
    commitCanvasHistory,
    setNodes,
    nodesRef,
    skipNextPaneClickRef,
    viewportZoom: viewport.zoom,
    setSelectedGroupId,
    clearGroupDragMenus,
  });

  const {
    assetCreationDialog,
    assetCreationGroup,
    assetCreationSaving,
    assetCreationStats,
    setAssetCreationGroup,
    openCanvasAssetCreationDialog,
    closeCanvasAssetCreationDialog,
    confirmCanvasAssetCreation,
  } = useCanvasAssetCreationDialog({
    activeCanvasId,
    activeModal,
    canvasAssetRefs,
    projectId,
    selectedGroupId,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearAssetListCache,
    refreshAssets,
    showNotice,
  });
  const {
    workflowCreationDialog,
    workflowCreationDialogProps,
    openWorkflowAssetCreationDialog,
  } = useWorkflowAssetCreationDialog({
    activeCanvasId,
    activeModal,
    projectId,
    selectedGroupId,
    getCurrentCanvasSnapshot,
    clearWorkflowListCache,
    refreshWorkflows,
    showNotice,
  });

  const stabilizeWorkflowImageNodeSource = useWorkflowImageSourceStabilizer({ nodesRef, setNodes });

  const { insertMediaNodeToCanvas, sendImageNodeToCanvas } = useCanvasImageInsertActions({
    nodesRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    closeImageContextMenu: clearImageEditContextMenu,
    clearInsertMenus: clearConnectStartMenus,
    getZoom: getCanvasZoom,
    normalizeWorkflowRunErrorMessage,
    screenToFlowPosition,
    setCenter: setCanvasCenter,
    showNotice,
    stabilizeWorkflowImageNodeSource,
    trackAssetObjectUrl,
  });
  const { applyWorkflowAssetToCanvas } = useWorkflowAssetInsertActions({
    activeCanvasId,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    screenToFlowPosition,
    getNodeSnapInput: getWorkflowNodeSnapInput,
    setSelectedGroupId,
    setActiveModal,
    showNotice,
  });

  useNodeImageActions({
    nodesRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    trackAssetObjectUrl,
    showNotice,
    setNodeImagePreview,
  });

  useCanvasModalRefresh({
    activeModal,
    refreshAssets,
    refreshHistory,
    refreshWorkflows,
  });

  const {
    lastSavedAt,
    setLastSavedAt,
    saveWorkflow,
    persistProjectDocumentToServer,
    projectLoadState,
    projectLoadBlocking,
    retryProjectLoad,
  } = useCanvasPersistence({
    projectId,
    workflowIdRef,
    createDocument,
    createCanvasSnapshotRef,
    applyCanvasSnapshot,
    clearInterruptedImageGeneration,
    setCanvasHistory,
    setWorkflowName,
    setViewport: setCanvasViewport,
    showNotice,
    trackAssetObjectUrl,
    autoSaveState: {
      nodes,
      edges,
      canvasGroups,
      canvasAssetRefs,
      canvasHistory,
      workflowName,
    },
  });

  const {
    fileInputRef,
    createNewProjectFromCanvas,
    deleteCurrentProject,
    exportCurrentProjectPackage,
    projectExportState,
    projectExportBlocking,
    importProjectPackageFromCanvasDrop,
    onWorkflowImportInputChange,
  } = useCanvasProjectActions({
    projectId,
    workflowName,
    workflowIdRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasSnapshot,
    applyCanvasStateChange,
    setCanvasHistory,
    setWorkflowName,
    setLastSavedAt,
    saveWorkflow,
    persistProjectDocumentToServer,
    screenToFlowPosition,
    setViewport: setCanvasViewport,
    showNotice,
    trackAssetObjectUrl,
    navigation,
  });

  const openProjectHomePanel = useCallback(() => {
    saveWorkflow(false);
    setActiveModal(null);
    setApiSettingsOpen(false);
    setAddMenuPosition(null);
    setReferenceMenu(null);
    setImageContextMenu(null);
    if (assistantOpen) toggleAssistantOpen();
    setProjectHomeOpen(true);
  }, [assistantOpen, saveWorkflow, setProjectHomeOpen, toggleAssistantOpen]);

  const exitProjectLoad = useCallback(() => {
    pushWorkflowRoute(navigation, "/canvas/projects");
  }, [navigation]);

  useEdgeReferenceConsistencyWarning({ nodes, edges });

  const { addNodeAtScreenPoint } = useAddNodeActions({
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    screenToFlowPosition,
    setAddMenuPosition,
    setReferenceMenu,
  });

  const {
    imageInputRef,
    openSelectedImagePicker,
    onImageInputChange,
    onCanvasImageDragOver,
    onCanvasImageDrop,
    onCanvasPointerMove,
  } = useCanvasImageInputActions({
    activeModal,
    selectedNodeId,
    nodesRef,
    screenToFlowPosition,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    updateNodeOutputArtifacts,
    setAddMenuPosition,
    setReferenceMenu,
    showNotice,
    isEditableEventTarget,
  });

  const { onCanvasDragOver, onCanvasDrop } = useCanvasDropActions({
    activeCanvasId,
    clearAssetListCache,
    insertMediaNodeToCanvas,
    onProjectPackageDrop: importProjectPackageFromCanvasDrop,
    onCanvasImageDragOver,
    onCanvasImageDrop,
    refreshAssets,
    showNotice,
  });

  const { createCodexGeneratingImagePlaceholder } = useCodexImagePlaceholderActions({
    createCanvasSnapshotRef,
    pendingReferenceNodeIdsRef: pendingCodexReferenceNodeIdsRef,
    generationBeforeSnapshotByPlaceholderRef: codexGenerationBeforeSnapshotByPlaceholderRef,
    getCurrentCanvasSnapshot,
    applyCanvasSnapshot,
    screenToFlowPosition,
    setCenter: setCanvasCenter,
    getZoom: getCanvasZoom,
    getNodeSnapInput: getWorkflowNodeSnapInput,
    resultNodeGap: CODEX_RESULT_NODE_GAP,
    layoutGap: CANVAS_LAYOUT_GAP,
    setAddMenuPosition,
    setReferenceMenu,
  });

  const { insertCodexGeneratedImageToCanvas } = useCodexGeneratedImageInsertActions({
    activeCanvasId,
    activeModal,
    projectId,
    defaultCanvasId: DEFAULT_CANVAS_ID,
    workflowIdRef,
    pendingReferenceNodeIdsRef: pendingCodexReferenceNodeIdsRef,
    generationBeforeSnapshotByPlaceholderRef: codexGenerationBeforeSnapshotByPlaceholderRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearHistoryListCache,
    refreshHistory,
    screenToFlowPosition,
    setCenter: setCanvasCenter,
    getZoom: getCanvasZoom,
    getNodeSnapInput: getWorkflowNodeSnapInput,
    resultNodeGap: CODEX_RESULT_NODE_GAP,
    layoutGap: CANVAS_LAYOUT_GAP,
    setAddMenuPosition,
    setReferenceMenu,
    showNotice,
    trackAssetObjectUrl,
  });

  const { runCodexApiImageGeneration } = useCodexApiImageGenerationRunner({
    activeCanvasId,
    activeModal,
    generationBeforeSnapshotByPlaceholderRef: codexGenerationBeforeSnapshotByPlaceholderRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearHistoryListCache,
    refreshHistory,
    setNodes,
    getImageModelId,
    getImageModelConfigId,
    getImageNodeRestingStatus,
    isCancelledGenerationError,
    normalizeWorkflowRunErrorMessage,
    resolveModelImageUrl,
    setAddMenuPosition,
    setReferenceMenu,
    setCenter: setCanvasCenter,
    getZoom: getCanvasZoom,
    showNotice,
    trackAssetObjectUrl,
  });

  const {
    useAssetOnCanvas,
    deleteAsset,
    uploadAsset,
    startAssetDrag,
    useHistoryItemOnCanvas,
    deleteHistoryItem,
    saveHistoryItemToAsset,
    batchDeleteHistory,
    batchDownloadHistory,
    batchSaveHistoryToAssets,
  } = useCanvasAssetHistoryActions({
    activeCanvasId,
    assetCategory,
    assetDragMime: ASSET_DRAG_MIME,
    historyItems,
    selectedHistoryIds,
    insertMediaNodeToCanvas,
    closeActiveModal,
    setCanvasAssetRefs,
    canvasAssetRefsRef,
    setSelectedHistoryIds,
    setHistoryBatchMode,
    clearAssetListCache,
    refreshAssets,
    clearHistoryListCache,
    removeHistoryItemsFromList,
    refreshHistory,
    showNotice,
  });

  const { applyCanvasSelectionState } = useCanvasSelectionActions({
    nodesRef,
    edgesRef,
    selectionRef,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setSelectedNodeId,
    setSelectedGroupId,
    setNodes,
    setEdges,
  });

  const {
    selectionDragActive,
    shouldIgnoreSelectionOnlyChanges,
    handleSelectionPointerDownCapture,
    handleSelectionPointerMoveCapture,
    handleSelectionPointerUpCapture,
    handleSelectionPointerCancelCapture,
    onWorkflowNodesChange,
    onSelectionChange,
    onSelectionEnd,
    onNodeClickSelection,
  } = useSelectionDrag({
    activeImageEditNodeId: activeImageEditModeState.activeNodeId,
    nodesRef,
    edgesRef,
    canvasGroupsRef,
    selectionRef,
    onNodesChange,
    applyCanvasSelectionState,
    getBlankCanvasGroupIdAtClientPoint,
    startCanvasGroupDrag,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setSelectedNodeId,
    setSelectedGroupId,
  });

  const { onEdgesChange, onEdgeDoubleClick, removeSelectedNodeReference, reorderSelectedNodeReferences } = useEdgeMutations({
    selectedNodeId,
    edgesRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    setEdges,
    shouldIgnoreSelectionOnlyChanges,
    showNotice,
  });

  const { onConnect, onConnectStart, onConnectEnd } = useEdgeConnections({
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearReferenceMenu,
    clearConnectStartMenus,
    openReferenceMenu,
    skipNextPaneClickRef,
    showNotice,
  });

  const { focusImageNodeOnCanvas, focusAgentImageAttachmentOnCanvas } = useCanvasImageFocusActions({
    nodesRef,
    setCenter: setCanvasCenter,
    applyCanvasSelectionState,
    showNotice,
  });

  const { nodeDragActive, snapGuides, onNodeDragStart, onNodeDrag, onNodeDragStop } = useNodeDragging({
    selectedNodeIds,
    nodesRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasSnapshot,
    applyCanvasStateChange,
    commitCanvasHistory,
    getWorkflowNodeSnapInput,
    viewportZoom: viewport.zoom,
    setNodes,
    setEdges,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    clearNodeDragMenus,
    showNotice,
  });

  const { imageContextMenuNode, selectedNode } = useCanvasNodeViewState({
    imageContextMenu,
    nodes,
    selectedNodeId,
    selectedNodeLookupPaused: nodeDragActive,
  });

  const { updateSelectedNodeParams, updateSelectedImagePromptBoxHeight } = useNodeParamActions({
    selectedNodeId,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasSnapshot,
    applyCanvasStateChange,
  });

  const { runVisualReverse } = useVisualReverseRunner({
    nodes,
    edges,
    setNodes,
    showNotice,
    getReasoningModelId,
    getReasoningModelConfigId,
    normalizeWorkflowRunErrorMessage,
    resolveModelImageUrl,
  });

  const { commitGeneratedImageResult } = useGeneratedImageResultCommit({
    setNodes,
    trackAssetObjectUrl,
    upsertNodeArtifact,
    upsertNodeHistoryEntry,
    updateNodeOutputArtifacts,
  });

  const { commitControlMapResult } = useControlMapResultCommit({
    activeCanvasId,
    activeModal,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearHistoryListCache,
    refreshHistory,
    showNotice,
    trackAssetObjectUrl,
    normalizeWorkflowRunErrorMessage,
  });

  useControlMapRunner({
    getCurrentCanvasSnapshot,
    nodesRef,
    setNodes,
    stabilizeWorkflowImageNodeSource,
    commitControlMapResult,
    showNotice,
    trackAssetObjectUrl,
    normalizeWorkflowRunErrorMessage,
  });

  const { runDetailPageScreenGeneration, runLongImageStitch } = useDetailPageGenerationRunner({
    nodes,
    edges,
    setNodes,
    showNotice,
    commitGeneratedImageResult,
    normalizeWorkflowRunErrorMessage,
    resolveModelImageUrl,
  });

  const { runImageRedraw } = useImageRedrawRunner({
    activeCanvasId,
    activeModal,
    activeRedrawNodeId,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearHistoryListCache,
    refreshHistory,
    showNotice,
    stabilizeWorkflowImageNodeSource,
    trackAssetObjectUrl,
    normalizeWorkflowRunErrorMessage,
    nodesRef,
    edgesRef,
    selectionRef,
    setNodes,
    setEdges,
    setSelectedNodeId,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setSelectedGroupId,
    setActiveRedrawNodeId,
    getImageModelId,
    getImageModelConfigId,
    resolveModelImageUrl,
    resolvePixelLockSourceImageUrl,
    readImageDimensions,
    upsertNodeArtifact,
    upsertNodeHistoryEntry,
    updateNodeOutputArtifacts,
  });

  const { runImageCrop } = useImageCropRunner({
    activeCanvasId,
    activeModal,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearHistoryListCache,
    refreshHistory,
    showNotice,
    stabilizeWorkflowImageNodeSource,
    trackAssetObjectUrl,
    normalizeWorkflowRunErrorMessage,
  });

  const { runImageExpand } = useImageOutpaintRunner({
    activeCanvasId,
    activeModal,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearHistoryListCache,
    refreshHistory,
    showNotice,
    stabilizeWorkflowImageNodeSource,
    trackAssetObjectUrl,
    readImageDimensions,
    getImageModelId,
    getImageModelConfigId,
    resultNodeGap: REDRAW_RESULT_NODE_GAP,
    normalizeWorkflowRunErrorMessage,
  });
  const { runImageMultiAngle, cancelImageMultiAngle } = useImageMultiAngleRunner({
    activeCanvasId,
    activeModal,
    imageGenerationControllersRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasSnapshot,
    clearHistoryListCache,
    refreshHistory,
    showNotice,
    stabilizeWorkflowImageNodeSource,
    trackAssetObjectUrl,
    readImageDimensions,
    getImageModelId,
    getImageModelConfigId,
    resolveModelImageUrl,
    resultNodeGap: CODEX_RESULT_NODE_GAP,
    normalizeWorkflowRunErrorMessage,
  });
  const { runImageGeneration } = useImageGenerationRunner({
    activeCanvasId,
    activeModal,
    nodes,
    edges,
    imageGenerationControllersRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    clearHistoryListCache,
    refreshHistory,
    showNotice,
    setNodes,
    isDetailPageScreenNode,
    isDetailPageStitchNode,
    runDetailPageScreenGeneration,
    runLongImageStitch,
    buildCancelledGenerationError,
    isCancelledGenerationError,
    getImageNodeRestingStatus,
    normalizeWorkflowRunErrorMessage,
    getImageModelId,
    getImageModelConfigId,
    resolveModelImageUrl,
    readImageDimensions,
    trackAssetObjectUrl,
    upsertNodeArtifact,
    upsertNodeHistoryEntry,
    updateNodeOutputArtifacts,
    logWorkflowImageGenerationDiagnostics,
  });

  const { runAgentNode, cancelAgentNode } = useWorkflowAgentNodeRunner({
    nodesRef,
    edgesRef,
    setNodes,
    normalizeWorkflowRunErrorMessage,
    showNotice,
  });

  useWorkflowNodeEventListeners({
    imageGenerationControllersRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    commitCanvasHistory,
    setNodes,
    clearInterruptedImageGeneration,
    showNotice,
    setActiveRedrawNodeId,
    setActiveExpandNodeId,
    setActiveCropNodeId,
    runImageRedraw,
    runImageExpand,
    runImageCrop,
    runAgentNode,
    cancelAgentNode,
  });

  const { runWorkflowCheck } = useWorkflowCheckActions({
    nodes,
    edges,
    selectedNodeId,
    setNodes,
    runImageGeneration,
    runVisualReverse,
    runAgentNode,
    showNotice,
  });

  const cancelAgentImageGeneration = useCallback(
    (nodeId: string) => imageGenerationControllersRef.current.get(nodeId)?.abort(),
    [imageGenerationControllersRef]
  );

  const agent = useWorkflowAgent({
    projectId,
    workflowName,
    nodes,
    edges,
    selectedNodeIds: agentContextSelectedNodeIds,
    selectedEdgeIds,
    focusedNodeId: agentContextFocusedNodeId,
    viewport,
    setNodes,
    setEdges,
    setSelectedNodeIds,
    setSelectedEdgeIds,
    setFocusedNodeId: setSelectedNodeId,
    restoreViewport: restoreCanvasViewport,
    runImageGeneration,
    cancelImageGeneration: cancelAgentImageGeneration,
    runVisualReverse,
    runLongImageStitch,
    resolveModelImageUrl,
    addNotice: showNotice,
  });

  useCanvasShortcuts({
    disabled: projectLoadBlocking || projectExportBlocking,
    selectedNodeIds,
    selectedEdgeIds,
    nodesRef,
    selectionRef,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    applyCanvasStateChange,
    undoCanvasAction,
    redoCanvasAction,
    focusImageNodeOnCanvas,
    clearImageFocusUi: clearImageFocusShortcutUi,
    clearDeletedSelectionUi,
    showNotice,
  });

  const { handlePaneClick } = usePaneClickActions({
    skipNextPaneClickRef,
    activeImageEditNodeId: activeImageEditModeState.activeNodeId,
    agentImageReferencesPinned,
    applyCanvasSelectionState,
    setSelectedGroupId,
    setAddMenuPosition,
    setReferenceMenu,
    setImageContextMenu,
    setActiveModal,
    clearAgentImageReferencePanel,
    setActiveRedrawNodeId,
  });

  const handleNodeClick = useCallback<NodeMouseHandler<WorkflowCanvasNode>>(
    (event, node) => {
      onNodeClickSelection(event, node);
      onAgentImageReferenceNodeClick(event, node);
    },
    [onAgentImageReferenceNodeClick, onNodeClickSelection]
  );

  const handleCanvasPointerUpCapture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      handleSelectionPointerUpCapture(event);
      stopViewportInteraction();
    },
    [handleSelectionPointerUpCapture, stopViewportInteraction]
  );

  const handleCanvasPointerCancelCapture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      handleSelectionPointerCancelCapture(event);
      stopViewportInteraction();
    },
    [handleSelectionPointerCancelCapture, stopViewportInteraction]
  );

  const handleCanvasWheelCapture = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      continueViewportInteraction(event.nativeEvent);
    },
    [continueViewportInteraction]
  );

  const handleRunGroup = useCallback(() => {
    showNotice("整组执行入口已预留，本阶段不会执行 AI 逻辑。");
  }, [showNotice]);

  const handleBatchDownloadSelection = useCallback(() => {
    showNotice("批量下载入口已预留，本阶段不会写入文件。");
  }, [showNotice]);

  const handleAddImageNodeAsset = useCallback(
    (nodeId: string) => {
      setImageContextMenu(null);
      void openCanvasAssetCreationDialog([nodeId]);
    },
    [openCanvasAssetCreationDialog]
  );

  const handleConfirmCanvasAssetCreation = useCallback(() => {
    void confirmCanvasAssetCreation();
  }, [confirmCanvasAssetCreation]);

  const handleLoadMoreAssets = useCallback(() => {
    void refreshAssets({ append: true });
  }, [refreshAssets]);

  const handleLoadMoreHistory = useCallback(() => {
    void refreshHistory({ append: true });
  }, [refreshHistory]);

  const handleLoadMoreWorkflows = useCallback(() => {
    void refreshWorkflows({ append: true });
  }, [refreshWorkflows]);

  const handleCloseProjectHome = useCallback(() => {
    setProjectHomeOpen(false);
  }, [setProjectHomeOpen]);

  const handleCodexSubmitImageReferences = useCallback((nodeIds: string[]) => {
    pendingCodexReferenceNodeIdsRef.current = nodeIds;
  }, [pendingCodexReferenceNodeIdsRef]);

  const assetCreationDialogProps = useMemo(
    () =>
      assetCreationStats
        ? {
            group: assetCreationGroup,
            stats: assetCreationStats,
            saving: assetCreationSaving,
            onGroupChange: setAssetCreationGroup,
            onClose: closeCanvasAssetCreationDialog,
            onConfirm: handleConfirmCanvasAssetCreation,
          }
        : null,
    [
      assetCreationGroup,
      assetCreationSaving,
      assetCreationStats,
      closeCanvasAssetCreationDialog,
      handleConfirmCanvasAssetCreation,
      setAssetCreationGroup,
    ]
  );

  const topBarProps = useMemo(
    () => ({
      workflowName,
      lastSavedAt,
      onNameChange: setWorkflowName,
      onToggleAssistant: toggleAssistantOpen,
      onOpenProjects: openProjectHomePanel,
      onCreateProject: createNewProjectFromCanvas,
      onDeleteProject: deleteCurrentProject,
      onExportProject: exportCurrentProjectPackage,
      canDeleteProject: Boolean(projectId),
      apiSettingsOpen,
      onCloseApiSettings: closeApiSettings,
    }),
    [
      apiSettingsOpen,
      closeApiSettings,
      createNewProjectFromCanvas,
      deleteCurrentProject,
      exportCurrentProjectPackage,
      lastSavedAt,
      openProjectHomePanel,
      projectId,
      setWorkflowName,
      toggleAssistantOpen,
      workflowName,
    ]
  );

  const leftDockProps = useMemo(
    () => ({
      activeModal,
      onAddClick: openAddNodeMenu,
      onOpenModal: toggleWorkflowModal,
    }),
    [activeModal, openAddNodeMenu, toggleWorkflowModal]
  );

  const studioSidebarProps = useMemo(
    () => ({
      theme,
      activeItem: activeStudioSidebarItem,
      onToggleTheme: toggleTheme,
      onSelectItem: selectStudioSidebarItem,
    }),
    [activeStudioSidebarItem, selectStudioSidebarItem, theme, toggleTheme]
  );

  const controlsProps = useMemo(
    () => ({
      edgeFlowEnabled,
      minimapVisible,
      canUndo: canvasHistory.undoStack.length > 0,
      canRedo: canvasHistory.redoStack.length > 0,
      undoShortcutLabel: historyShortcutLabels.undo,
      redoShortcutLabel: historyShortcutLabels.redo,
      onToggleEdgeFlow: toggleEdgeFlow,
      onToggleMinimap: toggleMinimap,
      onUndo: undoCanvasAction,
      onRedo: redoCanvasAction,
    }),
    [
      canvasHistory.redoStack.length,
      canvasHistory.undoStack.length,
      edgeFlowEnabled,
      historyShortcutLabels.redo,
      historyShortcutLabels.undo,
      minimapVisible,
      redoCanvasAction,
      toggleEdgeFlow,
      toggleMinimap,
      undoCanvasAction,
    ]
  );

  const promptPanelProps = useMemo(
    () => ({
      onUpdateParams: updateSelectedNodeParams,
      onRunCheck: runWorkflowCheck,
      onPickImage: openSelectedImagePicker,
      onRemoveReference: removeSelectedNodeReference,
      onReorderReferences: reorderSelectedNodeReferences,
      onUpdatePromptHeight: updateSelectedImagePromptBoxHeight,
    }),
    [
      openSelectedImagePicker,
      removeSelectedNodeReference,
      reorderSelectedNodeReferences,
      runWorkflowCheck,
      updateSelectedImagePromptBoxHeight,
      updateSelectedNodeParams,
    ]
  );

  const assetActions = useMemo(
    () => ({
      onCategoryChange: setAssetCategory,
      onQueryChange: setAssetQuery,
      onUse: useAssetOnCanvas,
      onDelete: deleteAsset,
      onUpload: uploadAsset,
      onDragStart: startAssetDrag,
      onLoadMore: handleLoadMoreAssets,
    }),
    [
      deleteAsset,
      handleLoadMoreAssets,
      setAssetCategory,
      setAssetQuery,
      startAssetDrag,
      uploadAsset,
      useAssetOnCanvas,
    ]
  );

  const historyActions = useMemo(
    () => ({
      onMediaTypeChange: setHistoryMediaType,
      onZoomChange: setHistoryZoomLevel,
      onSortChange: setHistorySort,
      onToggleBatchMode: toggleHistoryBatchMode,
      onSelectAll: selectAllVisibleHistory,
      onInvertSelected: invertVisibleHistorySelection,
      onToggleSelected: toggleHistorySelected,
      onClearSelected: clearSelectedHistory,
      onUse: useHistoryItemOnCanvas,
      onDelete: deleteHistoryItem,
      onBatchDelete: batchDeleteHistory,
      onBatchDownload: batchDownloadHistory,
      onSaveToAsset: saveHistoryItemToAsset,
      onBatchSaveToAssets: batchSaveHistoryToAssets,
      onLoadMore: handleLoadMoreHistory,
    }),
    [
      batchDeleteHistory,
      batchDownloadHistory,
      batchSaveHistoryToAssets,
      clearSelectedHistory,
      deleteHistoryItem,
      handleLoadMoreHistory,
      invertVisibleHistorySelection,
      saveHistoryItemToAsset,
      selectAllVisibleHistory,
      setHistoryMediaType,
      setHistorySort,
      setHistoryZoomLevel,
      toggleHistoryBatchMode,
      toggleHistorySelected,
      useHistoryItemOnCanvas,
    ]
  );

  const workflowActions = useMemo(
    () => ({
      workflowState: workflowLibraryState,
      onWorkflowTabChange: setWorkflowLibraryTab,
      onWorkflowCategoryChange: setWorkflowLibraryCategory,
      onWorkflowQueryChange: setWorkflowLibraryQuery,
      onApplyWorkflowAsset: applyWorkflowAssetToCanvas,
      onToggleWorkflowFavorite: toggleWorkflowFavorite,
      onDeleteWorkflowAsset: deleteWorkflowAsset,
      onLoadMoreWorkflows: handleLoadMoreWorkflows,
    }),
    [
      applyWorkflowAssetToCanvas,
      deleteWorkflowAsset,
      handleLoadMoreWorkflows,
      setWorkflowLibraryCategory,
      setWorkflowLibraryQuery,
      setWorkflowLibraryTab,
      toggleWorkflowFavorite,
      workflowLibraryState,
    ]
  );

  const workflowModalsProps = useMemo(
    () => ({
      activeModal,
      onClose: closeActiveModal,
      assetState,
      assetActions,
      historyState,
      historyActions,
      workflowActions,
    }),
    [activeModal, assetActions, assetState, closeActiveModal, historyActions, historyState, workflowActions]
  );

  const openAssistantPanelProps = useMemo(
    () => ({
      open: true,
      onToggle: toggleAssistantOpen,
      projectId,
      agent,
      imageReferences: agentImageReferences,
      implicitImageReferences: selectedAgentImageReferences,
      onCodexSubmitImageReferences: handleCodexSubmitImageReferences,
      onCodexImageGenerationStarted: createCodexGeneratingImagePlaceholder,
      onCodexImageGenerated: insertCodexGeneratedImageToCanvas,
      onCodexApiImageRequest: runCodexApiImageGeneration,
      onImageAttachmentClick: focusAgentImageAttachmentOnCanvas,
      onImageAttachmentReferenceClick: addAgentImageReferenceFromAttachment,
      onResolveImageAttachmentUrl: resolveAgentImageAttachmentUrl,
      onEditWithImageReferences: pinAgentImageReferences,
      onClearImageReferences: clearAgentImageReferences,
      onRemoveImageReference: removeAgentImageReference,
      onPrepareImageReferenceAttachments: prepareAgentImageReferenceAttachments,
    }),
    [
      agent,
      agentImageReferences,
      addAgentImageReferenceFromAttachment,
      clearAgentImageReferences,
      createCodexGeneratingImagePlaceholder,
      focusAgentImageAttachmentOnCanvas,
      handleCodexSubmitImageReferences,
      insertCodexGeneratedImageToCanvas,
      pinAgentImageReferences,
      prepareAgentImageReferenceAttachments,
      projectId,
      removeAgentImageReference,
      resolveAgentImageAttachmentUrl,
      runCodexApiImageGeneration,
      selectedAgentImageReferences,
      toggleAssistantOpen,
    ]
  );

  const closedAssistantPanelProps = useMemo(
    () => ({
      open: false,
      onToggle: toggleAssistantOpen,
      projectId,
      agent,
      imageReferences: [],
      implicitImageReferences: [],
      onCodexSubmitImageReferences: handleCodexSubmitImageReferences,
      onCodexImageGenerationStarted: createCodexGeneratingImagePlaceholder,
      onCodexImageGenerated: insertCodexGeneratedImageToCanvas,
      onCodexApiImageRequest: runCodexApiImageGeneration,
      onImageAttachmentClick: focusAgentImageAttachmentOnCanvas,
      onImageAttachmentReferenceClick: addAgentImageReferenceFromAttachment,
      onResolveImageAttachmentUrl: resolveAgentImageAttachmentUrl,
      onEditWithImageReferences: pinAgentImageReferences,
      onClearImageReferences: clearAgentImageReferences,
      onRemoveImageReference: removeAgentImageReference,
      onPrepareImageReferenceAttachments: prepareAgentImageReferenceAttachments,
    }),
    [
      clearAgentImageReferences,
      agent,
      addAgentImageReferenceFromAttachment,
      createCodexGeneratingImagePlaceholder,
      focusAgentImageAttachmentOnCanvas,
      handleCodexSubmitImageReferences,
      insertCodexGeneratedImageToCanvas,
      pinAgentImageReferences,
      prepareAgentImageReferenceAttachments,
      projectId,
      removeAgentImageReference,
      resolveAgentImageAttachmentUrl,
      runCodexApiImageGeneration,
      toggleAssistantOpen,
    ]
  );

  const assistantPanelProps = assistantOpen ? openAssistantPanelProps : closedAssistantPanelProps;
  const overlaySelectedNode = nodeDragActive ? null : selectedNode;
  const multiAngleEditorNode = activeMultiAngleNodeId
    ? nodes.find((node) => node.id === activeMultiAngleNodeId) ?? null
    : null;
  const multiAngleEditorProps = multiAngleEditorNode
    ? {
        node: multiAngleEditorNode,
        value: multiAngleEditorValue,
        onChange: setMultiAngleEditorValue,
        onGenerate: (value: typeof multiAngleEditorValue) =>
          runImageMultiAngle({ nodeId: multiAngleEditorNode.id, editorValue: value }),
        onCancel: cancelImageMultiAngle,
        resolveSourceImageUrl: resolveModelImageUrl,
        onClose: () => {
          setActiveMultiAngleNodeId(null);
        },
      }
    : null;
  const redrawWorkspaceNode = activeRedrawNodeId
    ? nodes.find((node) => node.id === activeRedrawNodeId && node.data.kind === "image") ?? null
    : null;
  const redrawWorkspaceProps = redrawWorkspaceNode
    ? {
        node: redrawWorkspaceNode,
        onClose: () => {
          window.dispatchEvent(new CustomEvent(NODE_IMAGE_REDRAW_EXIT_EVENT, { detail: { nodeId: redrawWorkspaceNode.id } }));
        },
        onUpdateParams: updateSelectedNodeParams,
        onSubmit: (payload: RedrawSubmitPayload) => {
          const completion = new Promise<void>((resolve, reject) => {
            window.dispatchEvent(
              new CustomEvent(NODE_IMAGE_REDRAW_SUBMIT_EVENT, {
                detail: {
                  nodeId: redrawWorkspaceNode.id,
                  ...payload,
                  onComplete: (result: { ok: boolean; error?: string }) => {
                    if (result.ok) {
                      resolve();
                      return;
                    }
                    reject(new Error(result.error || "局部重绘失败"));
                  },
                },
              })
            );
          });
          window.dispatchEvent(new CustomEvent(NODE_IMAGE_REDRAW_EXIT_EVENT, { detail: { nodeId: redrawWorkspaceNode.id } }));
          return completion;
        },
      }
    : null;
  const canvasInteractionActive = viewportInteractionActive || nodeDragActive || selectionDragActive;
  const canvasInteractionLocked = projectLoadBlocking || projectExportBlocking;

  return (
    <WorkflowRedrawProvider value={redrawContextValue}>
    <div
      ref={canvasRootRef}
      data-testid="workflow-canvas-root"
      data-theme={theme}
      data-multi-node-selected={selectedNodeIds.length > 1 ? "true" : undefined}
      data-selection-drag-active={selectionDragActive ? "true" : undefined}
      data-canvas-interacting={canvasInteractionActive ? "true" : undefined}
      data-project-loading={projectLoadBlocking ? projectLoadState.phase : undefined}
      data-project-exporting={projectExportState?.phase}
      className="mf-theme-root mf-workflow-canvas fixed inset-0 z-[100] overflow-hidden bg-black text-white"
      onDragOver={onCanvasDragOver}
      onDrop={onCanvasDrop}
      onPointerMove={onCanvasPointerMove}
      onPointerDownCapture={handleSelectionPointerDownCapture}
      onPointerMoveCapture={handleSelectionPointerMoveCapture}
      onPointerUpCapture={handleCanvasPointerUpCapture}
      onPointerCancelCapture={handleCanvasPointerCancelCapture}
      onWheelCapture={handleCanvasWheelCapture}
      onContextMenuCapture={handleCanvasContextMenu}
    >
      <CanvasStage
        interactionLocked={canvasInteractionLocked}
        nodes={renderedCanvasNodes}
        edges={renderedCanvasEdges}
        nodeTypes={workflowCanvasNodeTypes}
        edgeTypes={workflowCanvasEdgeTypes}
        onNodesChange={onWorkflowNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectStart={onConnectStart}
        onConnectEnd={onConnectEnd}
        onSelectionChange={onSelectionChange}
        onSelectionEnd={onSelectionEnd}
        onNodeClick={handleNodeClick}
        onEdgeDoubleClick={onEdgeDoubleClick}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onMoveStart={startViewportInteraction}
        onMoveEnd={stopViewportInteraction}
        onDragOver={onCanvasDragOver}
        onDrop={onCanvasDrop}
        onPaneClick={handlePaneClick}
        defaultViewport={DEFAULT_CANVAS_VIEWPORT}
        groupViews={groupViews}
        selectedGroupId={selectedGroupId}
        selectedGroup={selectedGroup}
        selectedGroupBounds={selectedGroupBounds}
        selectedNodesBounds={selectedNodesBounds}
        selectionDragActive={selectionDragActive}
        minimapDragPaused={canvasInteractionActive}
        snapGuides={snapGuides}
        viewportZoom={viewport.zoom}
        minimapVisible={minimapVisible}
        minimapNodeColor={minimapNodeColor}
        theme={theme}
        gridDotColor={gridDotColor}
        onSelectGroup={selectCanvasGroup}
        onStartGroupDrag={startCanvasGroupDrag}
        onLayoutGroup={layoutGroupNodes}
        onRunGroup={handleRunGroup}
        onCreateGroupWorkflow={openWorkflowAssetCreationDialog}
        onRenameGroup={renameCanvasGroup}
        onToggleGroupHidden={toggleCanvasGroupHidden}
        onUngroup={ungroupCanvasGroup}
        onCreateSelectionAsset={openCanvasAssetCreationDialog}
        onCreateSelectionGroup={createGroupFromSelection}
        onBatchDownloadSelection={handleBatchDownloadSelection}
        onLayoutSelection={layoutSelectedNodes}
      />

      <CanvasOverlays
        projectLoadBlocking={projectLoadBlocking}
        projectLoadState={projectLoadState}
        onRetryProjectLoad={retryProjectLoad}
        onExitProjectLoad={exitProjectLoad}
        projectExportState={projectExportState}
        imageContextMenu={imageContextMenu}
        imageContextMenuNode={imageContextMenuNode}
        onToggleImageNodeHighlight={toggleImageNodeHighlight}
        onSendImageNodeToCanvas={sendImageNodeToCanvas}
        onAddImageNodeAsset={handleAddImageNodeAsset}
        assetCreationDialogOpen={Boolean(assetCreationDialog)}
        assetCreationDialogProps={assetCreationDialogProps}
        workflowCreationDialogOpen={Boolean(workflowCreationDialog)}
        workflowCreationDialogProps={workflowCreationDialogProps}
        fileInputRef={fileInputRef}
        onWorkflowImportInputChange={onWorkflowImportInputChange}
        imageInputRef={imageInputRef}
        onImageInputChange={onImageInputChange}
        topBarProps={topBarProps}
        leftDockProps={leftDockProps}
        studioSidebarProps={studioSidebarProps}
        controlsProps={controlsProps}
        nodesCount={nodes.length}
        addMenuPosition={addMenuPosition}
        referenceMenu={referenceMenu}
        onAddNodeAtScreenPoint={addNodeAtScreenPoint}
        selectionDragActive={selectionDragActive}
        nodeDragActive={nodeDragActive}
        hasMultipleSelectedNodes={selectedNodeIds.length > 1}
        selectedNode={overlaySelectedNode}
        activeRedrawNodeId={activeRedrawNodeId}
        activeExpandNodeId={activeExpandNodeId}
        activeCropNodeId={activeCropNodeId}
        redrawWorkspaceProps={redrawWorkspaceProps}
        multiAngleEditorProps={multiAngleEditorProps}
        promptPanelProps={promptPanelProps}
        notice={notice}
        nodeImagePreview={nodeImagePreview}
        onCloseNodeImagePreview={closeNodeImagePreview}
        controlMapRuntimeInstallDialogProps={controlMapRuntimeInstallDialogProps}
        projectHomeOpen={projectHomeOpen}
        onCloseProjectHome={handleCloseProjectHome}
        projectNavigation={projectHomeNavigation}
        workflowModalsProps={workflowModalsProps}
        assistantPanelProps={assistantPanelProps}
      />
    </div>
    </WorkflowRedrawProvider>
  );
}

export default function WorkflowCanvas({
  projectId,
  initialProjectHomeOpen,
  navigation,
  onProjectHomeOpenChange,
}: WorkflowCanvasProps = {}) {
  return (
    <ReactFlowProvider>
      <WorkflowCanvasInner
        projectId={projectId}
        initialProjectHomeOpen={initialProjectHomeOpen}
        navigation={navigation}
        onProjectHomeOpenChange={onProjectHomeOpenChange}
      />
    </ReactFlowProvider>
  );
}
