import type { StableWorkflowImageUploadResult } from "../canvas-interactions/canvas-image-input-helpers";
import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import {
  getStableWorkflowImageDimension,
  updateNodeOutputArtifacts,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
} from "./workflow-node-result-helpers";

export type CodexApiImageGeneratedResult = {
  sourceUrl: string;
  displayUrl: string;
  imageName: string;
  imageArtifactId: string;
  dimensions: { width?: number; height?: number };
  artifact: WorkflowArtifact;
  stableImage: StableWorkflowImageUploadResult | null;
};

export function buildCodexApiImageGeneratedResult(input: {
  dimensions: { width?: number; height?: number };
  displayUrl: string;
  imageName: string;
  index: number;
  modelName: string;
  placeholderId: string;
  prompt: string;
  sourceUrl: string;
  stableImage: StableWorkflowImageUploadResult | null;
  storedArtifactId?: string;
  totalCount: number;
}): CodexApiImageGeneratedResult {
  const imageWidth = getStableWorkflowImageDimension(input.stableImage, input.dimensions, "width");
  const imageHeight = getStableWorkflowImageDimension(input.stableImage, input.dimensions, "height");
  const imageArtifactId = input.storedArtifactId || `artifact-${input.placeholderId}-api-image-${input.index + 1}`;
  const artifact: WorkflowArtifact = {
    id: imageArtifactId,
    kind: "image",
    label: input.imageName,
    createdAt: new Date().toISOString(),
    sourceNodeId: input.placeholderId,
    sourceOutputId: "image",
    url: input.displayUrl,
    width: imageWidth,
    height: imageHeight,
    metadata: {
      storage: input.stableImage?.mediaRef ? "asset-media" : input.storedArtifactId ? "indexeddb" : "url",
      ...(input.stableImage?.mediaRef ? { mediaRef: input.stableImage.mediaRef } : {}),
      ...(input.stableImage?.thumbnailUrl ? { thumbnailUrl: input.stableImage.thumbnailUrl } : {}),
      ...(input.stableImage?.thumbnailRef ? { thumbnailRef: input.stableImage.thumbnailRef } : {}),
      ...(input.stableImage?.previewUrl ? { previewUrl: input.stableImage.previewUrl } : {}),
      ...(input.stableImage?.mimeType ? { mimeType: input.stableImage.mimeType } : {}),
      ...(input.stableImage?.sizeBytes ? { sizeBytes: input.stableImage.sizeBytes } : {}),
      sourceKind: "generated",
      sourcePrompt: input.prompt,
      sourceModelName: input.modelName,
      codexPlaceholderId: input.placeholderId,
      apiImageMode: true,
      batchIndex: input.index + 1,
      batchCount: input.totalCount,
    },
  };

  return {
    sourceUrl: input.sourceUrl,
    displayUrl: input.displayUrl,
    imageName: input.imageName,
    imageArtifactId,
    dimensions: { width: imageWidth, height: imageHeight },
    artifact,
    stableImage: input.stableImage,
  };
}

export function buildCodexApiImageCanvasPayload(input: {
  aspectRatio: string;
  generatedResults: CodexApiImageGeneratedResult[];
  modelName: string;
  multiplier: string;
  placeholderId: string;
  placeholderNode: WorkflowCanvasNode;
  prompt: string;
  quality: WorkflowImageParams["quality"];
  resolution: WorkflowImageParams["resolution"];
  runId: string;
}): {
  nextNode: WorkflowCanvasNode;
} {
  const firstGeneratedResult = input.generatedResults[0];
  if (!firstGeneratedResult) throw new Error("API 出图没有返回可用图片。");

  const now = new Date().toISOString();
  const outputArtifactIds = input.generatedResults.map((result) => result.artifact.id);
  const nextNode: WorkflowCanvasNode = {
    ...input.placeholderNode,
    selected: true,
    data: {
      ...input.placeholderNode.data,
      title: "Codex Image",
      eyebrow: "API Image",
      status: "success",
      runningStartedAt: undefined,
      canCancelGeneration: false,
      thumbnailUrl: firstGeneratedResult.stableImage?.thumbnailUrl ?? input.placeholderNode.data.thumbnailUrl,
      params: {
        ...(input.placeholderNode.data.params as WorkflowImageParams),
        sourceKind: "generated",
        sourceId: input.placeholderId,
        sourceLabel: firstGeneratedResult.imageName,
        sourcePrompt: input.prompt,
        sourceModelName: input.modelName,
        sourceImageUrl: firstGeneratedResult.displayUrl,
        sourceImageName: firstGeneratedResult.imageName,
        sourceImageArtifactId: firstGeneratedResult.imageArtifactId,
        sourceImageWidth: firstGeneratedResult.dimensions.width,
        sourceImageHeight: firstGeneratedResult.dimensions.height,
        model: input.modelName,
        aspectRatio: input.aspectRatio,
        quality: input.quality,
        resolution: input.resolution,
        multiplier: input.multiplier,
        displayImageWidth: undefined,
        displayImageHeight: undefined,
      },
      artifacts: input.generatedResults.reduce(
        (artifacts, result) => upsertNodeArtifact(artifacts, result.artifact),
        input.placeholderNode.data.artifacts ?? []
      ),
      history: upsertNodeHistoryEntry(input.placeholderNode.data.history ?? [], {
        id: input.runId,
        status: "success",
        startedAt:
          typeof input.placeholderNode.data.runningStartedAt === "string" && input.placeholderNode.data.runningStartedAt
            ? input.placeholderNode.data.runningStartedAt
            : now,
        completedAt: now,
        inputArtifactIds: [],
        outputArtifactIds,
        message:
          input.generatedResults.length > 1
            ? `API 出图完成，共 ${input.generatedResults.length} 张`
            : "API 出图完成",
      }),
      outputs: updateNodeOutputArtifacts(input.placeholderNode.data.outputs, "image", outputArtifactIds),
      codexPlaceholderId: input.placeholderId,
      error: undefined,
    },
  };

  return { nextNode };
}
