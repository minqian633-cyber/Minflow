import type { HistoryItem, HistorySource, HistoryUpdateInput } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import type {
  WorkflowArtifact,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

export type ImageGenerationHistoryItemPayload = Partial<HistoryItem> &
  Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">;

export type ImageGenerationOperationImageInput = {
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
  artifactCreatedAt: string;
};

export type ImageGenerationHistoryItemPayloadEntry = {
  batchIndex: number;
  nodeId: string;
  updateExistingPrimary: boolean;
  patch: HistoryUpdateInput;
  createPayload: ImageGenerationHistoryItemPayload;
};

export type ImageGenerationSuccessPayload = {
  targetNodeId: string;
  primaryResult: ImageGenerationOperationImageInput;
  artifacts: WorkflowArtifact[];
  artifactIds: string[];
  historyItemPayloads: ImageGenerationHistoryItemPayloadEntry[];
  noticeMessage: string;
  historyLabel: string;
  generatedImageUrl: string;
  generatedImageCount: number;
};

type ImageGenerationNodeDataDependencies = {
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

type BuildImageGenerationSuccessPayloadInput = {
  activeCanvasId: string;
  targetNode: WorkflowCanvasNode;
  imageParams: WorkflowImageParams;
  prompt: string;
  runId: string;
  generatedAt: number;
  historySource: HistorySource;
  historyParams: Record<string, unknown>;
  results: ImageGenerationOperationImageInput[];
};

type BuildImageGenerationSuccessOperationInput = ImageGenerationNodeDataDependencies & {
  beforeSnapshot: CanvasSnapshot;
  currentSnapshot: CanvasSnapshot;
  targetNode: WorkflowCanvasNode;
  imageParams: WorkflowImageParams;
  prompt: string;
  runId: string;
  historyStartedAt: string;
  completedAt: string;
  inputArtifactIds: string[];
  successPayload: ImageGenerationSuccessPayload;
  createSnapshot: (
    nodes: WorkflowCanvasNode[],
    edges: CanvasSnapshot["edges"],
    selection: CanvasSelectionSnapshot
  ) => CanvasSnapshot;
};

type ImageGenerationSuccessOperationResultBase = Omit<ImageGenerationSuccessPayload, "targetNodeId" | "primaryResult"> & {
  targetAvailable: boolean;
  generatedNodeIds: string[];
  diagnostics: {
    runId: string;
    targetNodeId: string;
    artifactIds: string[];
    generatedImageCount: number;
    targetAvailable: boolean;
  };
};

type ImageGenerationSuccessOperationCommittedResult = ImageGenerationSuccessOperationResultBase & {
  targetAvailable: true;
  afterSnapshot: CanvasSnapshot;
  beforeSnapshot: CanvasSnapshot;
  updatedTargetNode: WorkflowCanvasNode;
};

type ImageGenerationSuccessOperationDetachedResult = ImageGenerationSuccessOperationResultBase & {
  targetAvailable: false;
  afterSnapshot?: undefined;
  beforeSnapshot?: undefined;
  updatedTargetNode?: undefined;
};

export type ImageGenerationSuccessOperationResult =
  | ImageGenerationSuccessOperationCommittedResult
  | ImageGenerationSuccessOperationDetachedResult;

function buildImageResultStorageMetadata(result: ImageGenerationOperationImageInput) {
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

function buildImageResultHistoryMediaFields(result: ImageGenerationOperationImageInput) {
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

export function buildImageGenerationSuccessPayload(
  input: BuildImageGenerationSuccessPayloadInput
): ImageGenerationSuccessPayload {
  const generatedImageCount = input.results.length;
  if (generatedImageCount <= 0) {
    throw new Error("图片生成接口没有返回可用图片。");
  }

  const results = input.results.map((result, index) => ({
    ...result,
    imageArtifactId: result.imageArtifactId || `artifact-${input.targetNode.id}-image-${input.generatedAt}-${index + 1}`,
  }));
  const primaryResult = results[0];
  if (!primaryResult) {
    throw new Error("图片生成接口没有返回可用图片。");
  }

  const artifacts = results.map((result, index): WorkflowArtifact => {
    return {
      id: result.imageArtifactId,
      kind: "image",
      label: result.imageName,
      createdAt: result.artifactCreatedAt,
      sourceNodeId: input.targetNode.id,
      sourceOutputId: "image",
      url: result.displayUrl,
      width: result.dimensions.width,
      height: result.dimensions.height,
      metadata: {
        ...buildImageResultStorageMetadata(result),
        sourceKind: "generated",
        sourcePrompt: input.prompt,
        sourceModelName: input.imageParams.model,
        batchIndex: index + 1,
        batchCount: generatedImageCount,
      },
    };
  });
  const artifactIds = artifacts.map((artifact) => artifact.id);
  const historyItemPayloads = results.map((result, index): ImageGenerationHistoryItemPayloadEntry => {
    const resultArtifactId = artifacts[index]?.id ?? result.imageArtifactId;
    const title = generatedImageCount > 1 ? `${input.targetNode.data.title} 结果 ${index + 1}` : result.imageName;
    const historyMediaFields = buildImageResultHistoryMediaFields(result);
    const patch: HistoryUpdateInput = {
      status: "success",
      title,
      ...historyMediaFields,
      assetId: resultArtifactId,
      width: result.dimensions.width,
      height: result.dimensions.height,
    };
    const createPayload: ImageGenerationHistoryItemPayload = {
      canvasId: input.activeCanvasId,
      mediaType: "image",
      status: "success",
      source: input.historySource,
      title,
      ...historyMediaFields,
      nodeId: input.targetNode.id,
      runId: input.runId,
      assetId: resultArtifactId,
      prompt: input.prompt,
      modelName: input.imageParams.model,
      params: input.historyParams,
      width: result.dimensions.width,
      height: result.dimensions.height,
    };

    return {
      batchIndex: index + 1,
      nodeId: input.targetNode.id,
      updateExistingPrimary: index === 0,
      patch,
      createPayload,
    };
  });

  return {
    targetNodeId: input.targetNode.id,
    primaryResult,
    artifacts,
    artifactIds,
    historyItemPayloads,
    noticeMessage:
      generatedImageCount > 1
        ? `图片生成完成，已收纳为 ${generatedImageCount} 张结果。`
        : "图片生成完成，结果已回填到 Image 节点并写入历史。",
    historyLabel: generatedImageCount > 1 ? `生成 ${generatedImageCount} 张图片` : "生成图片",
    generatedImageUrl: primaryResult.displayUrl,
    generatedImageCount,
  };
}

export function buildImageGenerationSuccessOperation(
  input: BuildImageGenerationSuccessOperationInput
): ImageGenerationSuccessOperationResult {
  const currentTargetNode = input.currentSnapshot.nodes.find((currentNode) => currentNode.id === input.targetNode.id);
  const originalTargetNode = input.beforeSnapshot.nodes.find((currentNode) => currentNode.id === input.targetNode.id);
  const baseResult = {
    artifacts: input.successPayload.artifacts,
    artifactIds: input.successPayload.artifactIds,
    historyItemPayloads: input.successPayload.historyItemPayloads,
    noticeMessage: input.successPayload.noticeMessage,
    historyLabel: input.successPayload.historyLabel,
    generatedImageUrl: input.successPayload.generatedImageUrl,
    generatedImageCount: input.successPayload.generatedImageCount,
  };

  if (!currentTargetNode || currentTargetNode.data.kind !== "image") {
    return {
      ...baseResult,
      targetAvailable: false,
      generatedNodeIds: [],
      diagnostics: {
        runId: input.runId,
        targetNodeId: input.targetNode.id,
        artifactIds: input.successPayload.artifactIds,
        generatedImageCount: input.successPayload.generatedImageCount,
        targetAvailable: false,
      },
    };
  }

  const resultHistoryEntry: WorkflowNodeRunHistoryEntry = {
    id: input.runId,
    status: "success",
    startedAt: input.historyStartedAt,
    completedAt: input.completedAt,
    inputArtifactIds: input.inputArtifactIds,
    outputArtifactIds: input.successPayload.artifactIds,
    message:
      input.successPayload.generatedImageCount > 1
        ? `图片生成完成，共 ${input.successPayload.generatedImageCount} 张`
        : "图片生成完成",
  };
  let updatedTargetNode: WorkflowCanvasNode | undefined;
  const primaryResult = input.successPayload.primaryResult;
  const primaryArtifactId = input.successPayload.artifactIds[0] ?? primaryResult.imageArtifactId;
  const generatedNodeIds = [input.targetNode.id];
  const nextNodes = input.currentSnapshot.nodes.map((currentNode): WorkflowCanvasNode => {
    if (currentNode.id === input.targetNode.id && currentNode.data.kind === "image") {
      const nextParams: WorkflowImageParams = {
        ...(currentNode.data.params as WorkflowImageParams),
        sourceKind: "generated",
        sourcePrompt: input.prompt,
        sourceModelName: input.imageParams.model,
        sourceImageUrl: primaryResult.displayUrl,
        sourceImageName: primaryResult.imageName,
        sourceImageArtifactId: primaryArtifactId,
        sourceImageWidth: primaryResult.dimensions.width,
        sourceImageHeight: primaryResult.dimensions.height,
        displayImageWidth: undefined,
        displayImageHeight: undefined,
      };

      updatedTargetNode = {
        ...currentNode,
        selected: true,
        data: {
          ...currentNode.data,
          status: "success",
          runningStartedAt: undefined,
          canCancelGeneration: false,
          params: nextParams,
          artifacts: input.successPayload.artifacts.reduce(
            (currentArtifacts, artifact) => input.upsertNodeArtifact(currentArtifacts, artifact),
            currentNode.data.artifacts ?? []
          ),
          history: input.upsertNodeHistoryEntry(currentNode.data.history ?? [], resultHistoryEntry),
          outputs: input.updateNodeOutputArtifacts(currentNode.data.outputs, "image", input.successPayload.artifactIds),
          error: undefined,
        },
      };
      return updatedTargetNode;
    }

    const currentReferences = currentNode.data.references ?? [];
    let hasUpdatedReference = false;
    const nextReferences = currentReferences.map((reference) => {
      if (reference.sourceNodeId !== input.targetNode.id) return reference;
      hasUpdatedReference = true;

      return {
        ...reference,
        label: primaryResult.imageName,
        imageUrl: primaryResult.displayUrl,
        imageName: primaryResult.imageName,
        imageArtifactId: primaryArtifactId,
      };
    });

    if (!hasUpdatedReference) return currentNode;

    return {
      ...currentNode,
      data: {
        ...currentNode.data,
        references: nextReferences,
      },
    };
  });
  const historyBeforeNodes = input.currentSnapshot.nodes.map((currentNode) => {
    if (currentNode.id !== input.targetNode.id || !originalTargetNode) {
      return { ...currentNode, selected: false };
    }

    return {
      ...originalTargetNode,
      position: currentNode.position,
      selected: false,
    };
  });
  const historyBeforeSnapshot = input.createSnapshot(
    historyBeforeNodes,
    input.currentSnapshot.edges,
    input.beforeSnapshot.selection
  );
  const historyAfterSnapshot = input.createSnapshot(nextNodes, input.currentSnapshot.edges, {
    selectedNodeId: input.targetNode.id,
    selectedNodeIds: generatedNodeIds,
    selectedEdgeIds: [],
  });

  return {
    ...baseResult,
    targetAvailable: true,
    generatedNodeIds,
    afterSnapshot: historyAfterSnapshot,
    beforeSnapshot: historyBeforeSnapshot,
    updatedTargetNode: updatedTargetNode ?? currentTargetNode,
    diagnostics: {
      runId: input.runId,
      targetNodeId: input.targetNode.id,
      artifactIds: input.successPayload.artifactIds,
      generatedImageCount: input.successPayload.generatedImageCount,
      targetAvailable: true,
    },
  };
}
