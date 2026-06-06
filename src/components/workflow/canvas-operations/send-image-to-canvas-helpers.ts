import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import type { WorkflowImageStableSourceResolution } from "../workflow-image-source";

export type SendImageToCanvasSource = {
  artifact?: WorkflowArtifact;
  imageUrl: string;
  imageWidth?: number;
  imageHeight?: number;
};

export function getSendImageToCanvasSource(
  sourceNode: WorkflowCanvasNode,
  sourceParams: WorkflowImageParams,
  stableSource: WorkflowImageStableSourceResolution
): SendImageToCanvasSource {
  const artifact = sourceParams.sourceImageArtifactId
    ? (sourceNode.data.artifacts ?? []).find(
        (item) => item.id === sourceParams.sourceImageArtifactId && item.kind === "image"
      )
    : undefined;

  return {
    artifact,
    imageUrl: stableSource.imageUrl || sourceParams.sourceImageUrl || (typeof artifact?.url === "string" ? artifact.url : ""),
    imageWidth: stableSource.sourceImageWidth || sourceParams.sourceImageWidth || artifact?.width,
    imageHeight: stableSource.sourceImageHeight || sourceParams.sourceImageHeight || artifact?.height,
  };
}

export function buildSendImageToCanvasImagePayload(input: {
  targetNode: WorkflowCanvasNode;
  sourceNode: WorkflowCanvasNode;
  sourceParams: WorkflowImageParams;
  stableSource: WorkflowImageStableSourceResolution;
  sourceArtifact?: WorkflowArtifact;
  imageUrl: string;
  imageWidth?: number;
  imageHeight?: number;
}) {
  const artifactId =
    input.sourceParams.sourceImageArtifactId ||
    input.stableSource.sourceImageArtifactId ||
    `artifact-${input.targetNode.id}-image-current`;
  const artifactLabel =
    input.sourceParams.sourceImageName ||
    input.stableSource.sourceImageName ||
    input.sourceArtifact?.label ||
    input.sourceNode.data.title ||
    "Image";
  const artifactMetadata: Record<string, unknown> = {
    ...(input.sourceArtifact?.metadata ?? {}),
  };
  if (input.sourceParams.sourceImageArtifactId) artifactMetadata.storage = "indexeddb";
  if (input.sourceParams.sourceKind) artifactMetadata.sourceKind = input.sourceParams.sourceKind;
  if (input.sourceParams.sourceId) artifactMetadata.sourceId = input.sourceParams.sourceId;
  if (input.sourceParams.sourcePrompt) artifactMetadata.sourcePrompt = input.sourceParams.sourcePrompt;
  if (input.sourceParams.sourceModelName) artifactMetadata.sourceModelName = input.sourceParams.sourceModelName;

  const artifact: WorkflowArtifact = {
    ...(input.sourceArtifact ?? {}),
    id: artifactId,
    kind: "image",
    label: artifactLabel,
    createdAt: input.sourceArtifact?.createdAt || new Date().toISOString(),
    sourceNodeId: input.targetNode.id,
    sourceOutputId: "image",
    url: input.imageUrl,
    width: input.imageWidth,
    height: input.imageHeight,
    metadata: Object.keys(artifactMetadata).length > 0 ? artifactMetadata : undefined,
  };

  const imageParams: WorkflowImageParams = {
    ...(input.targetNode.data.params as WorkflowImageParams),
    ...input.sourceParams,
    sourceImageUrl: input.imageUrl,
    sourceImageName: artifactLabel,
    sourceImageArtifactId: input.sourceParams.sourceImageArtifactId || input.stableSource.sourceImageArtifactId,
    sourceImageWidth: artifact.width,
    sourceImageHeight: artifact.height,
  };

  return { artifact, imageParams };
}
