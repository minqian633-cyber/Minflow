import { addEdge } from "@xyflow/react";
import { useCallback, type MutableRefObject } from "react";
import type { CodexSidecarGenerationStartedEvent } from "@/lib/codex-sidecar/codex-events";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { createWorkflowNode } from "../workflow-data";
import { syncNodeReferencesWithEdges } from "../workflow-reference-sync";
import type { NodeSnapInput } from "../node-snapping";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type GetNodeSnapInput = (node: WorkflowCanvasNode) => NodeSnapInput;

type CodexResultNodePositionInput = {
  sourceNode?: WorkflowCanvasNode;
  fallbackPosition: { x: number; y: number };
  existingNodes: WorkflowCanvasNode[];
  getNodeSnapInput: GetNodeSnapInput;
  resultNodeGap: number;
  layoutGap: number;
};

type UseCodexImagePlaceholderActionsOptions = {
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  pendingReferenceNodeIdsRef: MutableRefObject<string[]>;
  generationBeforeSnapshotByPlaceholderRef: MutableRefObject<Map<string, CanvasSnapshot>>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasSnapshot: (snapshot: CanvasSnapshot) => void;
  screenToFlowPosition: (position: { x: number; y: number }) => { x: number; y: number };
  setCenter: (x: number, y: number, options: { zoom: number; duration: number }) => Promise<boolean> | void;
  getZoom: () => number;
  getNodeSnapInput: GetNodeSnapInput;
  resultNodeGap: number;
  layoutGap: number;
  setAddMenuPosition: (position: null) => void;
  setReferenceMenu: (menu: null) => void;
};

function doFlowRectsOverlap(
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number }
) {
  return first.x < second.x + second.width && first.x + first.width > second.x && first.y < second.y + second.height && first.y + first.height > second.y;
}

export function getCodexResultNodePosition({
  sourceNode,
  fallbackPosition,
  existingNodes,
  getNodeSnapInput,
  resultNodeGap,
  layoutGap,
}: CodexResultNodePositionInput) {
  const resultSize = { width: 360, height: 360 };
  const basePosition = sourceNode
    ? (() => {
        const sourceSize = getNodeSnapInput(sourceNode).size;
        return {
          x: sourceNode.position.x + sourceSize.width + resultNodeGap,
          y: sourceNode.position.y,
        };
      })()
    : fallbackPosition;
  let position = basePosition;

  for (let index = 0; index < 80; index += 1) {
    const candidateRect = { ...position, ...resultSize };
    const overlaps = existingNodes.some((node) => {
      if (node.hidden) return false;
      const size = getNodeSnapInput(node).size;
      return doFlowRectsOverlap(candidateRect, { x: node.position.x, y: node.position.y, width: size.width, height: size.height });
    });
    if (!overlaps) return position;
    position = {
      x: basePosition.x,
      y: basePosition.y + (index + 1) * (resultSize.height + layoutGap),
    };
  }

  return position;
}

export function getCodexPlaceholderIdFromNode(node: WorkflowCanvasNode) {
  if (node.data.kind !== "image") return "";
  const params = node.data.params as WorkflowImageParams;
  const metadataPlaceholderId = (node.data.artifacts ?? [])
    .map((artifact) => artifact.metadata?.codexPlaceholderId)
    .find((value): value is string => typeof value === "string" && value.trim().length > 0);
  return (metadataPlaceholderId || params.sourceId || "").trim();
}

export function findCodexPlaceholderNode(snapshot: CanvasSnapshot, placeholderId?: string | null) {
  const normalizedPlaceholderId = placeholderId?.trim();
  if (!normalizedPlaceholderId) return null;
  return (
    snapshot.nodes.find(
      (node) => node.data.kind === "image" && getCodexPlaceholderIdFromNode(node) === normalizedPlaceholderId
    ) ?? null
  );
}

