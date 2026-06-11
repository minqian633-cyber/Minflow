import type { ImageGenerationSuccessPayload } from "../generation/image-generation-operation";
import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import {
  updateNodeOutputArtifacts,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
} from "./workflow-node-result-helpers";

export function addCodexApiImageMetadataToSuccessPayload(input: {
  payload: ImageGenerationSuccessPayload;
  modelName: string;
  placeholderId: string;
  prompt: string;
  historyParams: Record<string, unknown>;
}): ImageGenerationSuccessPayload {
  const artifacts = input.payload.artifacts.map((artifact, index): WorkflowArtifact => ({
    ...artifact,
    sourceNodeId: input.placeholderId,
    metadata: {
      ...(artifact.metadata ?? {}),
      sourceKind: "generated",
      sourcePrompt: input.prompt,
      sourceModelName: input.modelName,
      codexPlaceholderId: input.placeholderId,
      apiImageMode: true,
      batchIndex: index + 1,
      batchCount: input.payload.generatedImageCount,
    },
  }));
  const artifactIds = artifacts.map((artifact) => artifact.id);
  const historyItemPayloads = input.payload.historyItemPayloads.map((entry, index) => {
    const artifact = artifacts[index] ?? artifacts[0];
    const title = input.payload.generatedImageCount > 1 && artifact?.label
      ? `${artifact.label} ${entry.batchIndex}`
      : artifact?.label ?? entry.createPayload.title;

    return {
      ...entry,
      patch: {
        ...entry.patch,
        title,
      },
      createPayload: {
        ...entry.createPayload,
        title,
        params: {
          ...input.historyParams,
          resultNodeId: input.payload.targetNodeId,
          outputArtifactId: artifact?.id,
          codexPlaceholderId: input.placeholderId,
        },
      },
    };
  });

  return {
    ...input.payload,
    artifacts,
    artifactIds,
    historyItemPayloads,
  };
}

export function buildCodexApiImageCanvasPayload(input: {
  aspectRatio: string;
  modelName: string;
  multiplier: string;
  placeholderId: string;
  placeholderNode: WorkflowCanvasNode;
  prompt: string;
  providerId?: string;
  quality: WorkflowImageParams["quality"];
  resolution: WorkflowImageParams["resolution"];
  runId: string;
  successPayload: ImageGenerationSuccessPayload;
}): {
  nextNode: WorkflowCanvasNode;
} {
  const firstGeneratedResult = input.successPayload.primaryResult;
  const firstArtifactId = input.successPayload.artifactIds[0] ?? firstGeneratedResult.imageArtifactId;
  if (!firstGeneratedResult) throw new Error("API 出图没有返回可用图片。");

  const now = new Date().toISOString();
  const outputArtifactIds = input.successPayload.artifactIds;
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
      thumbnailUrl: input.placeholderNode.data.thumbnailUrl,
      params: {
        ...(input.placeholderNode.data.params as WorkflowImageParams),
        sourceKind: "generated",
        sourceId: input.placeholderId,
        sourceLabel: firstGeneratedResult.imageName,
        sourcePrompt: input.prompt,
        sourceModelName: input.modelName,
        sourceImageUrl: firstGeneratedResult.displayUrl,
        sourceImageName: firstGeneratedResult.imageName,
        sourceImageArtifactId: firstArtifactId,
        sourceImageWidth: firstGeneratedResult.dimensions.width,
        sourceImageHeight: firstGeneratedResult.dimensions.height,
        model: input.modelName,
        ...(input.providerId ? { providerId: input.providerId } : {}),
        aspectRatio: input.aspectRatio,
        quality: input.quality,
        resolution: input.resolution,
        multiplier: input.multiplier,
        displayImageWidth: undefined,
        displayImageHeight: undefined,
      },
      artifacts: input.successPayload.artifacts.reduce(
        (artifacts, artifact) => upsertNodeArtifact(artifacts, artifact),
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
          input.successPayload.generatedImageCount > 1
            ? `API 出图完成，共 ${input.successPayload.generatedImageCount} 张`
            : "API 出图完成",
      }),
      outputs: updateNodeOutputArtifacts(input.placeholderNode.data.outputs, "image", outputArtifactIds),
      codexPlaceholderId: input.placeholderId,
      error: undefined,
    },
  };

  return { nextNode };
}
