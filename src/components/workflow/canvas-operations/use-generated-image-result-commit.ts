import { useCallback, type Dispatch, type SetStateAction } from "react";
import { readImageDimensions } from "../canvas-interactions/canvas-image-input-helpers";
import { createWorkflowAssetObjectUrl, storeWorkflowImageUrl } from "../workflow-storage";
import type {
  WorkflowArtifact,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

type UpsertNodeArtifact = (artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) => WorkflowArtifact[];
type UpsertNodeHistoryEntry = (
  history: WorkflowNodeRunHistoryEntry[],
  entry: WorkflowNodeRunHistoryEntry
) => WorkflowNodeRunHistoryEntry[];
type UpdateNodeOutputArtifacts = (
  outputs: WorkflowCanvasNode["data"]["outputs"],
  outputId: string,
  artifactIds: string[]
) => WorkflowCanvasNode["data"]["outputs"];

export type GeneratedImageResultCommitInput = {
  node: WorkflowCanvasNode;
  runId: string;
  startedAt: string;
  inputArtifactIds: string[];
  imageUrl: string;
  imageName: string;
  sourcePrompt: string;
  sourceModelName: string;
  historyMessage: string;
};

type UseGeneratedImageResultCommitOptions = {
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  trackAssetObjectUrl: (url: string) => string;
  upsertNodeArtifact: UpsertNodeArtifact;
  upsertNodeHistoryEntry: UpsertNodeHistoryEntry;
  updateNodeOutputArtifacts: UpdateNodeOutputArtifacts;
};

export function useGeneratedImageResultCommit({
  setNodes,
  trackAssetObjectUrl,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
  updateNodeOutputArtifacts,
}: UseGeneratedImageResultCommitOptions) {
  const commitGeneratedImageResult = useCallback(
    async (input: GeneratedImageResultCommitInput) => {
      const generatedImageDimensions: { width?: number; height?: number } = await readImageDimensions(input.imageUrl).catch(() => ({}));
      let generatedDisplayUrl = input.imageUrl;
      let generatedImageArtifactId: string | undefined;

      try {
        const generatedAsset = await storeWorkflowImageUrl(input.imageUrl, input.imageName, generatedImageDimensions, "generated");
        generatedDisplayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(generatedAsset));
        generatedImageArtifactId = generatedAsset.id;
      } catch {
        generatedDisplayUrl = input.imageUrl;
      }

      const completedAt = new Date().toISOString();
      const generatedArtifactId = generatedImageArtifactId || `artifact-${input.node.id}-image-current`;
      const generatedArtifact: WorkflowArtifact = {
        id: generatedArtifactId,
        kind: "image",
        label: input.imageName,
        createdAt: completedAt,
        sourceNodeId: input.node.id,
        sourceOutputId: "image",
        url: generatedDisplayUrl,
        width: generatedImageDimensions.width,
        height: generatedImageDimensions.height,
        metadata: {
          ...(generatedImageArtifactId ? { storage: "indexeddb" } : {}),
          sourceKind: "generated",
          sourcePrompt: input.sourcePrompt,
          sourceModelName: input.sourceModelName,
        },
      };

      setNodes((current) =>
        current.map((currentNode) => {
          if (currentNode.id === input.node.id && currentNode.data.kind === "image") {
            return {
              ...currentNode,
              data: {
                ...currentNode.data,
                status: "success",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                params: {
                  ...(currentNode.data.params as WorkflowImageParams),
                  sourceImageUrl: generatedDisplayUrl,
                  sourceImageName: input.imageName,
                  sourceImageArtifactId: generatedImageArtifactId,
                  sourceImageWidth: generatedImageDimensions.width,
                  sourceImageHeight: generatedImageDimensions.height,
                  displayImageWidth: undefined,
                  displayImageHeight: undefined,
                },
                artifacts: upsertNodeArtifact(currentNode.data.artifacts ?? [], generatedArtifact),
                history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                  id: input.runId,
                  status: "success",
                  startedAt: input.startedAt,
                  completedAt,
                  inputArtifactIds: input.inputArtifactIds,
                  outputArtifactIds: [generatedArtifact.id],
                  message: input.historyMessage,
                }),
                outputs: updateNodeOutputArtifacts(currentNode.data.outputs, "image", [generatedArtifact.id]),
                error: undefined,
              },
            };
          }

          const currentReferences = currentNode.data.references ?? [];
          let hasUpdatedReference = false;
          const nextReferences = currentReferences.map((reference) => {
            if (reference.sourceNodeId !== input.node.id) return reference;
            hasUpdatedReference = true;

            return {
              ...reference,
              label: input.imageName,
              imageUrl: generatedDisplayUrl,
              imageName: input.imageName,
              imageArtifactId: generatedImageArtifactId,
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
        })
      );

      return {
        artifactId: generatedArtifact.id,
        displayUrl: generatedDisplayUrl,
        width: generatedImageDimensions.width,
        height: generatedImageDimensions.height,
      };
    },
    [setNodes, trackAssetObjectUrl, updateNodeOutputArtifacts, upsertNodeArtifact, upsertNodeHistoryEntry]
  );

  return { commitGeneratedImageResult };
}
