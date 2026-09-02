"use client";

import { lazy, memo, Suspense, type ChangeEventHandler, type ComponentProps, type RefObject } from "react";
import AssistantPanel from "../AssistantPanel";
import AddNodeMenu, { type AddNodeMenuAction } from "../AddNodeMenu";
import LeftDock from "../LeftDock";
import ProjectHome from "../ProjectHome";
import { AddCanvasAssetsDialog } from "../canvas-panels/AddCanvasAssetsDialog";
import { CreateWorkflowDialog } from "../canvas-panels/CreateWorkflowDialog";
import type { CanvasProjectLoadState } from "../canvas-persistence/use-canvas-persistence";
import type { CanvasProjectExportState } from "../canvas-persistence/use-canvas-project-actions";
import {
  ControlMapRuntimeInstallDialog,
  type ControlMapRuntimeInstallDialogProps,
} from "../control-map/ControlMapRuntimeInstallDialog";
import type { ImageContextMenuState } from "../canvas-interactions/use-image-context-menu-actions";
import type { NodeImagePreviewState } from "../canvas-operations/use-node-image-actions";
import type { MultiAngleEditorOverlayProps } from "../multi-angle/MultiAngleEditorOverlay";
import type { ImageRedrawWorkspaceProps } from "../redraw/ImageRedrawWorkspace";
import { ImageRedrawWorkspace } from "../redraw/ImageRedrawWorkspace";
import WorkflowModals, { WorkflowImageLightbox } from "../WorkflowModals";
import type { WorkflowCanvasNode } from "../workflow-types";
import type { WorkflowNavigation } from "../workflow-navigation";
import { CanvasControls } from "./CanvasToolbarComponents";
import { CanvasBlockingProgressOverlay } from "./CanvasBlockingProgressOverlay";
import { CanvasProjectExportOverlay } from "./CanvasProjectExportOverlay";
import { EmptyState } from "./EmptyState";
import { ImageNodeContextMenu } from "./ImageNodeContextMenu";
import { PromptPanelAnchor } from "./PromptPanelAnchor";
import { CanvasStudioSidebar } from "./CanvasStudioSidebar";
import { TopBar } from "./CanvasTopBar";

type CanvasPoint = { x: number; y: number };
type ReferenceMenuState = {
  position: CanvasPoint;
  sourceNodeId: string;
} | null;

const LazyMultiAngleEditorOverlay = lazy(async () => {
  const editorModule = await import("../multi-angle/MultiAngleEditorOverlay");
  return { default: editorModule.MultiAngleEditorOverlay };
});

