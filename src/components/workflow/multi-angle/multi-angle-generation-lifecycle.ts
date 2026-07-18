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

export type MultiAngleLifecycleHistoryItemPayload = Partial<HistoryItem> &
  Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">;

export type MultiAngleLifecycleImageInput = PreparedRemoteImageResultAsset & {
  imageName: string;
  completedAt: string;
};

export type MultiAngleLifecycleHistoryItemEntry = {
  payload: MultiAngleLifecycleHistoryItemPayload;
  nodeId: string;
  batchIndex: number;
};

export type MultiAngleLifecycleHistoryPatchEntry = {
  patch: Partial<HistoryItem>;
  nodeId: string;
  batchIndex: number;
};

type CreateSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot
) => CanvasSnapshot;

type MultiAngleLifecycleCommonInput = {
  activeCanvasId: string;
  sourceNode: WorkflowCanvasNode;
  sourceImageParams: WorkflowImageParams;
  safeSourceImageUrl?: string;
  editorValue: MultiAngleEditorValue;
  prompt: string;
  outputSize: MultiAngleOutputSizeDecision;
  requestedCount: number;
  runId: string;
  startedAt: string;
};

export type BuildMultiAngleGenerationStartOperationInput = MultiAngleLifecycleCommonInput & {
  beforeSnapshot: CanvasSnapshot;
  generatedAt: number;
  resultNodeGap: number;
  createImageNode: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
  addResultEdge: (edge: WorkflowCanvasEdge, currentEdges: WorkflowCanvasEdge[]) => WorkflowCanvasEdge[];
  ensureReferenceForResultEdge: (
    nodes: WorkflowCanvasNode[],
    edge: Pick<WorkflowCanvasEdge, "source" | "target">
  ) => WorkflowCanvasNode[];
  createSnapshot: CreateSnapshot;
};

export type MultiAngleGenerationStartOperationResult = {
  afterSnapshot: CanvasSnapshot;
  placeholderNodes: WorkflowCanvasNode[];
  placeholderNodeIds: string[];
  edges: WorkflowCanvasEdge[];
  historyItemPayloads: MultiAngleLifecycleHistoryItemEntry[];
};

export type BuildMultiAngleGenerationSuccessOperationInput = MultiAngleLifecycleCommonInput & {
  currentSnapshot: CanvasSnapshot;
  generatedAt: number;
  placeholderNodeIds: string[];
  results: MultiAngleLifecycleImageInput[];
  createSnapshot: CreateSnapshot;
};

export type MultiAngleGenerationSuccessOperationResult = {
  afterSnapshot: CanvasSnapshot;
  resultNodes: WorkflowCanvasNode[];
  resultNodeIds: string[];
  missingResultNodeIds: string[];
  historyItemPayloads: MultiAngleLifecycleHistoryItemEntry[];
  historyFailurePatches: MultiAngleLifecycleHistoryPatchEntry[];
  actualResultCount: number;
  noticeMessage: string;
};

export type BuildMultiAngleGenerationFailureOperationInput = {
  currentSnapshot: CanvasSnapshot;
  placeholderNodeIds: string[];
  inputArtifactIds: string[];
  runId: string;
  startedAt: string;
  completedAt: string;
  message: string;
  cancelled: boolean;
  createSnapshot: CreateSnapshot;
};

export type MultiAngleGenerationFailureOperationResult = {
  afterSnapshot: CanvasSnapshot;
  affectedNodeIds: string[];
  historyPatches: MultiAngleLifecycleHistoryPatchEntry[];
  noticeMessage: string;
};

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

function getInputArtifactIds(sourceNode: WorkflowCanvasNode, sourceImageParams: WorkflowImageParams) {
  return [sourceImageParams.sourceImageArtifactId || sourceNode.id].filter(
    (id): id is string => Boolean(id)
  );
}

function getProviderId(editorValue: MultiAngleEditorValue) {
  return editorValue.providerId?.trim() || undefined;
}

