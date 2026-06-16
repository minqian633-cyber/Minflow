import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { OnNodeDrag } from "@xyflow/react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import {
  calculateNodeSnap,
  createNodeSnapTargets,
  type NodeSnapBounds,
  type NodeSnapGuide,
  type NodeSnapInput,
  type NodeSnapPosition,
} from "../node-snapping";
import { syncNodeReferencesWithEdges, syncTextModeWithReferences } from "../workflow-reference-sync";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowNodeReference,
} from "../workflow-types";

type AltDragDuplicateSnapshot = {
  activeNodeId: string;
  beforeSnapshot: CanvasSnapshot;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  idMap: globalThis.Map<string, string>;
  originalPositions: globalThis.Map<string, NodeSnapPosition>;
  sourceNodeByDuplicatedId: globalThis.Map<string, WorkflowCanvasNode>;
  duplicatedNodeIdSet: Set<string>;
  duplicatedNodeIds: string[];
  duplicatedEdgeIds: string[];
  lastDelta: { x: number; y: number };
};

type NodeSnapDragContext = {
  activeNodeId: string;
  movingNodeInput: NodeSnapInput;
  targetBounds: NodeSnapBounds[];
  lastSnappedPosition?: NodeSnapPosition;
  lastGuideSignature?: string;
};

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseNodeDraggingOptions = {
  selectedNodeIds: string[];
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  commitCanvasHistory: (label: string, before: CanvasSnapshot, after: CanvasSnapshot) => void;
  getWorkflowNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput;
  viewportZoom: number;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  setEdges: Dispatch<SetStateAction<WorkflowCanvasEdge[]>>;
  setSelectedNodeId: (nodeId: string | null) => void;
  setSelectedNodeIds: (nodeIds: string[]) => void;
  setSelectedEdgeIds: (edgeIds: string[]) => void;
  clearNodeDragMenus: () => void;
  showNotice: (message: string) => void;
};

function cloneWorkflowReferences(references: WorkflowNodeReference[]): WorkflowNodeReference[] {
  return references.map((reference) => ({ ...reference }));
}

function buildCopiedWorkflowNodes(params: {
  sourceNodes: WorkflowCanvasNode[];
  idMap: ReadonlyMap<string, string>;
  positionDelta?: { x: number; y: number };
}) {
  return params.sourceNodes.map((sourceNode) =>
    syncTextModeWithReferences(
      {
        ...sourceNode,
        id: params.idMap.get(sourceNode.id) ?? sourceNode.id,
        selected: true,
        position: {
          x: sourceNode.position.x + (params.positionDelta?.x ?? 0),
          y: sourceNode.position.y + (params.positionDelta?.y ?? 0),
        },
        data: {
          ...sourceNode.data,
          params: { ...sourceNode.data.params },
          references: [],
          suggestions: sourceNode.data.suggestions.map((suggestion) => ({ ...suggestion })),
        },
      },
      []
    )
  );
}

function getNodeSnapGuideSignature(guides: NodeSnapGuide[]) {
  if (guides.length === 0) return "";
  return guides.map((guide) => `${guide.orientation}:${guide.position}:${guide.start}:${guide.end}`).join("|");
}

function areNodePositionsEqual(first: NodeSnapPosition, second: NodeSnapPosition) {
  return Math.abs(first.x - second.x) < 0.01 && Math.abs(first.y - second.y) < 0.01;
}

function updateSingleNodePosition(nodes: WorkflowCanvasNode[], nodeId: string, position: NodeSnapPosition) {
  const nodeIndex = nodes.findIndex((currentNode) => currentNode.id === nodeId);
  if (nodeIndex < 0) return nodes;

  const currentNode = nodes[nodeIndex];
  if (areNodePositionsEqual(currentNode.position, position)) return nodes;

  const nextNodes = nodes.slice();
  nextNodes[nodeIndex] = {
    ...currentNode,
    position,
  };
  return nextNodes;
}

