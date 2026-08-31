import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { addEdge } from "@xyflow/react";
import type { AddNodeMenuAction } from "../AddNodeMenu";
import type { CanvasSnapshot } from "../canvas-history";
import { createLongImageStitchCanvasNode } from "./detail-page-generation-helpers";
import { AGENT_MEDIA_INPUT_ID, AGENT_USER_INPUT_ID, createWorkflowNode } from "../workflow-data";
import {
  createWorkflowNodeReference,
  ensureReferenceForEdge,
  upsertWorkflowNodeReference,
} from "../workflow-reference-sync";
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";

type CanvasPoint = {
  x: number;
  y: number;
};

type ReferenceMenuState = {
  position: CanvasPoint;
  sourceNodeId: string;
} | null;

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSnapshot["selection"]
) => CanvasSnapshot;

type UseAddNodeActionsOptions = {
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  screenToFlowPosition: (point: CanvasPoint) => CanvasPoint;
  setAddMenuPosition: Dispatch<SetStateAction<CanvasPoint | null>>;
  setReferenceMenu: Dispatch<SetStateAction<ReferenceMenuState>>;
};

export function useAddNodeActions({
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  screenToFlowPosition,
  setAddMenuPosition,
  setReferenceMenu,
}: UseAddNodeActionsOptions) {
  const addNodeAtScreenPoint = useCallback(
    (kind: AddNodeMenuAction, screenPoint?: CanvasPoint, referenceSourceId?: string) => {
      const point = screenPoint ?? {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 190),
      };
      const position = screenToFlowPosition({ x: point.x, y: point.y });
      const before = getCurrentCanvasSnapshot();
      const currentNodes = before.nodes;
      let nextEdges = before.edges;
      const baseNode =
        kind === "detail-page-stitch"
          ? createLongImageStitchCanvasNode(position, currentNodes.length)
          : createWorkflowNode(kind, position, currentNodes.length);
      const canAttachReference = (kind === "text" || kind === "image" || kind === "agent") && Boolean(referenceSourceId);
      const sourceNode = canAttachReference ? currentNodes.find((node) => node.id === referenceSourceId) : null;
      const sourceReference =
        sourceNode && (sourceNode.data.kind === "text" || sourceNode.data.kind === "image" || sourceNode.data.kind === "agent")
          ? {
              ...createWorkflowNodeReference(sourceNode),
              ...(kind === "agent"
                ? { targetInputId: sourceNode.data.kind === "image" ? AGENT_MEDIA_INPUT_ID : AGENT_USER_INPUT_ID }
                : {}),
            }
          : null;
      const nodeWithReference = sourceReference ? upsertWorkflowNodeReference(baseNode, sourceReference) : baseNode;
      const nextNode: WorkflowCanvasNode = { ...nodeWithReference, selected: true };
      let nextNodes: WorkflowCanvasNode[] = [...currentNodes.map((node) => ({ ...node, selected: false })), nextNode];

      if (referenceSourceId && sourceReference) {
        const nextEdge: WorkflowCanvasEdge = {
          id: `edge-${referenceSourceId}-${nextNode.id}-${Date.now()}`,
          source: referenceSourceId,
          sourceHandle: "right",
          target: nextNode.id,
          targetHandle:
            nextNode.data.kind === "agent"
              ? sourceNode?.data.kind === "image"
                ? AGENT_MEDIA_INPUT_ID
                : AGENT_USER_INPUT_ID
              : "left",
          type: "workflow",
          animated: false,
        };
        nextEdges = addEdge(nextEdge, nextEdges);
        nextNodes = ensureReferenceForEdge(nextNodes, nextEdge);
      }

      applyCanvasStateChange(
        "新增节点",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: nextNode.id,
          selectedNodeIds: [nextNode.id],
          selectedEdgeIds: [],
        }),
        before
      );

      setAddMenuPosition(null);
      setReferenceMenu(null);
    },
    [
      applyCanvasStateChange,
      createCanvasSnapshotRef,
      getCurrentCanvasSnapshot,
      screenToFlowPosition,
      setAddMenuPosition,
      setReferenceMenu,
    ]
  );

  return { addNodeAtScreenPoint };
}
