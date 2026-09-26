import { useCallback, useEffect, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from "react";
import type { NodeChange, NodeMouseHandler, OnSelectionChangeParams } from "@xyflow/react";
import type { CanvasSelectionSnapshot } from "../canvas-history";
import {
  createCanvasSelectionSnapshot,
  shouldPreserveSelectionForActiveEditMode,
  shouldRestoreActiveEditSelectionOnEmptySelection,
} from "../canvas-selection";
import type { WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "../workflow-types";

type SelectionScreenRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

type SelectionNodeScreenRect = {
  nodeId: string;
  rect: SelectionScreenRect;
};

type SelectionDragAnchor = {
  x: number;
  y: number;
};

type CanvasViewportSnapshot = {
  paneLeft: number;
  paneTop: number;
  translateX: number;
  translateY: number;
  zoom: number;
  key: string;
};

type SelectionDragContext = {
  pointerId: number;
  start: { x: number; y: number };
  current: { x: number; y: number };
  active: boolean;
  anchor: SelectionDragAnchor | null;
  viewportKey: string;
  nodeScreenRects?: SelectionNodeScreenRect[];
  lastNodeIds?: string[];
  lastEdgeIds?: string[];
};

type SelectionDragSnapshot = {
  nodeIds: string[];
  edgeIds: string[];
  changed: boolean;
};

type SelectableChange = {
  type: string;
};

type UseSelectionDragOptions = {
  activeImageEditNodeId: string | null;
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  edgesRef: MutableRefObject<WorkflowCanvasEdge[]>;
  canvasGroupsRef: MutableRefObject<WorkflowCanvasGroup[]>;
  selectionRef: MutableRefObject<CanvasSelectionSnapshot>;
  onNodesChange: (changes: NodeChange<WorkflowCanvasNode>[]) => void;
  applyCanvasSelectionState: (nodeIds: string[], edgeIds: string[]) => void;
  getBlankCanvasGroupIdAtClientPoint: (clientX: number, clientY: number) => string | null;
  startCanvasGroupDrag: (groupId: string, pointerId: number, clientX: number, clientY: number) => void;
  setSelectedNodeIds: (nodeIds: string[]) => void;
  setSelectedEdgeIds: (edgeIds: string[]) => void;
  setSelectedNodeId: (nodeId: string | null) => void;
  setSelectedGroupId: (groupId: string | null) => void;
};

// 框选期间视口可能被平移或缩放（fitView、拖拽 minimap 等），所以每次取值都重新读一次变换，
// 否则会用过期坐标判定选中节点，出现"框住 2 个却选中一大片"。
function parseViewportTransform(value: string | null | undefined) {
  const match = value?.match(/matrix\(([^)]+)\)/);
  if (!match) return null;

  const parts = match[1].split(",").map((part) => Number.parseFloat(part));
  if (parts.length !== 6 || parts.some((part) => !Number.isFinite(part))) return null;

  const [scaleX, , , scaleY, translateX, translateY] = parts;
  if (scaleX <= 0 || Math.abs(scaleX - scaleY) > 0.0001) return null;

  return { zoom: scaleX, translateX, translateY };
}

function readCanvasViewportSnapshot(): CanvasViewportSnapshot | null {
  const pane = document.querySelector<HTMLElement>(".react-flow__pane");
  const viewport = document.querySelector<HTMLElement>(".react-flow__viewport");
  if (!pane || !viewport) return null;

  const transform = parseViewportTransform(window.getComputedStyle(viewport).transform);
  if (!transform) return null;

  const paneRect = pane.getBoundingClientRect();
  return {
    paneLeft: paneRect.left,
    paneTop: paneRect.top,
    ...transform,
    key: `${transform.translateX}|${transform.translateY}|${transform.zoom}`,
  };
}

function toSelectionDragAnchor(point: { x: number; y: number }, viewport: CanvasViewportSnapshot): SelectionDragAnchor {
  return {
    x: (point.x - viewport.paneLeft - viewport.translateX) / viewport.zoom,
    y: (point.y - viewport.paneTop - viewport.translateY) / viewport.zoom,
  };
}

function getSelectionDragRect(
  selectionDrag: SelectionDragContext | null,
  viewport: CanvasViewportSnapshot | null
): SelectionScreenRect | null {
  if (!selectionDrag?.active) return null;

  const { current } = selectionDrag;
  // 起点锚定在内容坐标上：视口移动时起点跟着内容走，和 React Flow 自己画的选框保持一致。
  const start =
    selectionDrag.anchor && viewport
      ? {
          x: viewport.paneLeft + selectionDrag.anchor.x * viewport.zoom + viewport.translateX,
          y: viewport.paneTop + selectionDrag.anchor.y * viewport.zoom + viewport.translateY,
        }
      : selectionDrag.start;

  return {
    left: Math.min(start.x, current.x),
    top: Math.min(start.y, current.y),
    right: Math.max(start.x, current.x),
    bottom: Math.max(start.y, current.y),
  };
}

function doScreenRectsIntersect(
  first: { left: number; top: number; right: number; bottom: number },
  second: { left: number; top: number; right: number; bottom: number }
) {
  return first.left <= second.right && first.right >= second.left && first.top <= second.bottom && first.bottom >= second.top;
}

function getNodeElementById(nodeId: string) {
  const escapedNodeId = CSS.escape(nodeId);
  return document.querySelector<HTMLElement>(`.react-flow__node[data-id="${escapedNodeId}"]`);
}

function getNodeVisualRect(nodeElement: HTMLElement, selectedNode: WorkflowCanvasNode) {
  const baseRect = nodeElement.getBoundingClientRect();
  let left = baseRect.left;
  let top = baseRect.top;
  let right = baseRect.right;
  let bottom = baseRect.bottom;

  if (selectedNode.data.kind === "text") {
    const textArea = nodeElement.querySelector("textarea");
    if (textArea instanceof HTMLElement) {
      const textRect = textArea.getBoundingClientRect();
      left = Math.min(left, textRect.left);
      top = Math.min(top, textRect.top);
      right = Math.max(right, textRect.right);
      bottom = Math.max(bottom, textRect.bottom);
    }
  }

  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

function getNodeScreenRects(nodes: WorkflowCanvasNode[]): SelectionNodeScreenRect[] {
  const nodeScreenRects: SelectionNodeScreenRect[] = [];

  for (const node of nodes) {
    if (node.hidden) continue;

    const nodeElement = getNodeElementById(node.id);
    if (!nodeElement) continue;

    const nodeRect = getNodeVisualRect(nodeElement, node);
    if (nodeRect.width <= 0 || nodeRect.height <= 0) continue;

    nodeScreenRects.push({
      nodeId: node.id,
      rect: {
        left: nodeRect.left,
        top: nodeRect.top,
        right: nodeRect.left + nodeRect.width,
        bottom: nodeRect.top + nodeRect.height,
      },
    });
  }

  return nodeScreenRects;
}

function getNodeIdsInsideScreenRect(nodeScreenRects: SelectionNodeScreenRect[], rect: SelectionScreenRect) {
  const nodeIds: string[] = [];

  for (const nodeScreenRect of nodeScreenRects) {
    if (doScreenRectsIntersect(rect, nodeScreenRect.rect)) {
      nodeIds.push(nodeScreenRect.nodeId);
    }
  }

  return nodeIds;
}

function getEdgeIdsConnectedToSelectedNodes(edges: WorkflowCanvasEdge[], selectedNodeIds: ReadonlySet<string>) {
  const edgeIds: string[] = [];

  for (const edge of edges) {
    if (selectedNodeIds.has(edge.source) || selectedNodeIds.has(edge.target)) {
      edgeIds.push(edge.id);
    }
  }

  return edgeIds;
}

function findExactCanvasGroupIdForNodeSelection(groups: WorkflowCanvasGroup[], nodeIds: string[]) {
  if (nodeIds.length < 2) return null;

  const selectedNodeIds = new Set(nodeIds);
  return groups.find((group) => group.nodeIds.length === selectedNodeIds.size && group.nodeIds.every((nodeId) => selectedNodeIds.has(nodeId)))?.id ?? null;
}

function areStringArraysEqual(first: readonly string[] | undefined, second: readonly string[] | undefined) {
  if (first === second) return true;
  if (!first || !second || first.length !== second.length) return false;

  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) return false;
  }

  return true;
}

