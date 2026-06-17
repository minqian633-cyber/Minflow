import type { HistoryItem } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import type {
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";
import type { ExpandAspectPreset, ExpandMargins, ExpandRect, ExpandSize } from "./expand-geometry";

export type OutpaintHistoryItemPayload = Partial<HistoryItem> &
  Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">;

export type OutpaintOperationImageInput = {
  imageUrl: string;
  displayUrl: string;
  imageName: string;
  imageArtifactId?: string;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
  storage?: "asset-media" | "indexeddb" | "url";
  width?: number;
  height?: number;
  sourceRectInOutput?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  completedAt: string;
};

export type OutpaintHistoryItemPayloadEntry = {
  payload: OutpaintHistoryItemPayload;
  nodeId: string;
  batchIndex: number;
};

type ImageOutpaintOperationInput = {
  activeCanvasId: string;
  beforeSnapshot: CanvasSnapshot;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  safeSourceImageUrl: string | undefined;
  sourceFrameSize: ExpandSize;
  targetFrameRect: ExpandRect;
  marginsCanvas: ExpandMargins;
  aspectRatioPreset: ExpandAspectPreset;
  model: string;
  resolution: WorkflowImageParams["resolution"];
  requestedCount: number;
  displayPrompt: string;
  aspectRatio: string;
  generatedAt: number;
  runId: string;
  startedAt: string;
  resultNodeGap: number;
  visualOperation: "outpaint";
  results: OutpaintOperationImageInput[];
  createImageNode: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
  addOutpaintEdge: (outpaintEdge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForOutpaintEdge: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
  createSnapshot: (
    nodes: WorkflowCanvasNode[],
    edges: WorkflowCanvasEdge[],
    selection: CanvasSelectionSnapshot
  ) => CanvasSnapshot;
};

export type ImageOutpaintOperationResult = {
  afterSnapshot: CanvasSnapshot;
  resultNodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  historyItemPayloads: OutpaintHistoryItemPayloadEntry[];
  noticeMessage: string;
  historyLabel: string;
  diagnostics: {
    runId: string;
    sourceNodeId: string;
    createdNodeIds: string[];
    actualResultCount: number;
    requestedCount: number;
  };
  createdNodeIds: string[];
  actualResultCount: number;
};

function updateImageOutputArtifacts(
  outputs: WorkflowCanvasNode["data"]["outputs"],
  artifactIds: string[]
) {
  return outputs.map((output) => (output.id === "image" ? { ...output, artifactIds } : output));
}

function buildOutpaintResultStorageMetadata(result: OutpaintOperationImageInput) {
  return {
    ...(result.mediaRef
      ? {
          storage: "asset-media",
          mediaRef: result.mediaRef,
          thumbnailRef: result.thumbnailRef ?? result.mediaRef,
          previewRef: result.previewRef ?? result.mediaRef,
        }
      : result.imageArtifactId
        ? { storage: "indexeddb" }
        : {}),
    ...(result.thumbnailUrl ? { thumbnailUrl: result.thumbnailUrl } : {}),
    ...(result.previewUrl ? { previewUrl: result.previewUrl } : {}),
    ...(result.mimeType ? { mimeType: result.mimeType } : {}),
    ...(result.sizeBytes ? { sizeBytes: result.sizeBytes } : {}),
  };
}

function buildOutpaintResultHistoryMediaFields(result: OutpaintOperationImageInput) {
  const historyUrl = result.mediaRef ?? result.imageUrl;

  return {
    url: historyUrl,
    thumbnailUrl: result.thumbnailRef ?? result.mediaRef ?? result.thumbnailUrl ?? historyUrl,
    previewUrl: result.previewRef ?? result.mediaRef ?? result.previewUrl ?? historyUrl,
    ...(result.mediaRef ? { mediaRef: result.mediaRef } : {}),
    ...(result.thumbnailRef || result.mediaRef ? { thumbnailRef: result.thumbnailRef ?? result.mediaRef } : {}),
    ...(result.previewRef || result.mediaRef ? { previewRef: result.previewRef ?? result.mediaRef } : {}),
    ...(result.mimeType ? { mimeType: result.mimeType } : {}),
    ...(result.sizeBytes ? { sizeBytes: result.sizeBytes } : {}),
  };
}

export function buildImageOutpaintOperation(input: ImageOutpaintOperationInput): ImageOutpaintOperationResult {
  const actualResultCount = input.results.length;
  if (actualResultCount <= 0) {
    throw new Error("扩图接口没有返回可用图片。");
  }

  const inputArtifactIds = [input.sourceImageParams.sourceImageArtifactId || input.sourceNode.id].filter(
    (id): id is string => Boolean(id)
  );
  const historyParams = {
    editMode: "outpaint",
    sourceNodeId: input.sourceNode.id,
    sourceImageUrl: input.safeSourceImageUrl,
    sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
    sourceFrameSize: input.sourceFrameSize,
    targetFrameRect: input.targetFrameRect,
    expandMargins: input.marginsCanvas,
    targetAspectRatio: input.aspectRatio,
    aspectRatioPreset: input.aspectRatioPreset,
    model: input.model,
    resolution: input.resolution,
    count: input.requestedCount,
    prompt: input.displayPrompt,
  };

  const generatedResults = input.results.map((generatedImage, index) => {
    const resultNode = input.createImageNode(
      {
        x: input.sourceNode.position.x + input.targetFrameRect.x + index * (input.targetFrameRect.width + input.resultNodeGap),
        y: input.sourceNode.position.y + input.targetFrameRect.y,
      },
      input.beforeSnapshot.nodes.length + index
    );
    const artifactId = generatedImage.imageArtifactId || `artifact-${resultNode.id}-outpaint-${input.generatedAt}-${index + 1}`;
    const artifact: WorkflowArtifact = {
      id: artifactId,
      kind: "image",
      label: generatedImage.imageName,
      createdAt: generatedImage.completedAt,
      sourceNodeId: resultNode.id,
      sourceOutputId: "image",
      url: generatedImage.displayUrl,
      width: generatedImage.width,
      height: generatedImage.height,
      metadata: {
        ...(generatedImage.metadata ?? {}),
        ...buildOutpaintResultStorageMetadata(generatedImage),
        sourceKind: "generated",
        editMode: "outpaint",
        sourceNodeId: input.sourceNode.id,
        resultNodeId: resultNode.id,
        sourceImageUrl: input.safeSourceImageUrl,
        sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
        sourceFrameSize: input.sourceFrameSize,
        targetFrameRect: input.targetFrameRect,
        expandMargins: input.marginsCanvas,
        targetAspectRatio: input.aspectRatio,
        aspectRatioPreset: input.aspectRatioPreset,
        userPrompt: input.displayPrompt,
        sourcePrompt: input.displayPrompt,
        sourceModelName: input.model,
        resolution: input.resolution,
        count: input.requestedCount,
        batchIndex: index + 1,
        batchCount: actualResultCount,
      },
    };
    const historyEntry: WorkflowNodeRunHistoryEntry = {
      id: `${input.runId}-${index + 1}`,
      status: "success",
      startedAt: input.startedAt,
      completedAt: generatedImage.completedAt,
      inputArtifactIds,
      outputArtifactIds: [artifact.id],
      message: "扩图完成",
    };
    const resultParams: WorkflowImageParams = {
      ...(resultNode.data.params as WorkflowImageParams),
      prompt: input.displayPrompt,
      model: input.model,
      sourceKind: "generated",
      sourcePrompt: input.displayPrompt,
      sourceModelName: input.model,
      sourceImageUrl: generatedImage.displayUrl,
      sourceImageName: generatedImage.imageName,
      sourceImageArtifactId: artifact.id,
      sourceImageWidth: generatedImage.width,
      sourceImageHeight: generatedImage.height,
      aspectRatio: input.aspectRatio,
      quality: input.sourceImageParams.quality,
      resolution: input.resolution,
      multiplier: `${input.requestedCount}x`,
      price: input.sourceImageParams.price,
      displayImageWidth: input.targetFrameRect.width,
      displayImageHeight: input.targetFrameRect.height,
    };
    const node: WorkflowCanvasNode = {
      ...resultNode,
      selected: index === 0,
      data: {
        ...resultNode.data,
        status: "success",
        runningStartedAt: undefined,
        canCancelGeneration: false,
        params: resultParams,
        artifacts: [artifact],
        history: [historyEntry],
        outputs: updateImageOutputArtifacts(resultNode.data.outputs, [artifact.id]),
        error: undefined,
        visualOperation: input.visualOperation,
        sourceNodeId: input.sourceNode.id,
        sourceImageUrl: input.safeSourceImageUrl,
        sourceRectInOutput: generatedImage.sourceRectInOutput,
        expandMargins: input.marginsCanvas,
        marginsPixels: generatedImage.metadata?.marginsPixels,
      },
    };
    const edge: WorkflowCanvasEdge = {
      id: `edge-${input.sourceNode.id}-${resultNode.id}-${input.generatedAt}-${index + 1}`,
      source: input.sourceNode.id,
      sourceHandle: "right",
      target: resultNode.id,
      targetHandle: "left",
      type: "workflow",
      animated: false,
    };
    const historyItemPayload: OutpaintHistoryItemPayload = {
      canvasId: input.activeCanvasId,
      mediaType: "image",
      status: "success",
      source: "image_to_image",
      title: actualResultCount > 1 ? `${input.sourceNode.data.title} 扩图结果 ${index + 1}` : generatedImage.imageName,
      ...buildOutpaintResultHistoryMediaFields(generatedImage),
      nodeId: resultNode.id,
      runId: input.runId,
      assetId: artifact.id,
      prompt: input.displayPrompt,
      modelName: input.model,
      params: {
        ...historyParams,
        ...(artifact.metadata ?? {}),
        resultNodeId: resultNode.id,
      },
      width: generatedImage.width,
      height: generatedImage.height,
    };

    return {
      node,
      edge,
      historyItemPayload: {
        payload: historyItemPayload,
        nodeId: resultNode.id,
        batchIndex: index + 1,
      },
    };
  });

  const resultNodes = generatedResults.map((result) => result.node);
  const edges = generatedResults.map((result) => result.edge);
  const historyItemPayloads = generatedResults.map((result) => result.historyItemPayload);
  const nextEdges = edges.reduce((currentEdges, edge) => input.addOutpaintEdge(edge, currentEdges), input.beforeSnapshot.edges);
  const nextNodes = edges.reduce(
    (nodes, edge) => input.ensureReferenceForOutpaintEdge(nodes, edge),
    [
      ...input.beforeSnapshot.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })),
      ...resultNodes,
    ]
  );
  const selectedResultNodeId = resultNodes[0]?.id ?? null;
  const selectedNodeIds = selectedResultNodeId ? [selectedResultNodeId] : [];
  const afterSnapshot = input.createSnapshot(nextNodes, nextEdges, {
    selectedNodeId: selectedResultNodeId,
    selectedNodeIds,
    selectedEdgeIds: [],
  });
  const createdNodeIds = resultNodes.map((node) => node.id);

  return {
    afterSnapshot,
    resultNodes,
    edges,
    selectedNodeIds,
    historyItemPayloads,
    noticeMessage:
      actualResultCount > 1 ? `扩图完成，已从原图接出 ${actualResultCount} 张结果。` : "扩图完成，已从原图接出新图片节点。",
    historyLabel: actualResultCount > 1 ? `扩图接出 ${actualResultCount} 张图片` : "扩图接出图片",
    diagnostics: {
      runId: input.runId,
      sourceNodeId: input.sourceNode.id,
      createdNodeIds,
      actualResultCount,
      requestedCount: input.requestedCount,
    },
    createdNodeIds,
    actualResultCount,
  };
}
