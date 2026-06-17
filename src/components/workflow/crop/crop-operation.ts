import type { HistoryItem } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import type {
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";
import type { CropAspectPreset, CropPixelRect, CropRect, CropSize } from "./crop-geometry";

export type CropHistoryItemPayload = Partial<HistoryItem> &
  Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">;

type ImageCropOperationInput = {
  activeCanvasId: string;
  beforeSnapshot: CanvasSnapshot;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  safeSourceImageUrl: string | undefined;
  sourceFrameSize: CropSize;
  sourceNaturalSize: CropSize;
  cropFrameRect: CropRect;
  cropPixelRect: CropPixelRect;
  aspectRatioPreset: CropAspectPreset;
  cropAssetId: string;
  displayUrl: string;
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
  storage?: "asset-media" | "indexeddb";
  imageName: string;
  generatedAt: number;
  runId: string;
  startedAt: string;
  completedAt: string;
  prompt: string;
  aspectRatio: string;
  displaySize: CropSize;
  resultNodePosition: { x: number; y: number };
  visualOperation: "crop";
  createImageNode: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
  addCropEdge: (cropEdge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForCropEdge: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
  createSnapshot: (
    nodes: WorkflowCanvasNode[],
    edges: WorkflowCanvasEdge[],
    selection: CanvasSelectionSnapshot
  ) => CanvasSnapshot;
};

export type ImageCropOperationResult = {
  afterSnapshot: CanvasSnapshot;
  cropNodeId: string;
  cropNode: WorkflowCanvasNode;
  edge: WorkflowCanvasEdge;
  historyItemPayload: CropHistoryItemPayload;
  noticeMessage: string;
  resultDimensions: CropSize;
  diagnostics: {
    runId: string;
    assetId: string;
    sourceNodeId: string;
    resultNodeId: string;
  };
};

function updateImageOutputArtifacts(
  outputs: WorkflowCanvasNode["data"]["outputs"],
  artifactIds: string[]
) {
  return outputs.map((output) => (output.id === "image" ? { ...output, artifactIds } : output));
}

function buildCropResultStorageMetadata(input: ImageCropOperationInput) {
  return {
    ...(input.mediaRef
      ? {
          storage: "asset-media",
          mediaRef: input.mediaRef,
          thumbnailRef: input.thumbnailRef ?? input.mediaRef,
          previewRef: input.previewRef ?? input.mediaRef,
        }
      : { storage: "indexeddb" }),
    ...(input.thumbnailUrl ? { thumbnailUrl: input.thumbnailUrl } : {}),
    ...(input.previewUrl ? { previewUrl: input.previewUrl } : {}),
    ...(input.mimeType ? { mimeType: input.mimeType } : {}),
    ...(input.sizeBytes ? { sizeBytes: input.sizeBytes } : {}),
  };
}

function buildCropHistoryMediaFields(input: ImageCropOperationInput) {
  const historyUrl = input.mediaRef ?? input.displayUrl;

  return {
    url: historyUrl,
    thumbnailUrl: input.thumbnailRef ?? input.mediaRef ?? input.thumbnailUrl ?? historyUrl,
    previewUrl: input.previewRef ?? input.mediaRef ?? input.previewUrl ?? historyUrl,
    ...(input.mediaRef ? { mediaRef: input.mediaRef } : {}),
    ...(input.thumbnailRef || input.mediaRef ? { thumbnailRef: input.thumbnailRef ?? input.mediaRef } : {}),
    ...(input.previewRef || input.mediaRef ? { previewRef: input.previewRef ?? input.mediaRef } : {}),
    ...(input.mimeType ? { mimeType: input.mimeType } : {}),
    ...(input.sizeBytes ? { sizeBytes: input.sizeBytes } : {}),
  };
}

export function buildImageCropOperation(input: ImageCropOperationInput): ImageCropOperationResult {
  const resultNode = input.createImageNode(input.resultNodePosition, input.beforeSnapshot.nodes.length);
  const inputArtifactIds = [input.sourceImageParams.sourceImageArtifactId || input.sourceNode.id].filter(
    (id): id is string => Boolean(id)
  );
  const artifact: WorkflowArtifact = {
    id: input.cropAssetId,
    kind: "image",
    label: input.imageName,
    createdAt: input.completedAt,
    sourceNodeId: resultNode.id,
    sourceOutputId: "image",
    url: input.displayUrl,
    width: input.cropPixelRect.width,
    height: input.cropPixelRect.height,
    metadata: {
      ...buildCropResultStorageMetadata(input),
      sourceKind: "generated",
      editMode: "crop",
      sourceNodeId: input.sourceNode.id,
      resultNodeId: resultNode.id,
      sourceImageUrl: input.safeSourceImageUrl,
      sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
      sourceFrameSize: input.sourceFrameSize,
      sourceNaturalSize: input.sourceNaturalSize,
      cropFrameRect: input.cropFrameRect,
      cropPixelRect: input.cropPixelRect,
      aspectRatioPreset: input.aspectRatioPreset,
      targetAspectRatio: input.aspectRatio,
    },
  };
  const historyEntry: WorkflowNodeRunHistoryEntry = {
    id: input.runId,
    status: "success",
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    inputArtifactIds,
    outputArtifactIds: [artifact.id],
    message: "裁剪完成",
  };
  const resultParams: WorkflowImageParams = {
    ...(resultNode.data.params as WorkflowImageParams),
    prompt: input.prompt,
    model: "local-crop",
    sourceKind: "generated",
    sourcePrompt: input.prompt,
    sourceModelName: "local-crop",
    sourceImageUrl: input.displayUrl,
    sourceImageName: input.imageName,
    sourceImageArtifactId: input.cropAssetId,
    sourceImageWidth: input.cropPixelRect.width,
    sourceImageHeight: input.cropPixelRect.height,
    aspectRatio: input.aspectRatio,
    quality: input.sourceImageParams.quality,
    resolution: input.sourceImageParams.resolution,
    multiplier: "1x",
    price: input.sourceImageParams.price,
    displayImageWidth: input.displaySize.width,
    displayImageHeight: input.displaySize.height,
  };
  const cropNode: WorkflowCanvasNode = {
    ...resultNode,
    selected: true,
    data: {
      ...resultNode.data,
      title: "裁剪",
      eyebrow: "图片",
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
      cropPixelRect: input.cropPixelRect,
    },
  };
  const cropEdge: WorkflowCanvasEdge = {
    id: `edge-${input.sourceNode.id}-${resultNode.id}-crop-${input.generatedAt}`,
    source: input.sourceNode.id,
    sourceHandle: "right",
    target: resultNode.id,
    targetHandle: "left",
    type: "workflow",
    animated: false,
  };
  const nextEdges = input.addCropEdge(cropEdge, input.beforeSnapshot.edges);
  const nextNodes = input.ensureReferenceForCropEdge(
    [
      ...input.beforeSnapshot.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })),
      cropNode,
    ],
    cropEdge
  );
  const afterSnapshot = input.createSnapshot(nextNodes, nextEdges, {
    selectedNodeId: cropNode.id,
    selectedNodeIds: [cropNode.id],
    selectedEdgeIds: [],
  });
  const historyItemPayload: CropHistoryItemPayload = {
    canvasId: input.activeCanvasId,
    mediaType: "image",
    status: "success",
    source: "image_to_image",
    title: input.imageName,
    ...buildCropHistoryMediaFields(input),
    nodeId: resultNode.id,
    runId: input.runId,
    assetId: input.cropAssetId,
    prompt: input.prompt,
    modelName: "local-crop",
    params: {
      editMode: "crop",
      sourceNodeId: input.sourceNode.id,
      resultNodeId: resultNode.id,
      sourceImageUrl: input.safeSourceImageUrl,
      sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
      sourceFrameSize: input.sourceFrameSize,
      sourceNaturalSize: input.sourceNaturalSize,
      cropFrameRect: input.cropFrameRect,
      cropPixelRect: input.cropPixelRect,
      aspectRatioPreset: input.aspectRatioPreset,
      targetAspectRatio: input.aspectRatio,
    },
    width: input.cropPixelRect.width,
    height: input.cropPixelRect.height,
  };

  return {
    afterSnapshot,
    cropNodeId: cropNode.id,
    cropNode,
    edge: cropEdge,
    historyItemPayload,
    noticeMessage: "裁剪完成，已从原图接出新图片节点。",
    resultDimensions: {
      width: input.cropPixelRect.width,
      height: input.cropPixelRect.height,
    },
    diagnostics: {
      runId: input.runId,
      assetId: input.cropAssetId,
      sourceNodeId: input.sourceNode.id,
      resultNodeId: resultNode.id,
    },
  };
}
