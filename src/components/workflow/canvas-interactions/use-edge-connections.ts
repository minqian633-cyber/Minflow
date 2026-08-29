import { useCallback, useRef, type MutableRefObject } from "react";
import { addEdge, type Connection, type FinalConnectionState, type OnConnectStartParams } from "@xyflow/react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { validateControlMapConnection } from "../control-map/control-map-connection-rules";
import { ensureReferenceForEdge } from "../workflow-reference-sync";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
} from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseEdgeConnectionsOptions = {
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearReferenceMenu: () => void;
  clearConnectStartMenus: () => void;
  openReferenceMenu: (position: { x: number; y: number }, sourceNodeId: string) => void;
  skipNextPaneClickRef: MutableRefObject<boolean>;
  showNotice: (message: string) => void;
};

function getClientPoint(event: MouseEvent | TouchEvent): { x: number; y: number } | null {
  if ("changedTouches" in event) {
    const touch = event.changedTouches[0];
    return touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  return { x: event.clientX, y: event.clientY };
}

function getNodeIdAtClientPoint(point: { x: number; y: number }): string | null {
  const elements = document.elementsFromPoint(point.x, point.y);

  for (const element of elements) {
    if (!(element instanceof HTMLElement)) continue;
    const nodeElement = element.closest(".react-flow__node");
    const nodeId = nodeElement?.getAttribute("data-id");
    if (nodeId) return nodeId;
  }

  return null;
}

export function useEdgeConnections({
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearReferenceMenu,
  clearConnectStartMenus,
  openReferenceMenu,
  skipNextPaneClickRef,
  showNotice,
}: UseEdgeConnectionsOptions) {
  const connectionStartRef = useRef<OnConnectStartParams | null>(null);
  const successfulConnectionPairRef = useRef<string | null>(null);

  const connectExistingNodes = useCallback(
    (sourceNodeId: string, targetNodeId: string, targetHandle?: string | null) => {
      const before = getCurrentCanvasSnapshot();
      if (sourceNodeId === targetNodeId) return false;
      const sourceNode = before.nodes.find((node) => node.id === sourceNodeId);
      const targetNode = before.nodes.find((node) => node.id === targetNodeId);
      if (!sourceNode || !targetNode) return false;

      if (targetNode.data.kind === "agent" && sourceNode.data.kind !== "text" && sourceNode.data.kind !== "agent") {
        showNotice("Agent 节点输入只能连接文本节点或其他 Agent 节点。");
        return false;
      }

      const connectionDecision = validateControlMapConnection({
        sourceNode,
        targetNode,
        edges: before.edges,
      });
      if (!connectionDecision.allowed) {
        showNotice(connectionDecision.message);
        return false;
      }

      const nextEdge: WorkflowCanvasEdge = {
        id: `edge-${sourceNodeId}-${targetNodeId}-${Date.now()}`,
        source: sourceNodeId,
        sourceHandle: "right",
        target: targetNodeId,
        targetHandle: targetHandle || (targetNode.data.kind === "agent" ? "user-request" : "left"),
        type: "workflow",
        animated: false,
      };
      const nextEdges = addEdge(nextEdge, before.edges);
      const nextNodes = ensureReferenceForEdge(before.nodes, nextEdge);

      applyCanvasStateChange(
        "新增连线",
        createCanvasSnapshotRef.current(nextNodes, nextEdges, before.selection),
        before
      );

      return true;
    },
    [applyCanvasStateChange, createCanvasSnapshotRef, getCurrentCanvasSnapshot, showNotice]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      connectionStartRef.current = null;
      clearReferenceMenu();
      if (connection.source && connection.target) {
        successfulConnectionPairRef.current = `${connection.source}->${connection.target}`;
        connectExistingNodes(connection.source, connection.target, connection.targetHandle);
      }
    },
    [clearReferenceMenu, connectExistingNodes]
  );

  const onConnectStart = useCallback((_event: MouseEvent | TouchEvent, params: OnConnectStartParams) => {
    connectionStartRef.current = params;
    successfulConnectionPairRef.current = null;
    clearConnectStartMenus();
  }, [clearConnectStartMenus]);

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      const sourceNodeId = connectionStartRef.current?.nodeId ?? connectionState.fromNode?.id ?? null;
      connectionStartRef.current = null;

      if (!sourceNodeId) return;

      const point = getClientPoint(event);
      if (!point) return;

      const targetNodeId = connectionState.toNode?.id ?? getNodeIdAtClientPoint(point);
      if (targetNodeId && targetNodeId !== sourceNodeId) {
        skipNextPaneClickRef.current = true;
        const connectionPair = `${sourceNodeId}->${targetNodeId}`;
        const targetHandle = connectionState.toHandle?.id;
        if (successfulConnectionPairRef.current !== connectionPair && connectExistingNodes(sourceNodeId, targetNodeId, targetHandle)) {
          showNotice("已接入上游引用。");
        }
        successfulConnectionPairRef.current = null;
        return;
      }

      successfulConnectionPairRef.current = null;
      skipNextPaneClickRef.current = true;
      openReferenceMenu(point, sourceNodeId);
    },
    [connectExistingNodes, openReferenceMenu, showNotice, skipNextPaneClickRef]
  );

  return {
    onConnect,
    onConnectStart,
    onConnectEnd,
  };
}
