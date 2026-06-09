import { useCallback, type MutableRefObject } from "react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { createCanvasSelectionSnapshot } from "../canvas-selection";
import {
  createCanvasGroup,
  findWorkflowCanvasGroupForNode,
  getCanvasItemsBounds,
  layoutCanvasItems,
  type CanvasLayoutItem,
  type CanvasLayoutMode,
} from "../canvas-groups";
import type { NodeSnapInput } from "../node-snapping";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
} from "../workflow-types";

const CANVAS_GROUP_PADDING = 28;

type CreateCanvasSnapshot = (
  snapshotNodes: WorkflowCanvasNode[],
  snapshotEdges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  snapshotGroups?: WorkflowCanvasGroup[],
  snapshotAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseCanvasGroupActionsOptions = {
  selectedNodeIds: string[];
  canvasGroupsRef: MutableRefObject<WorkflowCanvasGroup[]>;
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number };
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput;
  layoutGap: number;
  setSelectedGroupId: (groupId: string | null) => void;
  closeImageContextMenu: () => void;
  showNotice: (message: string) => void;
};

function createCanvasGroupId() {
  const randomId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `canvas-group-${Date.now()}-${randomId}`;
}

function getSelectionWithoutHiddenGroupNodes(
  selection: CanvasSelectionSnapshot,
  edges: readonly WorkflowCanvasEdge[],
  hiddenNodeIds: ReadonlySet<string>
) {
  const selectedNodeIds = selection.selectedNodeIds.filter((nodeId) => !hiddenNodeIds.has(nodeId));
  const edgesById = new globalThis.Map(edges.map((edge) => [edge.id, edge]));
  const selectedEdgeIds = selection.selectedEdgeIds.filter((edgeId) => {
    const edge = edgesById.get(edgeId);
    return Boolean(edge && !hiddenNodeIds.has(edge.source) && !hiddenNodeIds.has(edge.target));
  });

  return createCanvasSelectionSnapshot(selectedNodeIds, selectedEdgeIds);
}

export function getWorkflowNodeLayoutItem(
  node: WorkflowCanvasNode,
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput
): CanvasLayoutItem {
  const snapInput = getNodeSnapInput(node);
  return {
    id: node.id,
    x: node.position.x,
    y: node.position.y,
    width: snapInput.size.width,
    height: snapInput.size.height,
  };
}

export function getWorkflowNodeCenter(
  node: WorkflowCanvasNode,
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput
) {
  const layoutItem = getWorkflowNodeLayoutItem(node, getNodeSnapInput);
  return {
    x: layoutItem.x + layoutItem.width / 2,
    y: layoutItem.y + layoutItem.height / 2,
  };
}

export function getGroupBounds(
  group: WorkflowCanvasGroup,
  nodes: WorkflowCanvasNode[],
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput,
  padding = CANVAS_GROUP_PADDING
) {
  const nodeIds = new Set(group.nodeIds);
  const groupNodes = nodes.filter((node) => nodeIds.has(node.id));
  if (groupNodes.length < 2) return null;
  return getCanvasItemsBounds(groupNodes.map((node) => getWorkflowNodeLayoutItem(node, getNodeSnapInput)), padding);
}

export function getSelectedNodesBounds(
  nodes: WorkflowCanvasNode[],
  selectedNodeIds: string[],
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput
) {
  const selectedIds = new Set(selectedNodeIds);
  return getCanvasItemsBounds(
    nodes.filter((node) => selectedIds.has(node.id)).map((node) => getWorkflowNodeLayoutItem(node, getNodeSnapInput))
  );
}

