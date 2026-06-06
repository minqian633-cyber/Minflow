import { useCallback, type MutableRefObject } from "react";
import type { CanvasSnapshot } from "../canvas-history";
import type { MediaInsertPayload } from "../asset-history-types";
import { createWorkflowNode } from "../workflow-data";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import type { WorkflowImageStableSourceResolution } from "../workflow-image-source";
import { buildInsertMediaImageNodeData } from "./insert-media-node-helpers";
import { getRedrawResultNodePosition } from "./redraw-result-position-helpers";
import { buildSendImageToCanvasImagePayload, getSendImageToCanvasSource } from "./send-image-to-canvas-helpers";
import { updateNodeOutputArtifacts } from "./workflow-node-result-helpers";

type CanvasPoint = {
  x: number;
  y: number;
};

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSnapshot["selection"]
) => CanvasSnapshot;

type UseCanvasImageInsertActionsOptions = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  closeImageContextMenu: () => void;
  clearInsertMenus: () => void;
  getZoom: () => number;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
  screenToFlowPosition: (point: CanvasPoint) => CanvasPoint;
  setCenter: (x: number, y: number, options: { zoom: number; duration: number }) => void;
  showNotice: (message: string) => void;
  stabilizeWorkflowImageNodeSource: (node: WorkflowCanvasNode) => Promise<WorkflowImageStableSourceResolution>;
  trackAssetObjectUrl: (url: string) => string;
};

export function useCanvasImageInsertActions({
  nodesRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  closeImageContextMenu,
  clearInsertMenus,
  getZoom,
  normalizeWorkflowRunErrorMessage,
  screenToFlowPosition,
  setCenter,
  showNotice,
  stabilizeWorkflowImageNodeSource,
  trackAssetObjectUrl,
}: UseCanvasImageInsertActionsOptions) {
  const sendImageNodeToCanvas = useCallback(
    async (nodeId: string) => {
      closeImageContextMenu();

      const sourceNode = nodesRef.current.find((currentNode) => currentNode.id === nodeId);
      if (!sourceNode || sourceNode.data.kind !== "image") return;

      let stableSource: WorkflowImageStableSourceResolution;
      try {
        stableSource = await stabilizeWorkflowImageNodeSource(sourceNode);
      } catch (error) {
        showNotice(normalizeWorkflowRunErrorMessage(error, "这个图片节点还没有可发送到画布的图片。"));
        return;
      }

      const before = getCurrentCanvasSnapshot();
      const currentSourceNode = before.nodes.find((currentNode) => currentNode.id === nodeId);
      if (!currentSourceNode || currentSourceNode.data.kind !== "image") return;

      const currentSourceParams = currentSourceNode.data.params as WorkflowImageParams;
      const sendImageSource = getSendImageToCanvasSource(currentSourceNode, currentSourceParams, {
        ...stableSource,
        imageUrl: stableSource.imageUrl,
      });
      if (!sendImageSource.imageUrl) {
        showNotice("这个图片节点还没有可发送到画布的图片。");
        return;
      }
      trackAssetObjectUrl(sendImageSource.imageUrl);

      const node = createWorkflowNode(
        "image",
        getRedrawResultNodePosition(currentSourceNode, currentSourceParams),
        before.nodes.length
      );
      const { artifact, imageParams } = buildSendImageToCanvasImagePayload({
        targetNode: node,
        sourceNode: currentSourceNode,
        sourceParams: currentSourceParams,
        stableSource,
        sourceArtifact: sendImageSource.artifact,
        imageUrl: sendImageSource.imageUrl,
        imageWidth: sendImageSource.imageWidth,
        imageHeight: sendImageSource.imageHeight,
      });
      const nextNode: WorkflowCanvasNode = {
        ...node,
        selected: true,
        data: {
          ...node.data,
          status: "success",
          params: imageParams,
          artifacts: [artifact],
          outputs: updateNodeOutputArtifacts(node.data.outputs, "image", [artifact.id]),
        },
      };

      applyCanvasStateChange(
        "发送图片到画布",
        createCanvasSnapshotRef.current(
          [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), nextNode],
          before.edges,
          {
            selectedNodeId: nextNode.id,
            selectedNodeIds: [nextNode.id],
            selectedEdgeIds: [],
          }
        ),
        before
      );
      showNotice("已发送到画布。");
    },
    [
      applyCanvasStateChange,
      closeImageContextMenu,
      createCanvasSnapshotRef,
      getCurrentCanvasSnapshot,
      nodesRef,
      normalizeWorkflowRunErrorMessage,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );

  const insertMediaNodeToCanvas = useCallback(
    (payload: MediaInsertPayload, screenPoint?: CanvasPoint) => {
      if (payload.mediaType !== "image") {
        showNotice("当前画布第一版先支持图片素材插入，视频和音频节点后续接入。");
        return false;
      }

      const point = screenPoint ?? {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 80),
      };
      const position = screenToFlowPosition(point);
      trackAssetObjectUrl(payload.url);
      const before = getCurrentCanvasSnapshot();
      const node = createWorkflowNode("image", position, before.nodes.length);
      const nextNode: WorkflowCanvasNode = {
        ...node,
        selected: true,
        data: buildInsertMediaImageNodeData(node, payload),
      };

      applyCanvasStateChange(
        "插入素材节点",
        createCanvasSnapshotRef.current(
          [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), nextNode],
          before.edges,
          {
            selectedNodeId: nextNode.id,
            selectedNodeIds: [nextNode.id],
            selectedEdgeIds: [],
          }
        ),
        before
      );
      clearInsertMenus();
      window.requestAnimationFrame(() => {
        setCenter(position.x + 180, position.y + 120, {
          zoom: Math.min(Math.max(getZoom(), 0.75), 1.15),
          duration: 320,
        });
      });
      return true;
    },
    [
      applyCanvasStateChange,
      clearInsertMenus,
      createCanvasSnapshotRef,
      getCurrentCanvasSnapshot,
      getZoom,
      screenToFlowPosition,
      setCenter,
      showNotice,
      trackAssetObjectUrl,
    ]
  );

  return { insertMediaNodeToCanvas, sendImageNodeToCanvas };
}
