import type { HistoryItem } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { getImageFrameSize } from "../canvas-core/canvas-image-frame-size";
import type { PreparedRemoteImageResultAsset } from "../image-result-asset";
import type {
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";
import type { MultiAngleEditorValue } from "./multi-angle-editor-state";
import type { MultiAngleOutputSizeDecision } from "./multi-angle-types";

export type MultiAngleHistoryItemPayload = Partial<HistoryItem> &
  Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">;

export type MultiAngleOperationImageInput = PreparedRemoteImageResultAsset & {
  imageName: string;
  completedAt: string;
};

export type MultiAngleHistoryItemPayloadEntry = {
  payload: MultiAngleHistoryItemPayload;
  nodeId: string;
  batchIndex: number;
};

export type BuildMultiAngleGenerationOperationInput = {
  activeCanvasId: string;
  beforeSnapshot: CanvasSnapshot;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  safeSourceImageUrl?: string;
  editorValue: MultiAngleEditorValue;
  prompt: string;
  outputSize: MultiAngleOutputSizeDecision;
  requestedCount: number;
  generatedAt: number;
  runId: string;
  startedAt: string;
  resultNodeGap: number;
  results: MultiAngleOperationImageInput[];
  createImageNode: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
  addResultEdge: (edge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForResultEdge: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
  createSnapshot: (
    nodes: WorkflowCanvasNode[],
    edges: WorkflowCanvasEdge[],
    selection: CanvasSelectionSnapshot
  ) => CanvasSnapshot;
};

export type MultiAngleGenerationOperationResult = {
  afterSnapshot: CanvasSnapshot;
  resultNodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  historyItemPayloads: MultiAngleHistoryItemPayloadEntry[];
  noticeMessage: string;
  historyLabel: string;
  createdNodeIds: string[];
  actualResultCount: number;
};

function updateImageOutputArtifacts(
  outputs: WorkflowCanvasNode["data"]["outputs"],
  artifactIds: string[]
) {
  return outputs.map((output) => (output.id === "image" ? { ...output, artifactIds } : output));
}

function buildResultStorageMetadata(result: MultiAngleOperationImageInput) {
  return {
    ...(result.mediaRef
      ? {
          storage: "asset-media",
          mediaRef: result.mediaRef,
          thumbnailRef: result.thumbnailRef ?? result.mediaRef,
          previewRef: result.previewRef ?? result.mediaRef,
        }
      : result.assetId
        ? { storage: "indexeddb" }
        : {}),
    ...(result.thumbnailUrl ? { thumbnailUrl: result.thumbnailUrl } : {}),
    ...(result.previewUrl ? { previewUrl: result.previewUrl } : {}),
    ...(result.mimeType ? { mimeType: result.mimeType } : {}),
    ...(result.sizeBytes ? { sizeBytes: result.sizeBytes } : {}),
  };
}

function buildHistoryMediaFields(result: MultiAngleOperationImageInput) {
  const historyUrl = result.mediaRef ?? result.sourceUrl;

  return {
    url: historyUrl,
    thumbnailUrl: result.thumbnailRef ?? result.mediaRef ?? result.thumbnailUrl ?? historyUrl,
    previewUrl: result.previewRef ?? result.mediaRef ?? result.previewUrl ?? historyUrl,
    ...(result.mediaRef ? { mediaRef: result.mediaRef } : {}),
    ...(result.thumbnailRef || result.mediaRef
      ? { thumbnailRef: result.thumbnailRef ?? result.mediaRef }
      : {}),
    ...(result.previewRef || result.mediaRef
      ? { previewRef: result.previewRef ?? result.mediaRef }
      : {}),
    ...(result.mimeType ? { mimeType: result.mimeType } : {}),
    ...(result.sizeBytes ? { sizeBytes: result.sizeBytes } : {}),
  };
}

function getSourceDisplayFrame(params: WorkflowImageParams) {
  const fallback = getImageFrameSize(
    params.sourceImageWidth,
    params.sourceImageHeight,
    params.aspectRatio
  );
  const hasSavedDisplaySize =
    typeof params.displayImageWidth === "number" &&
    Number.isFinite(params.displayImageWidth) &&
    params.displayImageWidth > 0 &&
    typeof params.displayImageHeight === "number" &&
    Number.isFinite(params.displayImageHeight) &&
    params.displayImageHeight > 0;

  return hasSavedDisplaySize
    ? { width: params.displayImageWidth as number, height: params.displayImageHeight as number }
    : fallback;
}

export function buildMultiAngleGenerationOperation(
  input: BuildMultiAngleGenerationOperationInput
): MultiAngleGenerationOperationResult {
  const actualResultCount = input.results.length;
  if (actualResultCount <= 0) {
    throw new Error("多角度图片生成接口没有返回可用图片。");
  }

  const sourceFrame = getSourceDisplayFrame(input.sourceImageParams);
  const firstResult = input.results[0];
  const resultFrame = getImageFrameSize(
    firstResult?.width,
    firstResult?.height,
    input.outputSize.aspectRatio
  );
  const providerId = input.editorValue.providerId?.trim() || undefined;
  const inputArtifactIds = [
    input.sourceImageParams.sourceImageArtifactId || input.sourceNode.id,
  ].filter((id): id is string => Boolean(id));
  const historyParams = {
    editMode: "multi-angle",
    sourceNodeId: input.sourceNode.id,
    sourceImageUrl: input.safeSourceImageUrl,
    sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
    camera: { ...input.editorValue.camera },
    presetId: input.editorValue.presetId,
    userPrompt: input.editorValue.userPrompt,
    model: input.editorValue.model,
    providerId,
    count: input.requestedCount,
    targetAspectRatio: input.outputSize.aspectRatio,
    resolution: input.outputSize.resolution,
  };

  const generatedResults = input.results.map((result, index) => {
    const resultNode = input.createImageNode(
      {
        x:
          input.sourceNode.position.x +
          sourceFrame.width +
          input.resultNodeGap +
          index * (resultFrame.width + input.resultNodeGap),
        y: input.sourceNode.position.y,
      },
      input.beforeSnapshot.nodes.length + index
    );
    const artifactId = result.assetId || `artifact-${resultNode.id}-multi-angle-${input.generatedAt}-${index + 1}`;
    const artifact: WorkflowArtifact = {
      id: artifactId,
      kind: "image",
      label: result.imageName,
      createdAt: result.completedAt,
      sourceNodeId: resultNode.id,
      sourceOutputId: "image",
      url: result.displayUrl,
      width: result.width,
      height: result.height,
      metadata: {
        ...buildResultStorageMetadata(result),
        sourceKind: "generated",
        editMode: "multi-angle",
        sourceNodeId: input.sourceNode.id,
        resultNodeId: resultNode.id,
        sourceImageUrl: input.safeSourceImageUrl,
        sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
        sourcePrompt: input.prompt,
        userPrompt: input.editorValue.userPrompt,
        sourceModelName: input.editorValue.model,
        providerId,
        camera: { ...input.editorValue.camera },
        presetId: input.editorValue.presetId,
        targetAspectRatio: input.outputSize.aspectRatio,
        resolution: input.outputSize.resolution,
        requestedCount: input.requestedCount,
        batchIndex: index + 1,
        batchCount: actualResultCount,
      },
    };
    const historyEntry: WorkflowNodeRunHistoryEntry = {
      id: `${input.runId}-${index + 1}`,
      status: "success",
      startedAt: input.startedAt,
      completedAt: result.completedAt,
      inputArtifactIds,
      outputArtifactIds: [artifact.id],
      message: "多角度生成完成",
    };
    const resultParams: WorkflowImageParams = {
      ...(resultNode.data.params as WorkflowImageParams),
      prompt: input.prompt,
      model: input.editorValue.model,
      ...(providerId ? { providerId } : {}),
      sourceKind: "generated",
      sourcePrompt: input.prompt,
      sourceModelName: input.editorValue.model,
      sourceImageUrl: result.displayUrl,
      sourceImageName: result.imageName,
      sourceImageArtifactId: artifact.id,
      sourceImageWidth: result.width,
      sourceImageHeight: result.height,
      aspectRatio: input.outputSize.aspectRatio,
      quality: input.sourceImageParams.quality,
      resolution: input.outputSize.resolution,
      multiplier: `${input.requestedCount}x`,
      price: input.sourceImageParams.price,
      displayImageWidth: resultFrame.width,
      displayImageHeight: resultFrame.height,
    };
    const node: WorkflowCanvasNode = {
      ...resultNode,
      selected: index === 0,
      data: {
        ...resultNode.data,
        title: actualResultCount > 1 ? `多角度结果 ${index + 1}` : "多角度结果",
        eyebrow: "MULTI ANGLE",
        status: "success",
        runningStartedAt: undefined,
        canCancelGeneration: false,
        params: resultParams,
        artifacts: [artifact],
        history: [historyEntry],
        outputs: updateImageOutputArtifacts(resultNode.data.outputs, [artifact.id]),
        error: undefined,
        visualOperation: "multi-angle",
        sourceNodeId: input.sourceNode.id,
        sourceImageUrl: input.safeSourceImageUrl,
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
    const historyItemPayload: MultiAngleHistoryItemPayload = {
      canvasId: input.activeCanvasId,
      mediaType: "image",
      status: "success",
      source: "image_to_image",
      title:
        actualResultCount > 1
          ? `${input.sourceNode.data.title} 多角度结果 ${index + 1}`
          : result.imageName,
      ...buildHistoryMediaFields(result),
      nodeId: resultNode.id,
      runId: input.runId,
      assetId: artifact.id,
      prompt: input.prompt,
      modelName: input.editorValue.model,
      params: { ...historyParams, resultNodeId: resultNode.id, batchIndex: index + 1 },
      width: result.width,
      height: result.height,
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
  const nextEdges = edges.reduce(
    (currentEdges, edge) => input.addResultEdge(edge, currentEdges),
    input.beforeSnapshot.edges
  );
  const nextNodes = edges.reduce(
    (nodes, edge) => input.ensureReferenceForResultEdge(nodes, edge),
    [
      ...input.beforeSnapshot.nodes.map((currentNode): WorkflowCanvasNode => ({
        ...currentNode,
        selected: false,
      })),
      ...resultNodes,
    ]
  );
  const selectedNodeId = resultNodes[0]?.id ?? null;
  const afterSnapshot = input.createSnapshot(nextNodes, nextEdges, {
    selectedNodeId,
    selectedNodeIds: selectedNodeId ? [selectedNodeId] : [],
    selectedEdgeIds: [],
  });
  const createdNodeIds = resultNodes.map((node) => node.id);

  return {
    afterSnapshot,
    resultNodes,
    edges,
    historyItemPayloads,
    noticeMessage:
      actualResultCount > 1
        ? `多角度生成完成，已从原图接出 ${actualResultCount} 张结果。`
        : "多角度生成完成，已从原图接出新图片节点。",
    historyLabel:
      actualResultCount > 1
        ? `多角度生成 ${actualResultCount} 张图片`
        : "多角度生成图片",
    createdNodeIds,
    actualResultCount,
  };
}
