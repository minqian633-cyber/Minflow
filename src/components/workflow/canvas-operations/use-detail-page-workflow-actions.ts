import { useCallback, useMemo, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { getPrimarySelectedImageNode } from "../canvas-selection";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { createOneClickDetailPageWorkflowTemplate } from "../workflow-detail-page-template";
import { syncNodeReferencesWithEdges } from "../workflow-reference-sync";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowModal,
} from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseDetailPageWorkflowActionsOptions = {
  nodes: WorkflowCanvasNode[];
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before: CanvasSnapshot) => void;
  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number };
  setWorkflowName: Dispatch<SetStateAction<string>>;
  setActiveModal: (modal: WorkflowModal | null) => void;
  showNotice: (message: string) => void;
};

export function useDetailPageWorkflowActions({
  nodes,
  selectedNodeId,
  selectedNodeIds,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  screenToFlowPosition,
  setWorkflowName,
  setActiveModal,
  showNotice,
}: UseDetailPageWorkflowActionsOptions) {
  const selectedImageNodeForWorkflow = useMemo(() => {
    return getPrimarySelectedImageNode(nodes, selectedNodeId, selectedNodeIds);
  }, [nodes, selectedNodeId, selectedNodeIds]);

  const insertOneClickDetailPageWorkflow = useCallback(() => {
    const before = getCurrentCanvasSnapshot();
    const productNode = selectedImageNodeForWorkflow;
    const basePosition = productNode
      ? { x: productNode.position.x, y: productNode.position.y - 180 }
      : screenToFlowPosition({
          x: Math.max(180, window.innerWidth * 0.14),
          y: Math.max(220, window.innerHeight * 0.34),
        });
    const template = createOneClickDetailPageWorkflowTemplate({
      basePosition,
      existingNodeCount: before.nodes.length,
      productNode,
    });
    const createdNodeIdSet = new Set(template.createdNodeIds);
    const nextEdges = [...before.edges.map((edge) => ({ ...edge, selected: false })), ...template.edges];
    const nextNodes = syncNodeReferencesWithEdges(
      [
        ...before.nodes.map((node) => ({ ...node, selected: false })),
        ...template.nodes.map((node) => ({ ...node, selected: true })),
      ],
      nextEdges
    ).map((node) => ({ ...node, selected: createdNodeIdSet.has(node.id) }));

    applyCanvasStateChange(
      "插入一键详情页工作流",
      createCanvasSnapshotRef.current(nextNodes, nextEdges, {
        selectedNodeId: template.createdNodeIds[0] ?? template.productNodeId,
        selectedNodeIds: template.createdNodeIds,
        selectedEdgeIds: [],
      }),
      before
    );
    setWorkflowName((currentName) => {
      const trimmedName = currentName.trim();
      return trimmedName && trimmedName !== "Untitled" ? currentName : template.name;
    });
    setActiveModal(null);
    showNotice(productNode ? "已基于选中的产品图插入一键详情页工作流。" : "已插入一键详情页工作流，请先把产品白底图放到占位节点。");
  }, [
    applyCanvasStateChange,
    createCanvasSnapshotRef,
    getCurrentCanvasSnapshot,
    screenToFlowPosition,
    selectedImageNodeForWorkflow,
    setActiveModal,
    setWorkflowName,
    showNotice,
  ]);

  return {
    selectedImageNodeForWorkflow,
    insertOneClickDetailPageWorkflow,
  };
}