type CanvasOverlaysProps = {
  projectLoadBlocking: boolean;
  projectLoadState: CanvasProjectLoadState;
  onRetryProjectLoad: () => void;
  onExitProjectLoad: () => void;
  projectExportState: CanvasProjectExportState | null;
  imageContextMenu: ImageContextMenuState | null;
  imageContextMenuNode: WorkflowCanvasNode | null;
  onToggleImageNodeHighlight: (nodeId: string) => void;
  onSendImageNodeToCanvas: (nodeId: string) => Promise<void> | void;
  onAddImageNodeAsset: (nodeId: string) => Promise<void> | void;
  assetCreationDialogOpen: boolean;
  assetCreationDialogProps: ComponentProps<typeof AddCanvasAssetsDialog> | null;
  workflowCreationDialogOpen: boolean;
  workflowCreationDialogProps: ComponentProps<typeof CreateWorkflowDialog> | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  onWorkflowImportInputChange: ChangeEventHandler<HTMLInputElement>;
  imageInputRef: RefObject<HTMLInputElement | null>;
  onImageInputChange: ChangeEventHandler<HTMLInputElement>;
  topBarProps: ComponentProps<typeof TopBar>;
  leftDockProps: ComponentProps<typeof LeftDock>;
  studioSidebarProps: ComponentProps<typeof CanvasStudioSidebar>;
  controlsProps: ComponentProps<typeof CanvasControls>;
  nodesCount: number;
  addMenuPosition: CanvasPoint | null;
  referenceMenu: ReferenceMenuState;
  onAddNodeAtScreenPoint: (kind: AddNodeMenuAction, screenPoint?: CanvasPoint, referenceSourceId?: string) => void;
  selectionDragActive: boolean;
  nodeDragActive: boolean;
  hasMultipleSelectedNodes: boolean;
  selectedNode: WorkflowCanvasNode | null;
  activeRedrawNodeId: string | null;
  activeExpandNodeId: string | null;
  activeCropNodeId: string | null;
  redrawWorkspaceProps: ImageRedrawWorkspaceProps | null;
  multiAngleEditorProps: MultiAngleEditorOverlayProps | null;
  promptPanelProps: Omit<ComponentProps<typeof PromptPanelAnchor>, "selectedNode">;
  notice: string | null;
  nodeImagePreview: NodeImagePreviewState | null;
  onCloseNodeImagePreview: () => void;
  controlMapRuntimeInstallDialogProps: ControlMapRuntimeInstallDialogProps | null;
  workflowModalsProps: ComponentProps<typeof WorkflowModals>;
  assistantPanelProps: ComponentProps<typeof AssistantPanel>;
  projectHomeOpen: boolean;
  onCloseProjectHome: () => void;
  projectNavigation?: WorkflowNavigation;
};

