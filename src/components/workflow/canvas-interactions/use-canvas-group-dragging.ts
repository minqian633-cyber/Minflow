import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { CanvasSnapshot } from "../canvas-history";
import type { WorkflowCanvasNode } from "../workflow-types";

type GroupDragContext = {
  pointerId: number;
  groupId: string;
  start: { x: number; y: number };
  beforeSnapshot: CanvasSnapshot;
  nodeIds: string[];
  moved: boolean;
};

type UseCanvasGroupDraggingOptions = {
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  commitCanvasHistory: (label: string, before: CanvasSnapshot, after: CanvasSnapshot) => void;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  skipNextPaneClickRef: MutableRefObject<boolean>;
  viewportZoom: number;
  setSelectedGroupId: (groupId: string | null) => void;
  clearGroupDragMenus: () => void;
};

export function useCanvasGroupDragging({
  getCurrentCanvasSnapshot,
  commitCanvasHistory,
  setNodes,
  nodesRef,
  skipNextPaneClickRef,
  viewportZoom,
  setSelectedGroupId,
  clearGroupDragMenus,
}: UseCanvasGroupDraggingOptions) {
  const groupDragRef = useRef<GroupDragContext | null>(null);

  const startCanvasGroupDrag = useCallback(
    (groupId: string, pointerId: number, clientX: number, clientY: number) => {
      const before = getCurrentCanvasSnapshot();
      const group = before.canvasGroups.find((currentGroup) => currentGroup.id === groupId);
      if (!group) return;

      const nodeIds = group.nodeIds.filter((nodeId) => before.nodes.some((node) => node.id === nodeId));
      if (nodeIds.length === 0) return;

      setSelectedGroupId(groupId);
      skipNextPaneClickRef.current = true;
      clearGroupDragMenus();

      const dragContext: GroupDragContext = {
        pointerId,
        groupId,
        start: { x: clientX, y: clientY },
        beforeSnapshot: before,
        nodeIds,
        moved: false,
      };
      groupDragRef.current = dragContext;

      const nodeIdSet = new Set(nodeIds);
      const zoom = Math.max(0.001, viewportZoom);

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const drag = groupDragRef.current;
        if (!drag || drag.pointerId !== moveEvent.pointerId || drag.groupId !== groupId) return;

        moveEvent.preventDefault();
        moveEvent.stopPropagation();

        const screenDelta = {
          x: moveEvent.clientX - drag.start.x,
          y: moveEvent.clientY - drag.start.y,
        };
        const flowDelta = {
          x: screenDelta.x / zoom,
          y: screenDelta.y / zoom,
        };
        drag.moved = drag.moved || Math.hypot(screenDelta.x, screenDelta.y) > 2;

        const nextNodes = drag.beforeSnapshot.nodes.map((node) =>
          nodeIdSet.has(node.id)
            ? {
                ...node,
                position: {
                  x: node.position.x + flowDelta.x,
                  y: node.position.y + flowDelta.y,
                },
              }
            : node
        );
        nodesRef.current = nextNodes;
        setNodes(nextNodes);
      };

      const stopGroupDrag = (stopEvent: PointerEvent) => {
        const drag = groupDragRef.current;
        if (!drag || drag.pointerId !== stopEvent.pointerId || drag.groupId !== groupId) return;

        stopEvent.preventDefault();
        stopEvent.stopPropagation();
        groupDragRef.current = null;
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", stopGroupDrag);
        window.removeEventListener("pointercancel", stopGroupDrag);

        if (!drag.moved) {
          nodesRef.current = drag.beforeSnapshot.nodes;
          setNodes(drag.beforeSnapshot.nodes);
          return;
        }
        commitCanvasHistory("移动分组", drag.beforeSnapshot, getCurrentCanvasSnapshot());
      };

      window.addEventListener("pointermove", handlePointerMove, { passive: false });
      window.addEventListener("pointerup", stopGroupDrag);
      window.addEventListener("pointercancel", stopGroupDrag);
    },
    [
      clearGroupDragMenus,
      commitCanvasHistory,
      getCurrentCanvasSnapshot,
      nodesRef,
      setNodes,
      setSelectedGroupId,
      skipNextPaneClickRef,
      viewportZoom,
    ]
  );

  return {
    startCanvasGroupDrag,
  };
}
