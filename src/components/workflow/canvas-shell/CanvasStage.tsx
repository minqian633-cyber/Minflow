"use client";

import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  SelectionMode,
  ViewportPortal,
  type EdgeTypes,
  type NodeTypes,
  type ReactFlowProps,
  type Viewport,
} from "@xyflow/react";
import { memo, type PointerEvent as ReactPointerEvent } from "react";
import type { CanvasGroupBounds, CanvasLayoutMode } from "../canvas-groups";
import type { NodeSnapGuide } from "../node-snapping";
import type { WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "../workflow-types";
import { CanvasGroupFrame, CanvasGroupToolbar, CanvasMultiSelectToolbar, CanvasSnapGuides } from "./CanvasToolbarComponents";
import { CANVAS_MAX_ZOOM, CANVAS_MIN_ZOOM, type WorkflowTheme } from "./canvas-view-constants";

type WorkflowReactFlowHandler<Key extends keyof ReactFlowProps<WorkflowCanvasNode, WorkflowCanvasEdge>> = NonNullable<
  ReactFlowProps<WorkflowCanvasNode, WorkflowCanvasEdge>[Key]
>;

type CanvasGroupView = {
  group: WorkflowCanvasGroup;
  bounds: CanvasGroupBounds;
};

type CanvasStageProps = {
  interactionLocked: boolean;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  nodeTypes: NodeTypes;
  edgeTypes: EdgeTypes;
  onNodesChange: WorkflowReactFlowHandler<"onNodesChange">;
  onEdgesChange: WorkflowReactFlowHandler<"onEdgesChange">;
  onConnect: WorkflowReactFlowHandler<"onConnect">;
  onConnectStart: WorkflowReactFlowHandler<"onConnectStart">;
  onConnectEnd: WorkflowReactFlowHandler<"onConnectEnd">;
  onSelectionChange: WorkflowReactFlowHandler<"onSelectionChange">;
  onSelectionEnd: WorkflowReactFlowHandler<"onSelectionEnd">;
  onNodeClick: WorkflowReactFlowHandler<"onNodeClick">;
  onEdgeDoubleClick: WorkflowReactFlowHandler<"onEdgeDoubleClick">;
  onNodeDragStart: WorkflowReactFlowHandler<"onNodeDragStart">;
  onNodeDrag: WorkflowReactFlowHandler<"onNodeDrag">;
  onNodeDragStop: WorkflowReactFlowHandler<"onNodeDragStop">;
  onMoveStart: WorkflowReactFlowHandler<"onMoveStart">;
  onMoveEnd: WorkflowReactFlowHandler<"onMoveEnd">;
  onDragOver: WorkflowReactFlowHandler<"onDragOver">;
  onDrop: WorkflowReactFlowHandler<"onDrop">;
  onPaneClick: WorkflowReactFlowHandler<"onPaneClick">;
  defaultViewport: Viewport;
  groupViews: CanvasGroupView[];
  selectedGroupId: string | null;
  selectedGroup: WorkflowCanvasGroup | null;
  selectedGroupBounds: CanvasGroupBounds | null;
  selectedNodesBounds: CanvasGroupBounds | null;
  selectionDragActive: boolean;
  minimapDragPaused: boolean;
  snapGuides: NodeSnapGuide[];
  viewportZoom: number;
  minimapVisible: boolean;
  minimapNodeColor: (node: WorkflowCanvasNode) => string;
  theme: WorkflowTheme;
  gridDotColor: string;
  onSelectGroup: (groupId: string) => void;
  onStartGroupDrag: (groupId: string, pointerId: number, clientX: number, clientY: number) => void;
  onLayoutGroup: (groupId: string, mode: CanvasLayoutMode) => void;
  onRunGroup: () => void;
  onCreateGroupWorkflow: () => void | Promise<void>;
  onRenameGroup: (groupId: string, name: string) => void;
  onToggleGroupHidden: (groupId: string) => void;
  onUngroup: (groupId: string) => void;
  onCreateSelectionAsset: () => void | Promise<void>;
  onCreateSelectionGroup: () => void;
  onBatchDownloadSelection: () => void;
  onLayoutSelection: (mode: CanvasLayoutMode) => void;
};

const workflowFitViewOptions = { padding: 0.25 };
const workflowProOptions = { hideAttribution: true };
const workflowMultiSelectionKeyCode = ["Control", "Meta", "Shift"];

function CanvasStageComponent({
  interactionLocked,
  nodes,
  edges,
  nodeTypes,
  edgeTypes,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onConnectStart,
  onConnectEnd,
  onSelectionChange,
  onSelectionEnd,
  onNodeClick,
  onEdgeDoubleClick,
  onNodeDragStart,
  onNodeDrag,
  onNodeDragStop,
  onMoveStart,
  onMoveEnd,
  onDragOver,
  onDrop,
  onPaneClick,
  defaultViewport,
  groupViews,
  selectedGroupId,
  selectedGroup,
  selectedGroupBounds,
  selectedNodesBounds,
  selectionDragActive,
  minimapDragPaused,
  snapGuides,
  viewportZoom,
  minimapVisible,
  minimapNodeColor,
  theme,
  gridDotColor,
  onSelectGroup,
  onStartGroupDrag,
  onLayoutGroup,
  onRunGroup,
  onCreateGroupWorkflow,
  onRenameGroup,
  onToggleGroupHidden,
  onUngroup,
  onCreateSelectionAsset,
  onCreateSelectionGroup,
  onBatchDownloadSelection,
  onLayoutSelection,
}: CanvasStageProps) {
  return (
    <div
      className="absolute bottom-0 right-0 top-0 z-0 transition-[left] duration-500"
      style={{ left: "var(--mf-canvas-studio-sidebar-width, 80px)" }}
    >
      {/* autoPanOnSelection 默认开启：框选时指针进入画布边缘 40px 就会自动平移视口，而选框锚定在内容坐标上，
          会出现"框看着正常、却把边缘外一大片节点也选中"。关闭它，保证框选范围等于框住的节点。 */}
      <ReactFlow<WorkflowCanvasNode, WorkflowCanvasEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectStart={onConnectStart}
        onConnectEnd={onConnectEnd}
        onSelectionChange={onSelectionChange}
        onSelectionEnd={onSelectionEnd}
        onNodeClick={onNodeClick}
        onEdgeDoubleClick={onEdgeDoubleClick}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onMoveStart={onMoveStart}
        onMoveEnd={onMoveEnd}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onPaneClick={onPaneClick}
        defaultViewport={defaultViewport}
        fitViewOptions={workflowFitViewOptions}
        minZoom={CANVAS_MIN_ZOOM}
        maxZoom={CANVAS_MAX_ZOOM}
        onlyRenderVisibleElements
        zoomOnDoubleClick={false}
        nodesDraggable={!interactionLocked}
        nodesConnectable={!interactionLocked}
        elementsSelectable={!interactionLocked}
        panOnDrag={!interactionLocked}
        panOnScroll={!interactionLocked}
        zoomOnScroll={!interactionLocked}
        zoomOnPinch={!interactionLocked}
        selectionKeyCode="Control"
        multiSelectionKeyCode={workflowMultiSelectionKeyCode}
        selectionMode={SelectionMode.Partial}
        autoPanOnSelection={false}
        proOptions={workflowProOptions}
        className="h-full w-full workflow-canvas"
      >
      <ViewportPortal>
        <div className="pointer-events-none absolute left-0 top-0 z-[390]">
          {groupViews.map(({ group, bounds }) => (
            <CanvasGroupFrame
              key={group.id}
              group={group}
              bounds={bounds}
              selected={selectedGroupId === group.id}
              onSelect={() => onSelectGroup(group.id)}
              onMovePointerDown={(event: ReactPointerEvent<HTMLElement>) => {
                if (event.button !== 0 || !event.isPrimary) return;
                event.preventDefault();
                event.stopPropagation();
                onStartGroupDrag(group.id, event.pointerId, event.clientX, event.clientY);
              }}
            />
          ))}
        </div>
        <div className="pointer-events-none absolute left-0 top-0 z-[5000]">
          {!selectionDragActive && selectedGroup && selectedGroupBounds ? (
            <CanvasGroupToolbar
              key={`${selectedGroup.id}-${selectedGroup.name}-${selectedGroup.hidden ? "hidden" : "visible"}`}
              group={selectedGroup}
              bounds={selectedGroupBounds}
              onLayout={(mode) => onLayoutGroup(selectedGroup.id, mode)}
              onRunGroup={onRunGroup}
              onCreateWorkflow={onCreateGroupWorkflow}
              onRename={(name) => onRenameGroup(selectedGroup.id, name)}
              onToggleHidden={() => onToggleGroupHidden(selectedGroup.id)}
              onUngroup={() => onUngroup(selectedGroup.id)}
            />
          ) : null}
          {!selectionDragActive && !selectedGroup && selectedNodesBounds ? (
            <CanvasMultiSelectToolbar
              bounds={selectedNodesBounds}
              onCreateAsset={() => void onCreateSelectionAsset()}
              onCreateGroup={onCreateSelectionGroup}
              onBatchDownload={onBatchDownloadSelection}
              onLayout={onLayoutSelection}
            />
          ) : null}
        </div>
      </ViewportPortal>
      <Background variant={BackgroundVariant.Dots} gap={24} size={1.35} color={gridDotColor} />
      <CanvasSnapGuides guides={snapGuides} zoom={viewportZoom} />
      {minimapVisible && !minimapDragPaused ? (
        <MiniMap<WorkflowCanvasNode>
          pannable={!interactionLocked}
          zoomable={!interactionLocked}
          nodeColor={minimapNodeColor}
          maskColor={theme === "light" ? "rgba(248,250,252,0.5)" : "rgba(0,0,0,0.35)"}
          className="mf-panel mf-canvas-minimap !bottom-[42px] !left-5 !h-[80px] !w-[142px] !overflow-hidden !rounded-md !border !border-white/15 !bg-[#17181b]/88"
        />
      ) : null}
      </ReactFlow>
    </div>
  );
}

export const CanvasStage = memo(CanvasStageComponent);
