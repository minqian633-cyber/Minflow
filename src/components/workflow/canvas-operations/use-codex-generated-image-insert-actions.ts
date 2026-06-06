import { addEdge } from "@xyflow/react";
import { useCallback, type MutableRefObject } from "react";
import type { CodexSidecarGeneratedImageEvent } from "@/lib/codex-sidecar/codex-events";
import { codexDiagnosticNow, logCodexDiagnostic, logCodexDiagnosticDuration } from "@/lib/codex-sidecar/codex-diagnostics";
import { historyService } from "../asset-history-service";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { readImageDimensions, uploadWorkflowStableImageSource, type StableWorkflowImageUploadResult } from "../canvas-interactions/canvas-image-input-helpers";
import type { NodeSnapInput } from "../node-snapping";
import { createWorkflowNode } from "../workflow-data";
import { ensureReferenceForEdge } from "../workflow-reference-sync";
import { createWorkflowAssetObjectUrl, storeWorkflowImageUrl } from "../workflow-storage";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowModal,
} from "../workflow-types";
import { isFinalCodexCanvasImageEvent } from "./codex-canvas-image-event-helpers";
import { buildCodexGeneratedImageCanvasPayload } from "./codex-generated-image-payload-helpers";
import { findCodexPlaceholderNode, getCodexResultNodePosition } from "./use-codex-image-placeholder-actions";

type CanvasPoint = {
  x: number;
  y: number;
};

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type RefreshHistory = (options?: { force?: boolean; append?: boolean }) => Promise<void>;

type UseCodexGeneratedImageInsertActionsOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  projectId?: string;
  defaultCanvasId: string;
  workflowIdRef: MutableRefObject<string>;
  pendingReferenceNodeIdsRef: MutableRefObject<string[]>;
  generationBeforeSnapshotByPlaceholderRef: MutableRefObject<Map<string, CanvasSnapshot>>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearHistoryListCache: () => void;
  refreshHistory: RefreshHistory;
  screenToFlowPosition: (point: CanvasPoint) => CanvasPoint;
  setCenter: (x: number, y: number, options: { zoom: number; duration: number }) => Promise<boolean> | void;
  getZoom: () => number;
  getNodeSnapInput: (node: WorkflowCanvasNode) => NodeSnapInput;
  resultNodeGap: number;
  layoutGap: number;
  setAddMenuPosition: (position: null) => void;
  setReferenceMenu: (menu: null) => void;
  showNotice: (message: string) => void;
  trackAssetObjectUrl: (url: string) => string;
};

async function loadCodexGeneratedImage(projectId: string, event: CodexSidecarGeneratedImageEvent) {
  if (!isFinalCodexCanvasImageEvent(event)) {
    throw new Error("Codex image is not a final Minflow image.");
  }

  const response = await fetch("/api/codex-sidecar/image", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      projectId,
      savedPath: event.savedPath ?? null,
      result: event.result ?? null,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : "Failed to load Codex image.";
    throw new Error(message);
  }

  const dataUrl = typeof payload.dataUrl === "string" ? payload.dataUrl : "";
  if (!dataUrl.startsWith("data:image/")) throw new Error("Codex image response is not an image.");

  return {
    dataUrl,
    fileName: typeof payload.fileName === "string" && payload.fileName.trim() ? payload.fileName.trim() : "codex-generated.png",
  };
}