function buildHistoryParams(input: MultiAngleLifecycleCommonInput) {
  const providerId = getProviderId(input.editorValue);

  return {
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
}

function upsertRunHistoryEntry(
  history: WorkflowNodeRunHistoryEntry[],
  entry: WorkflowNodeRunHistoryEntry
) {
  const existingIndex = history.findIndex((current) => current.id === entry.id);
  if (existingIndex < 0) return [...history, entry];
  return history.map((current, index) => (index === existingIndex ? entry : current));
}

function updateImageOutputArtifacts(
  outputs: WorkflowCanvasNode["data"]["outputs"],
  artifactIds: string[]
) {
  return outputs.map((output) => (output.id === "image" ? { ...output, artifactIds } : output));
}

function upsertArtifact(artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) {
  const existingIndex = artifacts.findIndex((current) => current.id === artifact.id);
  if (existingIndex < 0) return [...artifacts, artifact];
  return artifacts.map((current, index) => (index === existingIndex ? artifact : current));
}

function buildResultStorageMetadata(result: MultiAngleLifecycleImageInput) {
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

function buildHistoryMediaFields(result: MultiAngleLifecycleImageInput) {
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

export function buildMultiAngleGenerationStartOperation(
  input: BuildMultiAngleGenerationStartOperationInput
): MultiAngleGenerationStartOperationResult {
  if (input.requestedCount <= 0) {
    throw new Error("多角度生成数量必须大于 0。");
  }

  const sourceFrame = getSourceDisplayFrame(input.sourceImageParams);
  const placeholderFrame = getImageFrameSize(undefined, undefined, input.outputSize.aspectRatio);
  const providerId = getProviderId(input.editorValue);
  const inputArtifactIds = getInputArtifactIds(input.sourceNode, input.sourceImageParams);
  const historyParams = buildHistoryParams(input);

  const entries = Array.from({ length: input.requestedCount }, (_, index) => {
    const placeholderNode = input.createImageNode(
      {
        x:
          input.sourceNode.position.x +
          sourceFrame.width +
          input.resultNodeGap +
          index * (placeholderFrame.width + input.resultNodeGap),
        y: input.sourceNode.position.y,
      },
      input.beforeSnapshot.nodes.length + index
    );
    const batchIndex = index + 1;
    const historyEntryId = `${input.runId}-${batchIndex}`;
    const title = input.requestedCount > 1 ? `多角度生成 ${batchIndex}` : "多角度生成";
    const runningHistoryEntry: WorkflowNodeRunHistoryEntry = {
      id: historyEntryId,
      status: "running",
      startedAt: input.startedAt,
      inputArtifactIds,
      outputArtifactIds: [],
      message: "多角度图片生成中",
    };
    const params: WorkflowImageParams = {
      ...(placeholderNode.data.params as WorkflowImageParams),
      prompt: input.prompt,
      model: input.editorValue.model,
      ...(providerId ? { providerId } : {}),
      sourceKind: "generated",
      sourcePrompt: input.prompt,
      sourceModelName: input.editorValue.model,
      sourceImageName: `${title}中`,
      aspectRatio: input.outputSize.aspectRatio,
      quality: input.sourceImageParams.quality,
      resolution: input.outputSize.resolution,
      multiplier: `${input.requestedCount}x`,
      price: input.sourceImageParams.price,
      displayImageWidth: placeholderFrame.width,
      displayImageHeight: placeholderFrame.height,
    };
    const node: WorkflowCanvasNode = {
      ...placeholderNode,
      selected: index === 0,
      data: {
        ...placeholderNode.data,
        title,
        eyebrow: "MULTI ANGLE",
        status: "running",
        runningStartedAt: input.startedAt,
        canCancelGeneration: true,
        params,
        history: [runningHistoryEntry],
        error: undefined,
        visualOperation: "multi-angle",
        sourceNodeId: input.sourceNode.id,
        sourceImageUrl: input.safeSourceImageUrl,
      },
    };
    const edge: WorkflowCanvasEdge = {
      id: `edge-${input.sourceNode.id}-${node.id}-${input.generatedAt}-${batchIndex}`,
      source: input.sourceNode.id,
      sourceHandle: "right",
      target: node.id,
      targetHandle: "left",
      type: "workflow",
      animated: false,
    };
    const historyItemPayload: MultiAngleLifecycleHistoryItemEntry = {
      payload: {
        canvasId: input.activeCanvasId,
        mediaType: "image",
        status: "running",
        source: "image_to_image",
        title: `${input.sourceNode.data.title} ${title}中`,
        nodeId: node.id,
        runId: input.runId,
        prompt: input.prompt,
        modelName: input.editorValue.model,
        params: { ...historyParams, resultNodeId: node.id, batchIndex },
      },
      nodeId: node.id,
      batchIndex,
    };

    return { node, edge, historyItemPayload };
  });

  const placeholderNodes = entries.map((entry) => entry.node);
  const edges = entries.map((entry) => entry.edge);
  const historyItemPayloads = entries.map((entry) => entry.historyItemPayload);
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
      ...placeholderNodes,
    ]
  );
  const selectedNodeId = placeholderNodes[0]?.id ?? null;

  return {
    afterSnapshot: input.createSnapshot(nextNodes, nextEdges, {
      selectedNodeId,
      selectedNodeIds: selectedNodeId ? [selectedNodeId] : [],
      selectedEdgeIds: [],
    }),
    placeholderNodes,
    placeholderNodeIds: placeholderNodes.map((node) => node.id),
    edges,
    historyItemPayloads,
  };
}

export function buildMultiAngleGenerationSuccessOperation(
  input: BuildMultiAngleGenerationSuccessOperationInput
): MultiAngleGenerationSuccessOperationResult {
  if (input.results.length <= 0) {
    throw new Error("多角度图片生成接口没有返回可用图片。");
  }

  const providerId = getProviderId(input.editorValue);
  const inputArtifactIds = getInputArtifactIds(input.sourceNode, input.sourceImageParams);
  const historyParams = buildHistoryParams(input);
  const placeholderIndexById = new Map(
    input.placeholderNodeIds.map((nodeId, index) => [nodeId, index] as const)
  );
  const resultNodes: WorkflowCanvasNode[] = [];
  const historyItemPayloads: MultiAngleLifecycleHistoryItemEntry[] = [];
  const missingResultNodeIds: string[] = [];
  const historyFailurePatches: MultiAngleLifecycleHistoryPatchEntry[] = [];

  const nextNodes = input.currentSnapshot.nodes.map((currentNode): WorkflowCanvasNode => {
    const index = placeholderIndexById.get(currentNode.id);
    if (index === undefined || currentNode.data.kind !== "image") return currentNode;

    const batchIndex = index + 1;
    const historyEntryId = `${input.runId}-${batchIndex}`;
    const result = input.results[index];
    if (!result) {
      const message = "多角度生成未返回这一张图片。";
      const failedNode: WorkflowCanvasNode = {
        ...currentNode,
        data: {
          ...currentNode.data,
          status: "error",
          runningStartedAt: undefined,
          canCancelGeneration: false,
          history: upsertRunHistoryEntry(currentNode.data.history ?? [], {
            id: historyEntryId,
            status: "error",
            startedAt: input.startedAt,
            completedAt: new Date(input.generatedAt).toISOString(),
            inputArtifactIds,
            outputArtifactIds: [],
            message,
          }),
          error: {
            message,
            code: "multi_angle_result_missing",
            at: new Date(input.generatedAt).toISOString(),
          },
        },
      };
      missingResultNodeIds.push(currentNode.id);
      historyFailurePatches.push({
        nodeId: currentNode.id,
        batchIndex,
        patch: {
          status: "failed",
          title: `${currentNode.data.title} 生成失败`,
          errorCode: "multi_angle_result_missing",
          errorMessage: message,
        },
      });
      return failedNode;
    }

    const resultFrame = getImageFrameSize(
      result.width,
      result.height,
      input.outputSize.aspectRatio
    );
    const artifactId =
      result.assetId || `artifact-${currentNode.id}-multi-angle-${input.generatedAt}-${batchIndex}`;
    const artifact: WorkflowArtifact = {
      id: artifactId,
      kind: "image",
      label: result.imageName,
      createdAt: result.completedAt,
      sourceNodeId: currentNode.id,
      sourceOutputId: "image",
      url: result.displayUrl,
      width: result.width,
      height: result.height,
      metadata: {
        ...buildResultStorageMetadata(result),
        sourceKind: "generated",
        editMode: "multi-angle",
        sourceNodeId: input.sourceNode.id,
        resultNodeId: currentNode.id,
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
        batchIndex,
        batchCount: input.placeholderNodeIds.length,
      },
    };
    const historyEntry: WorkflowNodeRunHistoryEntry = {
      id: historyEntryId,
      status: "success",
      startedAt: input.startedAt,
      completedAt: result.completedAt,
      inputArtifactIds,
      outputArtifactIds: [artifact.id],
      message: "多角度生成完成",
    };
    const params: WorkflowImageParams = {
      ...(currentNode.data.params as WorkflowImageParams),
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
      ...currentNode,
      data: {
        ...currentNode.data,
        title:
          input.placeholderNodeIds.length > 1 ? `多角度结果 ${batchIndex}` : "多角度结果",
        eyebrow: "MULTI ANGLE",
        status: "success",
        runningStartedAt: undefined,
        canCancelGeneration: false,
        params,
        artifacts: upsertArtifact(currentNode.data.artifacts ?? [], artifact),
        history: upsertRunHistoryEntry(currentNode.data.history ?? [], historyEntry),
        outputs: updateImageOutputArtifacts(currentNode.data.outputs, [artifact.id]),
        error: undefined,
        visualOperation: "multi-angle",
        sourceNodeId: input.sourceNode.id,
        sourceImageUrl: input.safeSourceImageUrl,
      },
    };
    resultNodes.push(node);
    historyItemPayloads.push({
      payload: {
        canvasId: input.activeCanvasId,
        mediaType: "image",
        status: "success",
        source: "image_to_image",
        title:
          input.placeholderNodeIds.length > 1
            ? `${input.sourceNode.data.title} 多角度结果 ${batchIndex}`
            : result.imageName,
        ...buildHistoryMediaFields(result),
        nodeId: currentNode.id,
        runId: input.runId,
        assetId: artifact.id,
        prompt: input.prompt,
        modelName: input.editorValue.model,
        params: { ...historyParams, resultNodeId: currentNode.id, batchIndex },
        width: result.width,
        height: result.height,
      },
      nodeId: currentNode.id,
      batchIndex,
    });
    return node;
  });

  const actualResultCount = resultNodes.length;

  return {
    afterSnapshot: input.createSnapshot(
      nextNodes,
      input.currentSnapshot.edges,
      input.currentSnapshot.selection
    ),
    resultNodes,
    resultNodeIds: resultNodes.map((node) => node.id),
    missingResultNodeIds,
    historyItemPayloads,
    historyFailurePatches,
    actualResultCount,
    noticeMessage:
      missingResultNodeIds.length > 0
        ? `多角度生成完成 ${actualResultCount} 张，${missingResultNodeIds.length} 张未返回结果。`
        : actualResultCount > 1
          ? `多角度生成完成，已从原图接出 ${actualResultCount} 张结果。`
          : "多角度生成完成，已从原图接出新图片节点。",
  };
}

export function buildMultiAngleGenerationFailureOperation(
  input: BuildMultiAngleGenerationFailureOperationInput
): MultiAngleGenerationFailureOperationResult {
  const placeholderIndexById = new Map(
    input.placeholderNodeIds.map((nodeId, index) => [nodeId, index] as const)
  );
  const affectedNodeIds: string[] = [];
  const historyPatches: MultiAngleLifecycleHistoryPatchEntry[] = [];

  const nextNodes = input.currentSnapshot.nodes.map((currentNode): WorkflowCanvasNode => {
    const index = placeholderIndexById.get(currentNode.id);
    if (index === undefined || currentNode.data.kind !== "image") return currentNode;

    const batchIndex = index + 1;
    const historyEntryId = `${input.runId}-${batchIndex}`;
    affectedNodeIds.push(currentNode.id);
    historyPatches.push({
      nodeId: currentNode.id,
      batchIndex,
      patch: {
        status: input.cancelled ? "cancelled" : "failed",
        title: `${currentNode.data.title} ${input.cancelled ? "已取消" : "生成失败"}`,
        errorCode: input.cancelled
          ? "multi_angle_generation_cancelled"
          : "multi_angle_generation_failed",
        errorMessage: input.message,
      },
    });

    return {
      ...currentNode,
      data: {
        ...currentNode.data,
        status: input.cancelled ? "cancelled" : "error",
        runningStartedAt: undefined,
        canCancelGeneration: false,
        history: upsertRunHistoryEntry(currentNode.data.history ?? [], {
          id: historyEntryId,
          status: input.cancelled ? "cancelled" : "error",
          startedAt: input.startedAt,
          completedAt: input.completedAt,
          inputArtifactIds: input.inputArtifactIds,
          outputArtifactIds: [],
          message: input.message,
        }),
        error: input.cancelled
          ? undefined
          : {
              message: input.message,
              code: "multi_angle_generation_failed",
              at: input.completedAt,
            },
      },
    };
  });

  return {
    afterSnapshot: input.createSnapshot(
      nextNodes,
      input.currentSnapshot.edges,
      input.currentSnapshot.selection
    ),
    affectedNodeIds,
    historyPatches,
    noticeMessage: input.message,
  };
}