function CanvasOverlaysComponent({
  projectLoadBlocking,
  projectLoadState,
  onRetryProjectLoad,
  onExitProjectLoad,
  projectExportState,
  imageContextMenu,
  imageContextMenuNode,
  onToggleImageNodeHighlight,
  onSendImageNodeToCanvas,
  onAddImageNodeAsset,
  assetCreationDialogOpen,
  assetCreationDialogProps,
  workflowCreationDialogOpen,
  workflowCreationDialogProps,
  fileInputRef,
  onWorkflowImportInputChange,
  imageInputRef,
  onImageInputChange,
  topBarProps,
  leftDockProps,
  studioSidebarProps,
  controlsProps,
  nodesCount,
  addMenuPosition,
  referenceMenu,
  onAddNodeAtScreenPoint,
  selectionDragActive,
  nodeDragActive,
  hasMultipleSelectedNodes,
  selectedNode,
  activeRedrawNodeId,
  activeExpandNodeId,
  activeCropNodeId,
  redrawWorkspaceProps,
  multiAngleEditorProps,
  promptPanelProps,
  notice,
  nodeImagePreview,
  onCloseNodeImagePreview,
  controlMapRuntimeInstallDialogProps,
  workflowModalsProps,
  assistantPanelProps,
  projectHomeOpen,
  onCloseProjectHome,
  projectNavigation,
}: CanvasOverlaysProps) {
  const shouldShowPromptPanel = Boolean(
    !selectionDragActive &&
    !nodeDragActive &&
    !hasMultipleSelectedNodes &&
    selectedNode &&
    selectedNode.data.kind === "image" &&
    selectedNode.id !== activeRedrawNodeId &&
    selectedNode.id !== activeExpandNodeId &&
    selectedNode.id !== activeCropNodeId &&
    selectedNode.id !== multiAngleEditorProps?.node.id
  );

  return (
    <>
      {imageContextMenu && imageContextMenuNode ? (
        <ImageNodeContextMenu
          position={imageContextMenu.position}
          highlighted={Boolean(imageContextMenuNode.data.highlighted)}
          onToggleHighlight={() => onToggleImageNodeHighlight(imageContextMenuNode.id)}
          onSendToCanvas={() => void onSendImageNodeToCanvas(imageContextMenuNode.id)}
          onAddAsset={() => void onAddImageNodeAsset(imageContextMenuNode.id)}
        />
      ) : null}
      {assetCreationDialogOpen && assetCreationDialogProps ? (
        <AddCanvasAssetsDialog {...assetCreationDialogProps} />
      ) : null}
      {workflowCreationDialogOpen && workflowCreationDialogProps ? (
        <CreateWorkflowDialog {...workflowCreationDialogProps} />
      ) : null}

      <div
        className="mf-canvas-glow pointer-events-none absolute bottom-0 right-0 top-0 bg-[radial-gradient(circle_at_97%_93%,rgba(42,255,190,0.16),transparent_9%),radial-gradient(circle_at_44%_66%,rgba(34,211,180,0.06),transparent_18%)] transition-[left] duration-500"
        style={{ left: "var(--mf-canvas-studio-sidebar-width, 80px)" }}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={onWorkflowImportInputChange}
      />
      <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={onImageInputChange} />
      <CanvasStudioSidebar {...studioSidebarProps} />
      <TopBar {...topBarProps} />
      {projectHomeOpen ? <ProjectHome variant="canvas-overlay" onBack={onCloseProjectHome} navigation={projectNavigation} /> : null}
      <LeftDock {...leftDockProps} />
      <CanvasControls {...controlsProps} />
      {nodesCount === 0 && !projectLoadBlocking ? (
        <EmptyState onAddNode={(kind) => onAddNodeAtScreenPoint(kind)} />
      ) : null}
      {addMenuPosition ? (
        <AddNodeMenu position={addMenuPosition} onAddNode={(kind) => onAddNodeAtScreenPoint(kind, addMenuPosition)} />
      ) : null}
      {referenceMenu ? (
        <AddNodeMenu
          position={referenceMenu.position}
          variant="reference"
          onAddNode={(kind) => onAddNodeAtScreenPoint(kind, referenceMenu.position, referenceMenu.sourceNodeId)}
        />
      ) : null}
      {shouldShowPromptPanel && selectedNode ? <PromptPanelAnchor selectedNode={selectedNode} {...promptPanelProps} /> : null}
      {multiAngleEditorProps ? (
        <Suspense
          fallback={
            <div className="absolute inset-0 z-[1850] flex items-center justify-center bg-black/68 p-6 text-sm text-zinc-400 backdrop-blur-sm">
              正在加载 3D 多角度编辑器…
            </div>
          }
        >
          <LazyMultiAngleEditorOverlay {...multiAngleEditorProps} />
        </Suspense>
      ) : null}
      {redrawWorkspaceProps ? <ImageRedrawWorkspace {...redrawWorkspaceProps} /> : null}
      {notice ? (
        <div className="absolute left-1/2 top-20 z-50 -translate-x-1/2 rounded-full border border-white/10 bg-[#202123]/95 px-5 py-2 text-sm text-zinc-100 shadow-[0_18px_50px_rgba(0,0,0,0.45)] backdrop-blur">
          {notice}
        </div>
      ) : null}
      {nodeImagePreview ? (
        <WorkflowImageLightbox
          key={nodeImagePreview.imageUrl}
          testId="workflow-node-image-preview"
          imageUrl={nodeImagePreview.imageUrl}
          title={nodeImagePreview.title}
          width={nodeImagePreview.width}
          height={nodeImagePreview.height}
          onClose={onCloseNodeImagePreview}
        />
      ) : null}
      {controlMapRuntimeInstallDialogProps ? (
        <ControlMapRuntimeInstallDialog {...controlMapRuntimeInstallDialogProps} />
      ) : null}
      <WorkflowModals {...workflowModalsProps} />
      <AssistantPanel {...assistantPanelProps} />
      {projectLoadBlocking ? (
        <CanvasBlockingProgressOverlay
          state={projectLoadState}
          onRetry={onRetryProjectLoad}
          onExit={onExitProjectLoad}
        />
      ) : null}
      {projectExportState ? <CanvasProjectExportOverlay state={projectExportState} /> : null}
    </>
  );
}

