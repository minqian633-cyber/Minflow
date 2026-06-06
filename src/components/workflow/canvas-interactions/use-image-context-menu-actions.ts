import { useCallback, type Dispatch, type MutableRefObject, type MouseEvent as ReactMouseEvent, type SetStateAction } from "react";
import { isCanvasEditableEventTarget } from "../canvas-history";
import type { WorkflowCanvasNode } from "../workflow-types";

export type ImageContextMenuState = {
  nodeId: string;
  position: { x: number; y: number };
};

type CanvasPoint = { x: number; y: number };
type ReferenceMenuState = { position: CanvasPoint; sourceNodeId: string } | null;

type UseImageContextMenuActionsOptions = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  setAddMenuPosition: Dispatch<SetStateAction<CanvasPoint | null>>;
  setReferenceMenu: Dispatch<SetStateAction<ReferenceMenuState>>;
  setImageContextMenu: Dispatch<SetStateAction<ImageContextMenuState | null>>;
};

function getFloatingMenuPosition(point: CanvasPoint, size: { width: number; height: number }) {
  const padding = 12;
  const maxX = Math.max(padding, window.innerWidth - size.width - padding);
  const maxY = Math.max(padding, window.innerHeight - size.height - padding);

  return {
    x: Math.min(Math.max(point.x, padding), maxX),
    y: Math.min(Math.max(point.y, padding), maxY),
  };
}

function getNodeIdFromEventTarget(target: EventTarget | null): string | null {
  if (!(target instanceof HTMLElement)) return null;
  return target.closest(".react-flow__node")?.getAttribute("data-id") ?? null;
}

export function useImageContextMenuActions({
  nodesRef,
  setAddMenuPosition,
  setReferenceMenu,
  setImageContextMenu,
}: UseImageContextMenuActionsOptions) {
  const closeImageContextMenu = useCallback(() => {
    setImageContextMenu(null);
  }, [setImageContextMenu]);

  const handleCanvasContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (event.target instanceof HTMLElement && event.target.closest(".mf-image-context-menu")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (isCanvasEditableEventTarget(event.target)) return;

      event.preventDefault();
      event.stopPropagation();
      setAddMenuPosition(null);
      setReferenceMenu(null);

      const nodeId = getNodeIdFromEventTarget(event.target);
      const node = nodeId ? nodesRef.current.find((currentNode) => currentNode.id === nodeId) : null;
      if (!node || node.data.kind !== "image") {
        setImageContextMenu(null);
        return;
      }

      setImageContextMenu({
        nodeId: node.id,
        position: getFloatingMenuPosition({ x: event.clientX, y: event.clientY }, { width: 224, height: 140 }),
      });
    },
    [nodesRef, setAddMenuPosition, setImageContextMenu, setReferenceMenu]
  );

  return {
    closeImageContextMenu,
    handleCanvasContextMenu,
  };
}