export function useCodexGeneratedImageInsertActions({
  activeCanvasId,
  activeModal,
  projectId,
  defaultCanvasId,
  workflowIdRef,
  pendingReferenceNodeIdsRef,
  generationBeforeSnapshotByPlaceholderRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearHistoryListCache,
  refreshHistory,
  screenToFlowPosition,
  setCenter,
  getZoom,
  getNodeSnapInput,
  resultNodeGap,
  layoutGap,
  setAddMenuPosition,
  setReferenceMenu,
  showNotice,
  trackAssetObjectUrl,
}: UseCodexGeneratedImageInsertActionsOptions) {
  const insertCodexGeneratedImageToCanvas = useCallback(
    async (event: CodexSidecarGeneratedImageEvent) => {
      if (!isFinalCodexCanvasImageEvent(event)) return undefined;

      const importStartedAt = codexDiagnosticNow();
      logCodexDiagnostic(event.diagnosticTraceId, "canvas.codex_image.import_start", {
        source: event.source,
        hasSavedPath: Boolean(event.savedPath),
        hasResult: Boolean(event.result),
        placeholderId: event.placeholderId,
      });
      const targetProjectId = projectId ?? workflowIdRef.current ?? defaultCanvasId;
      const loadedImage = await loadCodexGeneratedImage(targetProjectId, event);
      const dimensions: { width?: number; height?: number } = await readImageDimensions(loadedImage.dataUrl).catch(() => ({}));
      let displayUrl = loadedImage.dataUrl;
      let artifactId: string | undefined;
      let stableImage: StableWorkflowImageUploadResult | null = null;

      try {
        const generatedBlob = await fetch(loadedImage.dataUrl).then((response) => response.blob());
        stableImage = await uploadWorkflowStableImageSource(generatedBlob, loadedImage.fileName);
        displayUrl = stableImage.imageUrl;
      } catch {
        try {
          const asset = await storeWorkflowImageUrl(loadedImage.dataUrl, loadedImage.fileName, dimensions, "generated");
          displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(asset));
          artifactId = asset.id;
        } catch {
          displayUrl = loadedImage.dataUrl;
        }
      }

      const before = getCurrentCanvasSnapshot();
      const placeholderNode = findCodexPlaceholderNode(before, event.placeholderId);
      const point = {
        x: window.innerWidth / 2,
        y: Math.max(160, window.innerHeight / 2 - 80),
      };
      const fallbackPosition = screenToFlowPosition(point);
      const pendingSourceNodeId = pendingReferenceNodeIdsRef.current.find((nodeId) => {
        const candidate = before.nodes.find((currentNode) => currentNode.id === nodeId);
        return candidate?.data.kind === "image";
      });
      const sourceNodeId =
        (typeof placeholderNode?.data.sourceNodeId === "string" ? placeholderNode.data.sourceNodeId : undefined) ?? pendingSourceNodeId;
      const sourceNode = sourceNodeId ? before.nodes.find((currentNode) => currentNode.id === sourceNodeId) : undefined;
      const position =
        placeholderNode?.position ??
        getCodexResultNodePosition({
          sourceNode,
          fallbackPosition,
          existingNodes: before.nodes,
          getNodeSnapInput,
          resultNodeGap,
          layoutGap,
        });
      const node = placeholderNode ?? createWorkflowNode("image", position, before.nodes.length);
      const {
        artifact,
        caption,
        codexRunId,
        imageArtifactId,
        imageHeight,
        imageWidth,
        nextNode,
        storage,
      } = buildCodexGeneratedImageCanvasPayload({
        dimensions,
        displayUrl,
        event,
        fileName: loadedImage.fileName,
        node,
        position,
        sourceNode,
        stableImage,
        storedArtifactId: artifactId,
      });
      const edgeAlreadyExists = sourceNode ? before.edges.some((edge) => edge.source === sourceNode.id && edge.target === nextNode.id) : false;
      const edge: WorkflowCanvasEdge | null = sourceNode && !edgeAlreadyExists
        ? {
            id: `edge-${sourceNode.id}-${nextNode.id}-${Date.now()}`,
            source: sourceNode.id,
            sourceHandle: "right",
            target: nextNode.id,
            targetHandle: "left",
            type: "workflow",
            animated: false,
          }
        : null;
      const nextEdges = edge ? addEdge(edge, before.edges) : before.edges;
      const hasExistingNode = before.nodes.some((currentNode) => currentNode.id === nextNode.id);
      const rawNextNodes = hasExistingNode
        ? before.nodes.map((currentNode): WorkflowCanvasNode => (currentNode.id === nextNode.id ? nextNode : { ...currentNode, selected: false }))
        : [...before.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), nextNode];
      const nextNodes = edge ? ensureReferenceForEdge(rawNextNodes, edge) : rawNextNodes;
      void historyService
        .createHistoryItem({
          canvasId: activeCanvasId,
          mediaType: "image",
          status: "success",
          source: sourceNode ? "image_to_image" : "text_to_image",
          title: loadedImage.fileName || "Codex Image",
          url: loadedImage.dataUrl,
          thumbnailUrl: loadedImage.dataUrl,
          previewUrl: loadedImage.dataUrl,
          nodeId: nextNode.id,
          runId: codexRunId,
          assetId: artifactId ?? null,
          prompt: caption || undefined,
          modelName: "Codex CLI",
          params: {
            source: "codex-sidecar",
            sourceNodeId: sourceNode?.id,
            resultNodeId: nextNode.id,
            outputArtifactId: artifact.id,
            codexPlaceholderId: event.placeholderId ?? undefined,
            storage,
          },
          width: imageWidth,
          height: imageHeight,
        })
        .catch(() => undefined)
        .finally(() => {
          clearHistoryListCache();
          if (activeModal === "history") void refreshHistory({ force: true });
        });
      const historyBefore =
        event.placeholderId ? generationBeforeSnapshotByPlaceholderRef.current.get(event.placeholderId) ?? before : before;
      if (event.placeholderId) generationBeforeSnapshotByPlaceholderRef.current.delete(event.placeholderId);

      applyCanvasStateChange(
        "Codex 生成图片",
        createCanvasSnapshotRef.current(
          nextNodes,
          nextEdges,
          {
            selectedNodeId: nextNode.id,
            selectedNodeIds: [nextNode.id],
            selectedEdgeIds: [],
          }
        ),
        historyBefore
      );
      setAddMenuPosition(null);
      setReferenceMenu(null);
      window.requestAnimationFrame(() => {
        void setCenter(position.x + 180, position.y + 120, {
          zoom: Math.min(Math.max(getZoom(), 0.75), 1.15),
          duration: 320,
        });
      });
      showNotice("Codex 生成图片已放到画布。");
      logCodexDiagnosticDuration(event.diagnosticTraceId, "canvas.codex_image.canvas_ready", importStartedAt, {
        nodeId: nextNode.id,
        storage,
        width: imageWidth,
        height: imageHeight,
      });
      return {
        imageUrl: displayUrl,
        imageName: loadedImage.fileName,
        nodeId: nextNode.id,
        artifactId: artifactId ?? imageArtifactId,
      };
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      clearHistoryListCache,
      createCanvasSnapshotRef,
      defaultCanvasId,
      generationBeforeSnapshotByPlaceholderRef,
      getCurrentCanvasSnapshot,
      getNodeSnapInput,
      getZoom,
      layoutGap,
      pendingReferenceNodeIdsRef,
      projectId,
      refreshHistory,
      resultNodeGap,
      screenToFlowPosition,
      setAddMenuPosition,
      setCenter,
      setReferenceMenu,
      showNotice,
      trackAssetObjectUrl,
      workflowIdRef,
    ]
  );

  return { insertCodexGeneratedImageToCanvas };
}