export function useCanvasGroupActions({
  selectedNodeIds,
  canvasGroupsRef,
  nodesRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  screenToFlowPosition,
  getNodeSnapInput,
  layoutGap,
  setSelectedGroupId,
  closeImageContextMenu,
  showNotice,
}: UseCanvasGroupActionsOptions) {
  const getBlankCanvasGroupIdAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const flowPoint = screenToFlowPosition({ x: clientX, y: clientY });
      const currentNodes = nodesRef.current;

      for (const group of [...canvasGroupsRef.current].reverse()) {
        const bounds = getGroupBounds(group, currentNodes, getNodeSnapInput);
        if (!bounds) continue;
        const insideGroup =
          flowPoint.x >= bounds.left &&
          flowPoint.x <= bounds.right &&
          flowPoint.y >= bounds.top &&
          flowPoint.y <= bounds.bottom;
        if (!insideGroup) continue;
        if (group.hidden) return group.id;

        const groupNodeIds = new Set(group.nodeIds);
        const insideNode = currentNodes.some((node) => {
          if (!groupNodeIds.has(node.id)) return false;
          const item = getWorkflowNodeLayoutItem(node, getNodeSnapInput);
          return (
            flowPoint.x >= item.x &&
            flowPoint.x <= item.x + item.width &&
            flowPoint.y >= item.y &&
            flowPoint.y <= item.y + item.height
          );
        });
        if (!insideNode) return group.id;
      }

      return null;
    },
    [canvasGroupsRef, getNodeSnapInput, nodesRef, screenToFlowPosition]
  );

  const createGroupFromSelection = useCallback(() => {
    const before = getCurrentCanvasSnapshot();
    const nodeIds = before.selection.selectedNodeIds.filter((nodeId) => before.nodes.some((node) => node.id === nodeId));
    if (nodeIds.length < 2) {
      showNotice("请先选中至少 2 个节点再打组。");
      return;
    }

    const existingGroup = nodeIds.map((nodeId) => findWorkflowCanvasGroupForNode(before.canvasGroups, nodeId)).find(Boolean);
    if (existingGroup) {
      showNotice("选区里有节点已经在组内，请先解组后再重新打组。");
      return;
    }

    const group = createCanvasGroup({
      id: createCanvasGroupId(),
      name: `组 ${before.canvasGroups.length + 1}`,
      nodeIds,
    });
    if (!group) return;

    applyCanvasStateChange(
      "打组",
      createCanvasSnapshotRef.current(before.nodes, before.edges, before.selection, [...before.canvasGroups, group]),
      before
    );
    setSelectedGroupId(group.id);
    showNotice("已创建分组。");
  }, [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, setSelectedGroupId, showNotice]);

  const renameCanvasGroup = useCallback(
    (groupId: string, name: string) => {
      const trimmedName = name.trim() || "未命名组";
      const before = getCurrentCanvasSnapshot();
      const group = before.canvasGroups.find((currentGroup) => currentGroup.id === groupId);
      if (!group || group.name === trimmedName) return;

      const now = new Date().toISOString();
      const nextGroups = before.canvasGroups.map((currentGroup) =>
        currentGroup.id === groupId
          ? {
              ...currentGroup,
              name: trimmedName,
              updatedAt: now,
            }
          : currentGroup
      );

      applyCanvasStateChange(
        "重命名分组",
        createCanvasSnapshotRef.current(before.nodes, before.edges, before.selection, nextGroups),
        before
      );
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot]
  );

  const ungroupCanvasGroup = useCallback(
    (groupId: string) => {
      const before = getCurrentCanvasSnapshot();
      const group = before.canvasGroups.find((currentGroup) => currentGroup.id === groupId);
      if (!group) return;

      const nextGroups = before.canvasGroups.filter((currentGroup) => currentGroup.id !== groupId);
      applyCanvasStateChange(
        "解组",
        createCanvasSnapshotRef.current(
          before.nodes,
          before.edges,
          {
            selectedNodeId: group.nodeIds[0] ?? null,
            selectedNodeIds: group.nodeIds,
            selectedEdgeIds: [],
          },
          nextGroups
        ),
        before
      );
      setSelectedGroupId(null);
      showNotice("已解组，组内节点已保留。");
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, setSelectedGroupId, showNotice]
  );

  const toggleCanvasGroupHidden = useCallback(
    (groupId: string) => {
      const before = getCurrentCanvasSnapshot();
      const group = before.canvasGroups.find((currentGroup) => currentGroup.id === groupId);
      if (!group) return;

      const nextHidden = !group.hidden;
      const now = new Date().toISOString();
      const nextGroups = before.canvasGroups.map((currentGroup) =>
        currentGroup.id === groupId
          ? {
              ...currentGroup,
              hidden: nextHidden ? true : undefined,
              updatedAt: now,
            }
          : currentGroup
      );
      const hiddenNodeIds = new Set(group.nodeIds);
      const nextSelection = nextHidden
        ? getSelectionWithoutHiddenGroupNodes(before.selection, before.edges, hiddenNodeIds)
        : before.selection;
      const nextSelectedNodeIds = new Set(nextSelection.selectedNodeIds);
      const nextSelectedEdgeIds = new Set(nextSelection.selectedEdgeIds);
      const nextNodes = nextHidden
        ? before.nodes.map((node) => {
            const selected = nextSelectedNodeIds.has(node.id);
            return node.selected === selected ? node : { ...node, selected };
          })
        : before.nodes;
      const nextEdges = nextHidden
        ? before.edges.map((edge) => {
            const selected = nextSelectedEdgeIds.has(edge.id);
            return edge.selected === selected ? edge : { ...edge, selected };
          })
        : before.edges;

      applyCanvasStateChange(
        nextHidden ? "隐藏分组" : "显示分组",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, nextSelection, nextGroups),
        before
      );
      setSelectedGroupId(groupId);
      closeImageContextMenu();
      showNotice(nextHidden ? "已隐藏分组，组内节点暂不渲染。" : "已显示分组。");
    },
    [applyCanvasStateChange, closeImageContextMenu, createCanvasSnapshotRef, getCurrentCanvasSnapshot, setSelectedGroupId, showNotice]
  );

  const layoutCanvasNodeIds = useCallback(
    (nodeIds: string[], mode: CanvasLayoutMode, label: string) => {
      const before = getCurrentCanvasSnapshot();
      const targetIds = new Set(nodeIds);
      const targetNodes = before.nodes.filter((node) => targetIds.has(node.id));
      if (targetNodes.length < 2) {
        showNotice("至少需要 2 个节点才能布局。");
        return;
      }

      const layoutItemsById = new globalThis.Map(
        layoutCanvasItems(
          targetNodes.map((node) => getWorkflowNodeLayoutItem(node, getNodeSnapInput)),
          mode,
          layoutGap
        ).map((item) => [item.id, item])
      );
      const nextNodes = before.nodes.map((node) => {
        const layoutItem = layoutItemsById.get(node.id);
        return layoutItem ? { ...node, position: { x: layoutItem.x, y: layoutItem.y } } : node;
      });

      applyCanvasStateChange(
        label,
        createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection, before.canvasGroups),
        before
      );
      showNotice("布局已更新。");
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, getNodeSnapInput, layoutGap, showNotice]
  );

  const layoutSelectedNodes = useCallback(
    (mode: CanvasLayoutMode) => {
      layoutCanvasNodeIds(selectedNodeIds, mode, "选区布局");
    },
    [layoutCanvasNodeIds, selectedNodeIds]
  );

  const layoutGroupNodes = useCallback(
    (groupId: string, mode: CanvasLayoutMode) => {
      const group = canvasGroupsRef.current.find((currentGroup) => currentGroup.id === groupId);
      if (!group) return;
      layoutCanvasNodeIds(group.nodeIds, mode, "组内布局");
    },
    [canvasGroupsRef, layoutCanvasNodeIds]
  );

  const toggleImageNodeHighlight = useCallback(
    (nodeId: string) => {
      const before = getCurrentCanvasSnapshot();
      const targetNode = before.nodes.find((node) => node.id === nodeId);
      if (!targetNode || targetNode.data.kind !== "image") return;

      const nextHighlighted = !targetNode.data.highlighted;
      const nextNodes = before.nodes.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: {
                ...node.data,
                highlighted: nextHighlighted ? true : undefined,
              },
            }
          : node
      );

      applyCanvasStateChange(
        nextHighlighted ? "高亮图片节点" : "取消图片节点高亮",
        createCanvasSnapshotRef.current(nextNodes, before.edges, before.selection),
        before
      );
      closeImageContextMenu();
      showNotice(nextHighlighted ? "已高亮显示图片节点。" : "已取消图片节点高亮。");
    },
    [applyCanvasStateChange, closeImageContextMenu, createCanvasSnapshotRef, getCurrentCanvasSnapshot, showNotice]
  );

  return {
    getBlankCanvasGroupIdAtClientPoint,
    createGroupFromSelection,
    renameCanvasGroup,
    ungroupCanvasGroup,
    toggleCanvasGroupHidden,
    layoutSelectedNodes,
    layoutGroupNodes,
    toggleImageNodeHighlight,
  };
}