function areWorkflowModalsPropsEqual(
  previous: CanvasOverlaysProps["workflowModalsProps"],
  next: CanvasOverlaysProps["workflowModalsProps"]
) {
  if (!previous.activeModal && !next.activeModal) return previous.onClose === next.onClose;
  return previous === next;
}

function areAssistantPanelPropsEqual(
  previous: CanvasOverlaysProps["assistantPanelProps"],
  next: CanvasOverlaysProps["assistantPanelProps"]
) {
  if (!previous.open && !next.open) {
    return previous.onToggle === next.onToggle && previous.projectId === next.projectId;
  }
  return previous === next;
}

function areCanvasOverlaysPropsEqual(previous: CanvasOverlaysProps, next: CanvasOverlaysProps) {
  return (
    previous.projectLoadBlocking === next.projectLoadBlocking &&
    previous.projectLoadState === next.projectLoadState &&
    previous.onRetryProjectLoad === next.onRetryProjectLoad &&
    previous.onExitProjectLoad === next.onExitProjectLoad &&
    previous.projectExportState === next.projectExportState &&
    previous.imageContextMenu === next.imageContextMenu &&
    previous.imageContextMenuNode === next.imageContextMenuNode &&
    previous.onToggleImageNodeHighlight === next.onToggleImageNodeHighlight &&
    previous.onSendImageNodeToCanvas === next.onSendImageNodeToCanvas &&
    previous.onAddImageNodeAsset === next.onAddImageNodeAsset &&
    previous.assetCreationDialogOpen === next.assetCreationDialogOpen &&
    previous.assetCreationDialogProps === next.assetCreationDialogProps &&
    previous.workflowCreationDialogOpen === next.workflowCreationDialogOpen &&
    previous.workflowCreationDialogProps === next.workflowCreationDialogProps &&
    previous.fileInputRef === next.fileInputRef &&
    previous.onWorkflowImportInputChange === next.onWorkflowImportInputChange &&
    previous.imageInputRef === next.imageInputRef &&
    previous.onImageInputChange === next.onImageInputChange &&
    previous.topBarProps === next.topBarProps &&
    previous.leftDockProps === next.leftDockProps &&
    previous.studioSidebarProps === next.studioSidebarProps &&
    previous.controlsProps === next.controlsProps &&
    previous.nodesCount === next.nodesCount &&
    previous.addMenuPosition === next.addMenuPosition &&
    previous.referenceMenu === next.referenceMenu &&
    previous.onAddNodeAtScreenPoint === next.onAddNodeAtScreenPoint &&
    previous.selectionDragActive === next.selectionDragActive &&
    previous.nodeDragActive === next.nodeDragActive &&
    previous.hasMultipleSelectedNodes === next.hasMultipleSelectedNodes &&
    previous.selectedNode === next.selectedNode &&
    previous.activeRedrawNodeId === next.activeRedrawNodeId &&
    previous.activeExpandNodeId === next.activeExpandNodeId &&
    previous.activeCropNodeId === next.activeCropNodeId &&
    previous.redrawWorkspaceProps === next.redrawWorkspaceProps &&
    previous.multiAngleEditorProps === next.multiAngleEditorProps &&
    previous.promptPanelProps === next.promptPanelProps &&
    previous.notice === next.notice &&
    previous.nodeImagePreview === next.nodeImagePreview &&
    previous.onCloseNodeImagePreview === next.onCloseNodeImagePreview &&
    previous.controlMapRuntimeInstallDialogProps === next.controlMapRuntimeInstallDialogProps &&
    previous.projectHomeOpen === next.projectHomeOpen &&
    previous.onCloseProjectHome === next.onCloseProjectHome &&
    previous.projectNavigation === next.projectNavigation &&
    areWorkflowModalsPropsEqual(previous.workflowModalsProps, next.workflowModalsProps) &&
    areAssistantPanelPropsEqual(previous.assistantPanelProps, next.assistantPanelProps)
  );
}

export const CanvasOverlays = memo(CanvasOverlaysComponent, areCanvasOverlaysPropsEqual);