export function useCodexImagePlaceholderActions({
  createCanvasSnapshotRef,
  pendingReferenceNodeIdsRef,
  generationBeforeSnapshotByPlaceholderRef,
  getCurrentCanvasSnapshot,
  applyCanvasSnapshot,
  screenToFlowPosition,
  setCenter,
  getZoom,
  getNodeSnapInput,
  resultNodeGap,
  layoutGap,
  setAddMenuPosition,
  setReferenceMenu,
}: UseCodexImagePlaceholderActionsOptions) {
  const createCodexGeneratingImagePlaceholder = useCallback(
    (event: CodexSidecarGenerationStartedEvent) => {
      const before = getCurrentCanvasSnapshot();
      const existingNode = findCodexPlaceholderNode(before, event.placeholderId);
      if (existingNode) return { nodeId: existingNode.id };

      const point = {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 80),
      };
      const fallbackPosition = screenToFlowPosition(point);
      const referenceNodeIds = Array.isArray(event.referenceNodeIds) ? event.referenceNodeIds : pendingReferenceNodeIdsRef.current;
      const sourceNodes = referenceNodeIds.reduce<WorkflowCanvasNode[]>((nodes, nodeId) => {
        if (nodes.some((node) => node.id === nodeId)) return nodes;
        const candidate = before.nodes.find((currentNode) => currentNode.id === nodeId);
        if (candidate?.data.kind === "image") nodes.push(candidate);
        return nodes;
      }, []);
      const sourceNode = sourceNodes[0];
      const position = getCodexResultNodePosition({
        sourceNode,
        fallbackPosition,
        existingNodes: before.nodes,
        getNodeSnapInput,
        resultNodeGap,
        layoutGap,
      });
      const node = createWorkflowNode("image", position, before.nodes.length);
      const startedAt = new Date().toISOString();
      const runningHistoryEntry: WorkflowNodeRunHistoryEntry = {
        id: `codex-${event.placeholderId}`,
        status: "running",
        startedAt,
        inputArtifactIds: [],
        outputArtifactIds: [],
        message: "Codex 图片生成中",
      };
      const runningNode: WorkflowCanvasNode = {
        ...node,
        selected: true,
        data: {
          ...node.data,
          title: "Codex Image",
          eyebrow: "Codex CLI",
          status: "running",
          runningStartedAt: startedAt,
          canCancelGeneration: false,
          params: {
            ...(node.data.params as WorkflowImageParams),
            sourceKind: "generated",
            sourceId: event.placeholderId,
            sourceLabel: "Codex Image",
            sourcePrompt: "",
            sourceModelName: "Codex CLI",
            sourceImageName: "Codex Image",
            sourceImageWidth: event.w,
            sourceImageHeight: event.h,
          },
          history: [runningHistoryEntry],
          sourceNodeId: sourceNode?.id,
          codexPlaceholderId: event.placeholderId,
          error: undefined,
        },
      };
      const edgeTimestamp = Date.now();
      const referenceEdges: WorkflowCanvasEdge[] = sourceNodes.map((currentSourceNode, index) => ({
        id: `edge-${currentSourceNode.id}-${runningNode.id}-${edgeTimestamp}-${index}`,
        source: currentSourceNode.id,
        sourceHandle: "right",
        target: runningNode.id,
        targetHandle: "left",
        type: "workflow",
        animated: false,
      }));
      const nextEdges = referenceEdges.reduce((edges, edge) => addEdge(edge, edges), before.edges);
      const baseNextNodes = [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), runningNode];
      const nextNodes = referenceEdges.length > 0 ? syncNodeReferencesWithEdges(baseNextNodes, referenceEdges) : baseNextNodes;

      generationBeforeSnapshotByPlaceholderRef.current.set(event.placeholderId, before);
      applyCanvasSnapshot(
        createCanvasSnapshotRef.current(nextNodes, nextEdges, {
          selectedNodeId: runningNode.id,
          selectedNodeIds: [runningNode.id],
          selectedEdgeIds: [],
        })
      );
      setAddMenuPosition(null);
      setReferenceMenu(null);
      window.requestAnimationFrame(() => {
        setCenter(position.x + 180, position.y + 120, {
          zoom: Math.min(Math.max(getZoom(), 0.75), 1.15),
          duration: 320,
        });
      });
      return { nodeId: runningNode.id };
    },
    [
      applyCanvasSnapshot,
      createCanvasSnapshotRef,
      generationBeforeSnapshotByPlaceholderRef,
      getCurrentCanvasSnapshot,
      getNodeSnapInput,
      getZoom,
      layoutGap,
      pendingReferenceNodeIdsRef,
      resultNodeGap,
      screenToFlowPosition,
      setAddMenuPosition,
      setCenter,
      setReferenceMenu,
    ]
  );

  return { createCodexGeneratingImagePlaceholder };
}
