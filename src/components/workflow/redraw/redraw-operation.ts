import type { HistoryItem, HistoryUpdateInput } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import type {
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

export type RedrawProcessMode = "auto" | "manual";

export type RedrawHistoryItemPayload = Partial<HistoryItem> &
  Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">;

export type RedrawHistoryParams = Record<string, unknown> & {
  editMode: "redraw";
  redrawProcessMode: RedrawProcessMode;
  composeMode?: "pixel_locked";
  lockUnmaskedPixels: boolean;
  hasMask: true;
  sourceNodeId: string;
  resultNodeId: string;
  sourceImageUrl: string;
  sourceImageArtifactId?: string;
  maskWidth: number;
  maskHeight: number;
  aspectRatio: string;
  quality: WorkflowImageParams["quality"];
  resolution: WorkflowImageParams["resolution"];
  multiplier: string;
};

export type RedrawOperationImageInput = {
  sourceUrl: string;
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
  dimensions: {
    width?: number;
    height?: number;
  };
  metadata?: Record<string, unknown>;
  artifactCreatedAt: string;
};

export type RedrawSuccessHistoryItemPayloadEntry = {
  batchIndex: number;
  nodeId: string;
  updateExistingPrimary: boolean;
  patch: HistoryUpdateInput;
  createPayload: RedrawHistoryItemPayload;
};

type RedrawEdgeDependencies = {
  addRedrawEdge: (redrawEdge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForRedrawEdge: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
};

type RedrawNodeDataDependencies = {
  upsertNodeArtifact: (artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) => WorkflowArtifact[];
  upsertNodeHistoryEntry: (
    history: WorkflowNodeRunHistoryEntry[],
    entry: WorkflowNodeRunHistoryEntry
  ) => WorkflowNodeRunHistoryEntry[];
  updateNodeOutputArtifacts: (
    outputs: WorkflowCanvasNode["data"]["outputs"],
    outputId: string,
    artifactIds: string[]
  ) => WorkflowCanvasNode["data"]["outputs"];
};

type BuildImageRedrawRunningOperationInput = RedrawEdgeDependencies & {
  activeCanvasId: string;
  beforeSnapshot: CanvasSnapshot;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  sourceImageUrl: string;
  maskWidth: number;
  maskHeight: number;
  prompt: string;
  redrawProcessMode: RedrawProcessMode;
  lockUnmaskedPixels: boolean;
  redrawMultiplier: string;
  runId: string;
  startedAt: string;
  resultNodePosition: { x: number; y: number };
  edgeCreatedAt: number;
  createImageNode: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
};

export type ImageRedrawRunningOperationResult = {
  runningNodes: WorkflowCanvasNode[];
  runningEdges: WorkflowCanvasEdge[];
  resultBaseNode: WorkflowCanvasNode;
  resultNodeId: string;
  edge: WorkflowCanvasEdge;
  historyParams: RedrawHistoryParams;
  inputArtifactIds: string[];
  runningHistoryItemPayload: RedrawHistoryItemPayload;
  noticeMessage: string;
  diagnostics: {
    runId: string;
    sourceNodeId: string;
    resultNodeId: string;
    redrawProcessMode: RedrawProcessMode;
    lockUnmaskedPixels: boolean;
  };
};

type BuildImageRedrawSuccessOperationInput = RedrawEdgeDependencies &
  RedrawNodeDataDependencies & {
    activeCanvasId: string;
    currentSnapshot: CanvasSnapshot;
    sourceNode: WorkflowCanvasNode;
    sourceImageParams: WorkflowImageParams;
    sourceImageUrl: string;
    resultBaseNode: WorkflowCanvasNode;
    edge: WorkflowCanvasEdge;
    historyParams: RedrawHistoryParams;
    inputArtifactIds: string[];
    runId: string;
    historyStartedAt: string;
    completedAt: string;
    generatedAt: number;
    prompt: string;
    redrawProcessMode: RedrawProcessMode;
    lockUnmaskedPixels: boolean;
    redrawMultiplier: string;
    results: RedrawOperationImageInput[];
    createSnapshot: (
      nodes: WorkflowCanvasNode[],
      edges: WorkflowCanvasEdge[],
      selection: CanvasSelectionSnapshot
    ) => CanvasSnapshot;
  };

export type ImageRedrawSuccessOperationResult = {
  afterSnapshot: CanvasSnapshot;
  resultNodeId: string;
  edge: WorkflowCanvasEdge;
  artifactIds: string[];
  historyItemPayloads: RedrawSuccessHistoryItemPayloadEntry[];
  noticeMessage: string;
  historyLabel: string;
  diagnostics: {
    runId: string;
    sourceNodeId: string;
    resultNodeId: string;
    artifactIds: string[];
    actualResultCount: number;
  };
  actualResultCount: number;
};

type BuildImageRedrawFailurePatchInput = Pick<RedrawNodeDataDependencies, "upsertNodeHistoryEntry"> & {
  nodes: WorkflowCanvasNode[];
  resultNodeId: string;
  runId: string;
  startedAt: string;
  completedAt: string;
  inputArtifactIds: string[];
  message: string;
};

export type ImageRedrawFailurePatchResult = {
  nodes: WorkflowCanvasNode[];
  diagnostics: {
    runId: string;
    resultNodeId: string;
    status: "error";
  };
};

function buildRedrawResultStorageMetadata(result: RedrawOperationImageInput) {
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

function buildRedrawResultHistoryMediaFields(result: RedrawOperationImageInput) {
  const historyUrl = result.mediaRef ?? result.sourceUrl;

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

export function buildImageRedrawRunningOperation(
  input: BuildImageRedrawRunningOperationInput
): ImageRedrawRunningOperationResult {
  const resultBaseNode = input.createImageNode(input.resultNodePosition, input.beforeSnapshot.nodes.length);
  const inputArtifactIds = [input.sourceImageParams.sourceImageArtifactId || input.sourceNode.id].filter(
    (id): id is string => Boolean(id)
  );
  const historyParams: RedrawHistoryParams = {
    editMode: "redraw",
    redrawProcessMode: input.redrawProcessMode,
    ...(input.lockUnmaskedPixels ? { composeMode: "pixel_locked" as const, lockUnmaskedPixels: true } : { lockUnmaskedPixels: false }),
    hasMask: true,
    sourceNodeId: input.sourceNode.id,
    resultNodeId: resultBaseNode.id,
    sourceImageUrl: input.sourceImageUrl,
    sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
    maskWidth: input.maskWidth,
    maskHeight: input.maskHeight,
    aspectRatio: input.sourceImageParams.aspectRatio,
    quality: input.sourceImageParams.quality,
    resolution: input.sourceImageParams.resolution,
    multiplier: input.redrawMultiplier,
  };
  const runningHistoryEntry: WorkflowNodeRunHistoryEntry = {
    id: input.runId,
    status: "running",
    startedAt: input.startedAt,
    inputArtifactIds,
    outputArtifactIds: [],
    message: "局部重绘中",
  };
  const runningResultParams: WorkflowImageParams = {
    ...(resultBaseNode.data.params as WorkflowImageParams),
    prompt: input.prompt,
    model: input.sourceImageParams.model,
    aspectRatio: input.sourceImageParams.aspectRatio,
    quality: input.sourceImageParams.quality,
    resolution: input.sourceImageParams.resolution,
    multiplier: input.redrawMultiplier,
    price: input.sourceImageParams.price,
  };
  const runningResultNode: WorkflowCanvasNode = {
    ...resultBaseNode,
    selected: true,
    data: {
      ...resultBaseNode.data,
      status: "running",
      runningStartedAt: input.startedAt,
      canCancelGeneration: false,
      params: runningResultParams,
      history: [runningHistoryEntry],
      error: undefined,
    },
  };
  const redrawEdge: WorkflowCanvasEdge = {
    id: `edge-${input.sourceNode.id}-${resultBaseNode.id}-${input.edgeCreatedAt}`,
    source: input.sourceNode.id,
    sourceHandle: "right",
    target: resultBaseNode.id,
    targetHandle: "left",
    type: "workflow",
    animated: false,
  };
  const runningNodes = input.ensureReferenceForRedrawEdge(
    [...input.beforeSnapshot.nodes.map((currentNode): WorkflowCanvasNode => ({ ...currentNode, selected: false })), runningResultNode],
    redrawEdge
  );
  const runningEdges = input.addRedrawEdge(redrawEdge, input.beforeSnapshot.edges);
  const runningHistoryItemPayload: RedrawHistoryItemPayload = {
    canvasId: input.activeCanvasId,
    mediaType: "image",
    status: "running",
    source: "image_to_image",
    title: `${input.sourceNode.data.title} 局部重绘中`,
    nodeId: resultBaseNode.id,
    runId: input.runId,
    prompt: input.prompt,
    modelName: input.sourceImageParams.model,
    params: historyParams,
  };

  return {
    runningNodes,
    runningEdges,
    resultBaseNode,
    resultNodeId: resultBaseNode.id,
    edge: redrawEdge,
    historyParams,
    inputArtifactIds,
    runningHistoryItemPayload,
    noticeMessage: "局部重绘中，已从原图接出新的图片节点。",
    diagnostics: {
      runId: input.runId,
      sourceNodeId: input.sourceNode.id,
      resultNodeId: resultBaseNode.id,
      redrawProcessMode: input.redrawProcessMode,
      lockUnmaskedPixels: input.lockUnmaskedPixels,
    },
  };
}

export function buildImageRedrawSuccessOperation(
  input: BuildImageRedrawSuccessOperationInput
): ImageRedrawSuccessOperationResult {
  const actualResultCount = input.results.length;
  if (actualResultCount <= 0) {
    throw new Error("图片重绘接口没有返回可用图片。");
  }

  const currentSourceNode = input.currentSnapshot.nodes.find((currentNode) => currentNode.id === input.sourceNode.id);
  if (!currentSourceNode || currentSourceNode.data.kind !== "image") {
    throw new Error("源图片节点已不存在，无法接出重绘结果。");
  }
  const currentResultNode = input.currentSnapshot.nodes.find((currentNode) => currentNode.id === input.resultBaseNode.id);
  if (!currentResultNode || currentResultNode.data.kind !== "image") {
    throw new Error("重绘结果节点已不存在，无法写入生成结果。");
  }

  const generatedResults = input.results.map((result, index) => {
    const artifactId = result.imageArtifactId || `artifact-${input.resultBaseNode.id}-redraw-${input.generatedAt}-${index + 1}`;
    const artifact: WorkflowArtifact = {
      id: artifactId,
      kind: "image",
      label: result.imageName,
      createdAt: result.artifactCreatedAt,
      sourceNodeId: input.resultBaseNode.id,
      sourceOutputId: "image",
      url: result.displayUrl,
      width: result.dimensions.width,
      height: result.dimensions.height,
      metadata: {
        ...(result.metadata ?? {}),
        ...buildRedrawResultStorageMetadata(result),
        sourceKind: "generated",
        editMode: "redraw",
        redrawProcessMode: input.redrawProcessMode,
        lockUnmaskedPixels: input.lockUnmaskedPixels,
        ...(input.lockUnmaskedPixels ? { composeMode: "pixel_locked" } : {}),
        hasMask: true,
        sourceNodeId: input.sourceNode.id,
        resultNodeId: input.resultBaseNode.id,
        sourceImageUrl: input.sourceImageUrl,
        sourceImageArtifactId: input.sourceImageParams.sourceImageArtifactId,
        userPrompt: input.prompt,
        sourcePrompt: input.prompt,
        sourceModelName: input.sourceImageParams.model,
        quality: input.sourceImageParams.quality,
        resolution: input.sourceImageParams.resolution,
        batchIndex: index + 1,
        batchCount: actualResultCount,
      },
    };

    return {
      ...result,
      artifact,
    };
  });
  const firstGeneratedResult = generatedResults[0];
  if (!firstGeneratedResult) {
    throw new Error("图片重绘接口没有返回可用图片。");
  }

  const artifactIds = generatedResults.map((result) => result.artifact.id);
  const resultHistoryEntry: WorkflowNodeRunHistoryEntry = {
    id: input.runId,
    status: "success",
    startedAt: input.historyStartedAt,
    completedAt: input.completedAt,
    inputArtifactIds: input.inputArtifactIds,
    outputArtifactIds: artifactIds,
    message: actualResultCount > 1 ? `局部重绘完成，共 ${actualResultCount} 张` : "局部重绘完成",
  };
  const resultParams: WorkflowImageParams = {
    ...(input.resultBaseNode.data.params as WorkflowImageParams),
    prompt: input.prompt,
    model: input.sourceImageParams.model,
    sourceKind: "generated",
    sourcePrompt: input.prompt,
    sourceModelName: input.sourceImageParams.model,
    sourceImageUrl: firstGeneratedResult.displayUrl,
    sourceImageName: firstGeneratedResult.imageName,
    sourceImageArtifactId: firstGeneratedResult.artifact.id,
    sourceImageWidth: firstGeneratedResult.dimensions.width,
    sourceImageHeight: firstGeneratedResult.dimensions.height,
    aspectRatio: input.sourceImageParams.aspectRatio,
    quality: input.sourceImageParams.quality,
    resolution: input.sourceImageParams.resolution,
    multiplier: input.redrawMultiplier,
    price: input.sourceImageParams.price,
    displayImageWidth: undefined,
    displayImageHeight: undefined,
  };
  const nextEdges = input.currentSnapshot.edges.some((edge) => edge.id === input.edge.id)
    ? input.currentSnapshot.edges
    : input.addRedrawEdge(input.edge, input.currentSnapshot.edges);
  const nextNodes = input.ensureReferenceForRedrawEdge(
    input.currentSnapshot.nodes.map((currentNode): WorkflowCanvasNode => {
      if (currentNode.id !== input.resultBaseNode.id || currentNode.data.kind !== "image") {
        return { ...currentNode, selected: false };
      }

      return {
        ...currentNode,
        selected: true,
        data: {
          ...currentNode.data,
          status: "success",
          runningStartedAt: undefined,
          canCancelGeneration: false,
          params: resultParams,
          artifacts: generatedResults.reduce(
            (artifacts, result) => input.upsertNodeArtifact(artifacts, result.artifact),
            currentNode.data.artifacts ?? []
          ),
          history: input.upsertNodeHistoryEntry(currentNode.data.history ?? [], resultHistoryEntry),
          outputs: input.updateNodeOutputArtifacts(currentNode.data.outputs, "image", artifactIds),
          error: undefined,
        },
      };
    }),
    input.edge
  );
  const afterSnapshot = input.createSnapshot(nextNodes, nextEdges, {
    selectedNodeId: input.resultBaseNode.id,
    selectedNodeIds: [input.resultBaseNode.id],
    selectedEdgeIds: [],
  });
  const historyItemPayloads = generatedResults.map((result, index) => {
    const resultHistoryParams: Record<string, unknown> = {
      ...input.historyParams,
      ...(result.artifact.metadata ?? {}),
    };
    const title = actualResultCount > 1 ? `${input.sourceNode.data.title} 重绘结果 ${index + 1}` : result.imageName;
    const historyMediaFields = buildRedrawResultHistoryMediaFields(result);
    const patch: HistoryUpdateInput = {
      status: "success",
      title,
      nodeId: input.resultBaseNode.id,
      ...historyMediaFields,
      assetId: result.artifact.id,
      width: result.dimensions.width,
      height: result.dimensions.height,
      params: resultHistoryParams,
    };
    const createPayload: RedrawHistoryItemPayload = {
      canvasId: input.activeCanvasId,
      mediaType: "image",
      status: "success",
      source: "image_to_image",
      title,
      ...historyMediaFields,
      nodeId: input.resultBaseNode.id,
      runId: input.runId,
      assetId: result.artifact.id,
      prompt: input.prompt,
      modelName: input.sourceImageParams.model,
      params: resultHistoryParams,
      width: result.dimensions.width,
      height: result.dimensions.height,
    };

    return {
      batchIndex: index + 1,
      nodeId: input.resultBaseNode.id,
      updateExistingPrimary: index === 0,
      patch,
      createPayload,
    };
  });

  return {
    afterSnapshot,
    resultNodeId: input.resultBaseNode.id,
    edge: input.edge,
    artifactIds,
    historyItemPayloads,
    noticeMessage:
      actualResultCount > 1
        ? `局部重绘完成，已从原图接出 ${actualResultCount} 张结果。`
        : "局部重绘完成，已从原图接出新图片节点。",
    historyLabel: actualResultCount > 1 ? `局部重绘接出 ${actualResultCount} 张图片` : "局部重绘接出图片",
    diagnostics: {
      runId: input.runId,
      sourceNodeId: input.sourceNode.id,
      resultNodeId: input.resultBaseNode.id,
      artifactIds,
      actualResultCount,
    },
    actualResultCount,
  };
}

export function buildImageRedrawFailurePatch(
  input: BuildImageRedrawFailurePatchInput
): ImageRedrawFailurePatchResult {
  return {
    nodes: input.nodes.map((currentNode) =>
      currentNode.id === input.resultNodeId && currentNode.data.kind === "image"
        ? {
            ...currentNode,
            data: {
              ...currentNode.data,
              status: "error",
              runningStartedAt: undefined,
              canCancelGeneration: false,
              history: input.upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                id: input.runId,
                status: "error",
                startedAt: input.startedAt,
                completedAt: input.completedAt,
                inputArtifactIds: input.inputArtifactIds,
                outputArtifactIds: [],
                message: input.message,
              }),
              error: {
                message: input.message,
                code: "image_redraw_failed",
                at: input.completedAt,
              },
            },
          }
        : currentNode
    ),
    diagnostics: {
      runId: input.runId,
      resultNodeId: input.resultNodeId,
      status: "error",
    },
  };
}
