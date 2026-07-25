import type { HistoryItem } from "../asset-history-types";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import type {
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowControlMapProcessor,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";
import {
  CONTROL_MAP_OUTPUT_ID,
  isWorkflowControlMapProcessor,
} from "./control-map-contract";
import { CONTROL_MAP_NODE_SIZE } from "./control-map-node-constants";

export type ControlMapStoredResult = {
  assetId: string;
  displayUrl: string;
  imageName: string;
  width: number;
  height: number;
  runtimeName: string;
  storage: "asset-media" | "indexeddb";
  mediaRef?: string;
  thumbnailUrl?: string;
  thumbnailRef?: string;
  previewUrl?: string;
  previewRef?: string;
  mimeType?: string;
  sizeBytes?: number;
};

export type ControlMapHistoryItemPayload = Partial<HistoryItem> &
  Pick<HistoryItem, "canvasId" | "mediaType" | "status" | "source" | "title">;

type BuildControlMapResultOperationInput = {
  activeCanvasId: string;
  beforeSnapshot: CanvasSnapshot;
  controlMapNode: WorkflowCanvasNode;
  sourceImageNode: WorkflowCanvasNode;
  processor: WorkflowControlMapProcessor;
  result: ControlMapStoredResult;
  generatedAt: number;
  runId: string;
  startedAt: string;
  completedAt: string;
  createImageNode: (position: { x: number; y: number }, index: number) => WorkflowCanvasNode;
  addResultEdge: (
    resultEdge: WorkflowCanvasEdge,
    currentEdges: WorkflowCanvasEdge[]
  ) => WorkflowCanvasEdge[];
  createSnapshot: (
    nodes: WorkflowCanvasNode[],
    edges: WorkflowCanvasEdge[],
    selection: CanvasSelectionSnapshot
  ) => CanvasSnapshot;
};

export type ControlMapResultOperation = {
  afterSnapshot: CanvasSnapshot;
  controlMapNode: WorkflowCanvasNode;
  resultNode: WorkflowCanvasNode;
  resultEdge: WorkflowCanvasEdge;
  artifact: WorkflowArtifact;
  historyItemPayload: ControlMapHistoryItemPayload;
  noticeMessage: string;
  diagnostics: {
    runId: string;
    processor: WorkflowControlMapProcessor;
    sourceImageNodeId: string;
    controlMapNodeId: string;
    resultNodeId: string;
    assetId: string;
  };
};

const processorLabels: Record<WorkflowControlMapProcessor, string> = {
  canny: "Canny",
  lineart: "线稿",
  depth: "深度",
  pose: "姿态",
};

function isNonEmptyString(value: string | undefined) {
  return typeof value === "string" && value.trim().length > 0;
}

function isPositiveFiniteNumber(value: number) {
  return Number.isFinite(value) && value > 0;
}

function getAspectRatio(width: number, height: number) {
  const roundedWidth = Math.max(1, Math.round(width));
  const roundedHeight = Math.max(1, Math.round(height));
  const gcd = (left: number, right: number): number => (right === 0 ? left : gcd(right, left % right));
  const divisor = gcd(roundedWidth, roundedHeight);
  return `${Math.round(roundedWidth / divisor)}:${Math.round(roundedHeight / divisor)}`;
}

export function getControlMapResultDisplaySize(width: number, height: number) {
  if (!isPositiveFiniteNumber(width) || !isPositiveFiniteNumber(height)) {
    return { width: 360, height: 240 };
  }

  let displayWidth = Math.min(360, Math.max(220, Math.round(width)));
  let displayHeight = Math.max(1, Math.round((displayWidth * height) / width));
  if (displayHeight > 420) {
    displayHeight = 420;
    displayWidth = Math.max(140, Math.round((displayHeight * width) / height));
  }

  return { width: displayWidth, height: displayHeight };
}

export function getControlMapResultNodePosition(controlMapNode: WorkflowCanvasNode) {
  return {
    x: controlMapNode.position.x + CONTROL_MAP_NODE_SIZE.width + 96,
    y: controlMapNode.position.y,
  };
}

function validateOperationInput(input: BuildControlMapResultOperationInput) {
  if (input.controlMapNode.data.kind !== "control-map") {
    throw new Error("control-map-result-invalid-control-node");
  }
  if (input.sourceImageNode.data.kind !== "image") {
    throw new Error("control-map-result-invalid-source-image");
  }
  if (!isWorkflowControlMapProcessor(input.processor)) {
    throw new Error("control-map-result-invalid-processor");
  }
  if (
    !isNonEmptyString(input.result.assetId) ||
    !isNonEmptyString(input.result.displayUrl) ||
    !isNonEmptyString(input.result.imageName) ||
    !isNonEmptyString(input.result.runtimeName) ||
    !isPositiveFiniteNumber(input.result.width) ||
    !isPositiveFiniteNumber(input.result.height)
  ) {
    throw new Error("control-map-result-invalid-image");
  }

  const hasSourceReference = input.controlMapNode.data.references.some(
    (reference) => reference.sourceNodeId === input.sourceImageNode.id && reference.sourceNodeKind === "image"
  );
  const hasInputEdge = input.beforeSnapshot.edges.some(
    (edge) => edge.source === input.sourceImageNode.id && edge.target === input.controlMapNode.id
  );
  if (!hasSourceReference || !hasInputEdge) {
    throw new Error("control-map-result-source-not-connected");
  }
}

function updateOutputArtifactIds(
  outputs: WorkflowCanvasNode["data"]["outputs"],
  outputId: string,
  artifactIds: string[]
) {
  return outputs.map((output) => (output.id === outputId ? { ...output, artifactIds } : output));
}

function upsertHistoryEntry(
  history: WorkflowNodeRunHistoryEntry[],
  entry: WorkflowNodeRunHistoryEntry
) {
  return [...history.filter((item) => item.id !== entry.id), entry].slice(-10);
}

function upsertArtifact(artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) {
  return [artifact, ...artifacts.filter((item) => item.id !== artifact.id)];
}

function buildStorageMetadata(result: ControlMapStoredResult) {
  return {
    storage: result.storage,
    ...(result.mediaRef ? { mediaRef: result.mediaRef } : {}),
    ...(result.thumbnailUrl ? { thumbnailUrl: result.thumbnailUrl } : {}),
    ...(result.thumbnailRef ? { thumbnailRef: result.thumbnailRef } : {}),
    ...(result.previewUrl ? { previewUrl: result.previewUrl } : {}),
    ...(result.previewRef ? { previewRef: result.previewRef } : {}),
    ...(result.mimeType ? { mimeType: result.mimeType } : {}),
    ...(result.sizeBytes ? { sizeBytes: result.sizeBytes } : {}),
  };
}

function buildHistoryMediaFields(result: ControlMapStoredResult) {
  const historyUrl = result.mediaRef ?? result.displayUrl;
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

export function buildControlMapResultOperation(
  input: BuildControlMapResultOperationInput
): ControlMapResultOperation {
  validateOperationInput(input);

  const processorLabel = processorLabels[input.processor];
  const displaySize = getControlMapResultDisplaySize(input.result.width, input.result.height);
  const resultBaseNode = input.createImageNode(
    getControlMapResultNodePosition(input.controlMapNode),
    input.beforeSnapshot.nodes.length
  );
  const sourceImageParams = input.sourceImageNode.data.params as WorkflowImageParams;
  const artifact: WorkflowArtifact = {
    id: input.result.assetId,
    kind: "image",
    label: input.result.imageName,
    createdAt: input.completedAt,
    sourceNodeId: input.controlMapNode.id,
    sourceOutputId: CONTROL_MAP_OUTPUT_ID,
    url: input.result.displayUrl,
    width: Math.round(input.result.width),
    height: Math.round(input.result.height),
    mimeType: input.result.mimeType,
    metadata: {
      ...buildStorageMetadata(input.result),
      sourceKind: "generated",
      visualOperation: "control-map",
      processor: input.processor,
      runtimeName: input.result.runtimeName,
      sourceImageNodeId: input.sourceImageNode.id,
      controlMapNodeId: input.controlMapNode.id,
      resultNodeId: resultBaseNode.id,
    },
  };
  const inputArtifactIds = [sourceImageParams.sourceImageArtifactId || input.sourceImageNode.id];
  const historyEntry: WorkflowNodeRunHistoryEntry = {
    id: input.runId,
    status: "success",
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    inputArtifactIds,
    outputArtifactIds: [artifact.id],
    message: `${processorLabel} 控制图生成完成`,
  };
  const resultParams: WorkflowImageParams = {
    ...(resultBaseNode.data.params as WorkflowImageParams),
    prompt: `${processorLabel} 控制图`,
    model: input.result.runtimeName,
    sourceKind: "generated",
    sourceId: artifact.id,
    sourceLabel: input.result.imageName,
    sourcePrompt: `${processorLabel} 控制图`,
    sourceModelName: input.result.runtimeName,
    sourceImageUrl: input.result.displayUrl,
    sourceImageName: input.result.imageName,
    sourceImageArtifactId: artifact.id,
    sourceImageWidth: artifact.width,
    sourceImageHeight: artifact.height,
    displayImageWidth: displaySize.width,
    displayImageHeight: displaySize.height,
    aspectRatio: getAspectRatio(input.result.width, input.result.height),
    quality: sourceImageParams.quality,
    resolution: sourceImageParams.resolution,
    multiplier: "1x",
    price: "本地",
  };
  const resultNode: WorkflowCanvasNode = {
    ...resultBaseNode,
    selected: true,
    data: {
      ...resultBaseNode.data,
      title: `${processorLabel} 控制图`,
      eyebrow: "图片",
      status: "success",
      params: resultParams,
      artifacts: [artifact],
      history: [historyEntry],
      outputs: updateOutputArtifactIds(resultBaseNode.data.outputs, "image", [artifact.id]),
      error: undefined,
      visualOperation: "control-map",
      sourceNodeId: input.controlMapNode.id,
      sourceImageNodeId: input.sourceImageNode.id,
      controlMapProcessor: input.processor,
    },
  };
  const completedControlMapNode: WorkflowCanvasNode = {
    ...input.controlMapNode,
    selected: false,
    data: {
      ...input.controlMapNode.data,
      status: "success",
      runningStartedAt: undefined,
      canCancelGeneration: false,
      params: { processor: input.processor },
      artifacts: upsertArtifact(input.controlMapNode.data.artifacts ?? [], artifact),
      history: upsertHistoryEntry(input.controlMapNode.data.history ?? [], historyEntry),
      outputs: updateOutputArtifactIds(
        input.controlMapNode.data.outputs,
        CONTROL_MAP_OUTPUT_ID,
        [artifact.id]
      ),
      error: undefined,
    },
  };
  const resultEdge: WorkflowCanvasEdge = {
    id: `edge-${input.controlMapNode.id}-${resultBaseNode.id}-control-map-${input.generatedAt}`,
    source: input.controlMapNode.id,
    sourceHandle: "right",
    target: resultBaseNode.id,
    targetHandle: "left",
    type: "workflow",
    animated: false,
  };
  const nextEdges = input.addResultEdge(resultEdge, input.beforeSnapshot.edges);
  const nextNodes = [
    ...input.beforeSnapshot.nodes.map((node): WorkflowCanvasNode => {
      if (node.id === completedControlMapNode.id) return completedControlMapNode;
      return { ...node, selected: false };
    }),
    resultNode,
  ];
  const afterSnapshot = input.createSnapshot(nextNodes, nextEdges, {
    selectedNodeId: resultNode.id,
    selectedNodeIds: [resultNode.id],
    selectedEdgeIds: [],
  });
  const historyItemPayload: ControlMapHistoryItemPayload = {
    canvasId: input.activeCanvasId,
    mediaType: "image",
    status: "success",
    source: "image_to_image",
    title: input.result.imageName,
    ...buildHistoryMediaFields(input.result),
    nodeId: resultNode.id,
    runId: input.runId,
    assetId: artifact.id,
    prompt: `${processorLabel} 控制图`,
    modelName: input.result.runtimeName,
    params: {
      visualOperation: "control-map",
      processor: input.processor,
      sourceImageNodeId: input.sourceImageNode.id,
      controlMapNodeId: input.controlMapNode.id,
      resultNodeId: resultNode.id,
    },
    width: artifact.width,
    height: artifact.height,
  };

  return {
    afterSnapshot,
    controlMapNode: completedControlMapNode,
    resultNode,
    resultEdge,
    artifact,
    historyItemPayload,
    noticeMessage: `${processorLabel} 控制图已生成，并创建了图片节点。`,
    diagnostics: {
      runId: input.runId,
      processor: input.processor,
      sourceImageNodeId: input.sourceImageNode.id,
      controlMapNodeId: input.controlMapNode.id,
      resultNodeId: resultNode.id,
      assetId: artifact.id,
    },
  };
}