export function useNodeDragging({
  selectedNodeIds,
  nodesRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasSnapshot,
  applyCanvasStateChange,
  commitCanvasHistory,
  getWorkflowNodeSnapInput,
  viewportZoom,
  setNodes,
  setEdges,
  setSelectedNodeId,
  setSelectedNodeIds,
  setSelectedEdgeIds,
  clearNodeDragMenus,
  showNotice,
}: UseNodeDraggingOptions) {
  const [snapGuides, setSnapGuides] = useState<NodeSnapGuide[]>([]);
  const [nodeDragActive, setNodeDragActive] = useState(false);
  const nodeDragSnapshotRef = useRef<CanvasSnapshot | null>(null);
  const nodeSnapDragRef = useRef<NodeSnapDragContext | null>(null);
  const altDragDuplicateRef = useRef<AltDragDuplicateSnapshot | null>(null);

  const onNodeDragStart = useCallback<OnNodeDrag<WorkflowCanvasNode>>(
    (event, node) => {
      setNodeDragActive(true);
      const isPrimaryPointerDrag = "button" in event ? event.button === 0 : true;
      if (!event.altKey || !isPrimaryPointerDrag) {
        altDragDuplicateRef.current = null;
        const beforeSnapshot = getCurrentCanvasSnapshot();
        nodeDragSnapshotRef.current = beforeSnapshot;
        const draggedNodeIds = beforeSnapshot.selection.selectedNodeIds.includes(node.id)
          ? beforeSnapshot.selection.selectedNodeIds
          : [node.id];

        if (draggedNodeIds.length === 1) {
          const draggedNodeIdSet = new Set(draggedNodeIds);
          const snapInputs = beforeSnapshot.nodes.map(getWorkflowNodeSnapInput);
          const movingNodeInput = snapInputs.find((snapInput) => snapInput.id === node.id) ?? getWorkflowNodeSnapInput(node);
          nodeSnapDragRef.current = {
            activeNodeId: node.id,
            movingNodeInput,
            targetBounds: createNodeSnapTargets(snapInputs, draggedNodeIdSet),
          };
        } else {
          nodeSnapDragRef.current = null;
          setSnapGuides([]);
        }
        return;
      }

      nodeDragSnapshotRef.current = null;
      nodeSnapDragRef.current = null;
      setSnapGuides([]);
      const beforeSnapshot = getCurrentCanvasSnapshot();
      const nodeIds = selectedNodeIds.includes(node.id) ? selectedNodeIds : [node.id];
      const selectedIds = new Set(nodeIds);
      const snapshotNodes = beforeSnapshot.nodes.filter((currentNode) => selectedIds.has(currentNode.id));

      if (snapshotNodes.length === 0) {
        altDragDuplicateRef.current = null;
        setNodeDragActive(false);
        return;
      }

      const timestamp = Date.now();
      const idMap = new globalThis.Map(snapshotNodes.map((snapshotNode, index) => [snapshotNode.id, `${snapshotNode.data.kind}-${timestamp}-${index}`]));
      const duplicatedNodeIds = snapshotNodes.map((snapshotNode) => idMap.get(snapshotNode.id)).filter((id): id is string => Boolean(id));
      const snapshotEdges = beforeSnapshot.edges
        .filter((edge) => selectedIds.has(edge.source) && selectedIds.has(edge.target))
        .map((edge) => ({ ...edge, selected: false }));
      const duplicatedEdges: WorkflowCanvasEdge[] = snapshotEdges.map((edge, index) => ({
        ...edge,
        id: `edge-${idMap.get(edge.source)}-${idMap.get(edge.target)}-${timestamp}-${index}`,
        source: idMap.get(edge.source) ?? edge.source,
        target: idMap.get(edge.target) ?? edge.target,
        selected: false,
      }));
      const duplicatedNodes = syncNodeReferencesWithEdges(
        buildCopiedWorkflowNodes({
          sourceNodes: snapshotNodes,
          idMap,
        }),
        duplicatedEdges
      );
      const originalPositions = new globalThis.Map(snapshotNodes.map((snapshotNode) => [snapshotNode.id, snapshotNode.position]));
      const sourceNodeByDuplicatedId = new globalThis.Map<string, WorkflowCanvasNode>();
      for (const snapshotNode of snapshotNodes) {
        const duplicatedId = idMap.get(snapshotNode.id);
        if (duplicatedId) sourceNodeByDuplicatedId.set(duplicatedId, snapshotNode);
      }

      altDragDuplicateRef.current = {
        activeNodeId: node.id,
        beforeSnapshot,
        nodes: snapshotNodes.map((currentNode) => ({
          ...currentNode,
          position: { ...currentNode.position },
          selected: false,
          data: {
            ...currentNode.data,
            params: { ...currentNode.data.params },
            references: cloneWorkflowReferences(currentNode.data.references ?? []),
            suggestions: currentNode.data.suggestions.map((suggestion) => ({ ...suggestion })),
          },
        })),
        edges: snapshotEdges,
        idMap,
        originalPositions,
        sourceNodeByDuplicatedId,
        duplicatedNodeIdSet: new Set(duplicatedNodeIds),
        duplicatedNodeIds,
        duplicatedEdgeIds: duplicatedEdges.map((edge) => edge.id),
        lastDelta: { x: 0, y: 0 },
      };

      setNodes((current) => [
        ...current.map((currentNode) => (selectedIds.has(currentNode.id) ? { ...currentNode, selected: false, position: { ...currentNode.position } } : currentNode)),
        ...duplicatedNodes,
      ]);
      setEdges((current) => [...current.map((edge) => ({ ...edge, selected: false })), ...duplicatedEdges]);
      setSelectedNodeId(duplicatedNodeIds[0] ?? null);
      setSelectedNodeIds(duplicatedNodeIds);
      setSelectedEdgeIds([]);
      clearNodeDragMenus();
    },
    [
      clearNodeDragMenus,
      getCurrentCanvasSnapshot,
      getWorkflowNodeSnapInput,
      selectedNodeIds,
      setEdges,
      setNodes,
      setSelectedEdgeIds,
      setSelectedNodeId,
      setSelectedNodeIds,
    ]
  );

  const onNodeDrag = useCallback<OnNodeDrag<WorkflowCanvasNode>>(
    (event, node) => {
      const snapshot = altDragDuplicateRef.current;
      if (!snapshot) {
        const snapContext = nodeSnapDragRef.current;
        if (!snapContext || snapContext.activeNodeId !== node.id || event.altKey) {
          if (snapContext) {
            snapContext.lastSnappedPosition = undefined;
            if (snapContext.lastGuideSignature) {
              snapContext.lastGuideSignature = "";
              setSnapGuides([]);
            }
          }
          return;
        }

        const snapResult = calculateNodeSnap(
          {
            ...snapContext.movingNodeInput,
            position: node.position,
          },
          snapContext.targetBounds,
          viewportZoom
        );
        snapContext.lastSnappedPosition = snapResult.guides.length > 0 ? snapResult.position : undefined;
        const guideSignature = getNodeSnapGuideSignature(snapResult.guides);
        if (guideSignature !== snapContext.lastGuideSignature) {
          snapContext.lastGuideSignature = guideSignature;
          setSnapGuides(snapResult.guides);
        }

        if (Math.abs(snapResult.offset.x) < 0.01 && Math.abs(snapResult.offset.y) < 0.01) return;

        setNodes((current) => {
          const nextNodes = updateSingleNodePosition(current, node.id, snapResult.position);
          if (nextNodes === current) return current;
          nodesRef.current = nextNodes;
          return nextNodes;
        });
        return;
      }

      const activeStartNode = snapshot.nodes.find((snapshotNode) => snapshotNode.id === snapshot.activeNodeId);
      if (!activeStartNode) return;

      const delta = {
        x: node.position.x - activeStartNode.position.x,
        y: node.position.y - activeStartNode.position.y,
      };
      snapshot.lastDelta = delta;

      setNodes((current) =>
        current.map((currentNode) => {
          const originalPosition = snapshot.originalPositions.get(currentNode.id);
          if (originalPosition) {
            return { ...currentNode, selected: false, position: { ...originalPosition } };
          }

          if (snapshot.duplicatedNodeIdSet.has(currentNode.id)) {
            const sourceNode = snapshot.sourceNodeByDuplicatedId.get(currentNode.id);
            return sourceNode
              ? {
                  ...currentNode,
                  selected: true,
                  position: {
                    x: sourceNode.position.x + delta.x,
                    y: sourceNode.position.y + delta.y,
                  },
                }
              : currentNode;
          }

          return currentNode;
        })
      );
    },
    [nodesRef, setNodes, viewportZoom]
  );

  const onNodeDragStop = useCallback<OnNodeDrag<WorkflowCanvasNode>>(
    (_event, node) => {
      setNodeDragActive(false);
      const snapshot = altDragDuplicateRef.current;
      altDragDuplicateRef.current = null;
      const snapContext = nodeSnapDragRef.current;
      nodeSnapDragRef.current = null;
      setSnapGuides([]);
      if (!snapshot) {
        const before = nodeDragSnapshotRef.current;
        nodeDragSnapshotRef.current = null;
        if (!before) return;

        if (snapContext?.activeNodeId === node.id && snapContext.lastSnappedPosition) {
          const snappedPosition = snapContext.lastSnappedPosition;
          const nextNodes = nodesRef.current.map((currentNode) =>
            currentNode.id === node.id
              ? {
                  ...currentNode,
                  position: snappedPosition,
                }
              : currentNode
          );
          nodesRef.current = nextNodes;
          setNodes(nextNodes);
        }

        window.setTimeout(() => {
          commitCanvasHistory("移动节点", before, getCurrentCanvasSnapshot());
        }, 0);
        return;
      }

      const activeStartNode = snapshot.nodes.find((snapshotNode) => snapshotNode.id === snapshot.activeNodeId);
      if (!activeStartNode) return;

      const delta = {
        x: snapshot.lastDelta.x || node.position.x - activeStartNode.position.x,
        y: snapshot.lastDelta.y || node.position.y - activeStartNode.position.y,
      };
      if (Math.abs(delta.x) < 3 && Math.abs(delta.y) < 3) {
        applyCanvasSnapshot(snapshot.beforeSnapshot);
        return;
      }

      const timestamp = Date.now();
      const duplicatedNodeIds = snapshot.duplicatedNodeIds;

      const duplicatedEdges: WorkflowCanvasEdge[] = snapshot.edges.map((edge, index) => ({
        ...edge,
        id: snapshot.duplicatedEdgeIds[index] ?? `edge-${snapshot.idMap.get(edge.source)}-${snapshot.idMap.get(edge.target)}-${timestamp}-${index}`,
        source: snapshot.idMap.get(edge.source) ?? edge.source,
        target: snapshot.idMap.get(edge.target) ?? edge.target,
        selected: false,
      }));
      const duplicatedNodes = syncNodeReferencesWithEdges(
        buildCopiedWorkflowNodes({
          sourceNodes: snapshot.nodes,
          idMap: snapshot.idMap,
          positionDelta: delta,
        }),
        duplicatedEdges
      );

      applyCanvasStateChange(
        snapshot.nodes.length > 1 ? "复制多个节点" : "复制节点",
        createCanvasSnapshotRef.current(
          [
            ...snapshot.beforeSnapshot.nodes.map((currentNode) => ({
              ...currentNode,
              selected: false,
            })),
            ...duplicatedNodes,
          ],
          [
            ...snapshot.beforeSnapshot.edges.map((edge) => ({ ...edge, selected: false })),
            ...duplicatedEdges,
          ],
          {
            selectedNodeId: duplicatedNodeIds[0] ?? null,
            selectedNodeIds: duplicatedNodeIds,
            selectedEdgeIds: [],
          }
        ),
        snapshot.beforeSnapshot
      );
      clearNodeDragMenus();
      showNotice(snapshot.nodes.length > 1 ? `已复制 ${snapshot.nodes.length} 个节点。` : "节点已复制。");
    },
    [
      applyCanvasSnapshot,
      applyCanvasStateChange,
      clearNodeDragMenus,
      commitCanvasHistory,
      createCanvasSnapshotRef,
      getCurrentCanvasSnapshot,
      nodesRef,
      setNodes,
      showNotice,
    ]
  );

  return {
    nodeDragActive,
    snapGuides,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop,
  };
}