export function useSelectionDrag({
  activeImageEditNodeId,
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
}: UseSelectionDragOptions) {
  const [selectionDragActive, setSelectionDragActive] = useState(false);
  const selectionDragRef = useRef<SelectionDragContext | null>(null);
  const skipSelectionChangeAfterDragRef = useRef(false);
  const skipSelectionChangeAfterDragTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (skipSelectionChangeAfterDragTimerRef.current !== null) {
        window.clearTimeout(skipSelectionChangeAfterDragTimerRef.current);
        skipSelectionChangeAfterDragTimerRef.current = null;
      }
      selectionDragRef.current = null;
    },
    []
  );

  const shouldIgnoreSelectionOnlyChanges = useCallback((changes: readonly SelectableChange[]) => {
    const onlySelectionChanges = changes.every((change) => change.type === "select");
    return Boolean(selectionDragRef.current?.active && onlySelectionChanges);
  }, []);

  const getPreciseSelectionDragSnapshot = useCallback((): SelectionDragSnapshot | null => {
    const selectionDrag = selectionDragRef.current;
    if (!selectionDrag) return null;

    const viewport = readCanvasViewportSnapshot();
    const viewportKey = viewport?.key ?? "";
    if (viewportKey !== selectionDrag.viewportKey) {
      // 视口变了，缓存的节点屏幕矩形不再对应当前画面，必须重新测量。
      selectionDrag.nodeScreenRects = undefined;
      selectionDrag.viewportKey = viewportKey;
    }

    const selectionRect = getSelectionDragRect(selectionDrag, viewport);
    if (!selectionRect) return null;

    const nodeScreenRects = selectionDrag.nodeScreenRects ?? getNodeScreenRects(nodesRef.current);
    selectionDrag.nodeScreenRects = nodeScreenRects;

    const nodeIds = getNodeIdsInsideScreenRect(nodeScreenRects, selectionRect);
    if (areStringArraysEqual(selectionDrag.lastNodeIds, nodeIds) && selectionDrag.lastEdgeIds) {
      return {
        nodeIds: selectionDrag.lastNodeIds ?? nodeIds,
        edgeIds: selectionDrag.lastEdgeIds,
        changed: false,
      };
    }

    const selectedNodeIdSet = new Set(nodeIds);
    const edgeIds = getEdgeIdsConnectedToSelectedNodes(edgesRef.current, selectedNodeIdSet);
    const changed = !areStringArraysEqual(selectionDrag.lastNodeIds, nodeIds) || !areStringArraysEqual(selectionDrag.lastEdgeIds, edgeIds);
    selectionDrag.lastNodeIds = nodeIds;
    selectionDrag.lastEdgeIds = edgeIds;

    return {
      nodeIds,
      edgeIds,
      changed,
    };
  }, [edgesRef, nodesRef]);

  const handleSelectionPointerDownCapture = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button === 0 && event.isPrimary && !event.ctrlKey) {
        const target = event.target instanceof Element ? event.target : null;
        if (!target?.closest(".nodrag, .nopan, .nokey, .react-flow__node")) {
          const groupId = getBlankCanvasGroupIdAtClientPoint(event.clientX, event.clientY);
          if (groupId) {
            event.preventDefault();
            event.stopPropagation();
            startCanvasGroupDrag(groupId, event.pointerId, event.clientX, event.clientY);
            return;
          }
        }
      }

      if (event.button !== 0 || !event.ctrlKey || !event.isPrimary) return;
      if (event.target instanceof Element && event.target.closest(".nokey")) return;

      const point = { x: event.clientX, y: event.clientY };
      const viewport = readCanvasViewportSnapshot();
      selectionDragRef.current = {
        pointerId: event.pointerId,
        start: point,
        current: point,
        active: false,
        anchor: viewport ? toSelectionDragAnchor(point, viewport) : null,
        viewportKey: viewport?.key ?? "",
      };
    },
    [getBlankCanvasGroupIdAtClientPoint, startCanvasGroupDrag]
  );

  const handleSelectionPointerMoveCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const selectionDrag = selectionDragRef.current;
    if (!selectionDrag || selectionDrag.pointerId !== event.pointerId) return;

    selectionDrag.current = { x: event.clientX, y: event.clientY };
    if (!selectionDrag.active) {
      const nextActive = Math.hypot(selectionDrag.current.x - selectionDrag.start.x, selectionDrag.current.y - selectionDrag.start.y) > 1;
      selectionDrag.active = nextActive;
      if (nextActive) {
        setSelectionDragActive(true);
      }
    }
  }, []);

  const handleSelectionPointerUpCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pointerId = event.pointerId;
    window.setTimeout(() => {
      if (selectionDragRef.current?.pointerId === pointerId) {
        selectionDragRef.current = null;
        setSelectionDragActive(false);
      }
    }, 0);
  }, []);

  const handleSelectionPointerCancelCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (selectionDragRef.current?.pointerId === event.pointerId) {
      selectionDragRef.current = null;
      setSelectionDragActive(false);
    }
  }, []);

  const onSelectionEnd = useCallback(() => {
    const preciseSelection = getPreciseSelectionDragSnapshot();
    if (preciseSelection) {
      if (skipSelectionChangeAfterDragTimerRef.current !== null) {
        window.clearTimeout(skipSelectionChangeAfterDragTimerRef.current);
      }
      skipSelectionChangeAfterDragRef.current = true;
      skipSelectionChangeAfterDragTimerRef.current = window.setTimeout(() => {
        skipSelectionChangeAfterDragRef.current = false;
        skipSelectionChangeAfterDragTimerRef.current = null;
      }, 120);
      applyCanvasSelectionState(preciseSelection.nodeIds, preciseSelection.edgeIds);
    }
    selectionDragRef.current = null;
    setSelectionDragActive(false);
  }, [applyCanvasSelectionState, getPreciseSelectionDragSnapshot]);

  const onWorkflowNodesChange = useCallback(
    (changes: NodeChange<WorkflowCanvasNode>[]) => {
      if (shouldIgnoreSelectionOnlyChanges(changes)) return;

      const shouldPreserveActiveSelection = shouldPreserveSelectionForActiveEditMode(activeImageEditNodeId, changes);
      const nextChanges = shouldPreserveActiveSelection
        ? changes.map((change) =>
            change.type === "select" && change.id === activeImageEditNodeId && !change.selected
              ? { ...change, selected: true }
              : change
          )
        : changes;

      onNodesChange(nextChanges);
    },
    [activeImageEditNodeId, onNodesChange, shouldIgnoreSelectionOnlyChanges]
  );

  const onSelectionChange = useCallback(
    ({ nodes: selectedNodes, edges: selectedEdges }: OnSelectionChangeParams<WorkflowCanvasNode, WorkflowCanvasEdge>) => {
      const preciseSelection = getPreciseSelectionDragSnapshot();
      if (preciseSelection) {
        return;
      }

      if (skipSelectionChangeAfterDragRef.current) {
        skipSelectionChangeAfterDragRef.current = false;
        if (skipSelectionChangeAfterDragTimerRef.current !== null) {
          window.clearTimeout(skipSelectionChangeAfterDragTimerRef.current);
          skipSelectionChangeAfterDragTimerRef.current = null;
        }
        return;
      }

      const nodeIds = selectedNodes.map((node) => node.id);
      const edgeIds = selectedEdges.map((edge) => edge.id);
      if (shouldRestoreActiveEditSelectionOnEmptySelection(activeImageEditNodeId, nodeIds, edgeIds)) {
        const restoredNodeIds = [activeImageEditNodeId];
        const nextSelection = createCanvasSelectionSnapshot(restoredNodeIds, []);
        selectionRef.current = nextSelection;
        setSelectedNodeIds(nextSelection.selectedNodeIds);
        setSelectedEdgeIds(nextSelection.selectedEdgeIds);
        setSelectedNodeId(nextSelection.selectedNodeId);
        setSelectedGroupId(null);
        return;
      }

      const nextSelection = createCanvasSelectionSnapshot(nodeIds, edgeIds);
      selectionRef.current = nextSelection;
      setSelectedNodeIds(nextSelection.selectedNodeIds);
      setSelectedEdgeIds(nextSelection.selectedEdgeIds);
      setSelectedNodeId(nextSelection.selectedNodeId);
      setSelectedGroupId(findExactCanvasGroupIdForNodeSelection(canvasGroupsRef.current, nextSelection.selectedNodeIds));
    },
    [
      activeImageEditNodeId,
      canvasGroupsRef,
      getPreciseSelectionDragSnapshot,
      selectionRef,
      setSelectedEdgeIds,
      setSelectedGroupId,
      setSelectedNodeId,
      setSelectedNodeIds,
    ]
  );

  const onNodeClickSelection = useCallback<NodeMouseHandler<WorkflowCanvasNode>>(
    (event, node) => {
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey) return;

      const currentSelection = selectionRef.current;
      const nextNodeIds = currentSelection.selectedNodeIds.includes(node.id)
        ? currentSelection.selectedNodeIds.filter((nodeId) => nodeId !== node.id)
        : Array.from(new Set([...currentSelection.selectedNodeIds, node.id]));

      applyCanvasSelectionState(nextNodeIds, currentSelection.selectedEdgeIds);
    },
    [applyCanvasSelectionState, selectionRef]
  );

  return {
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
  };
}
