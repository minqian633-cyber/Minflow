import type { CodexSidecarGeneratedImageEvent } from "@/lib/codex-sidecar/codex-events";
import type { StableWorkflowImageUploadResult } from "../canvas-interactions/canvas-image-input-helpers";
import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import {
  getStableWorkflowImageDimension,
  updateNodeOutputArtifacts,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
} from "./workflow-node-result-helpers";

export type CodexGeneratedImageCanvasPayload = {
  artifact: WorkflowArtifact;
  caption: string;
  codexRunId: string;
  imageArtifactId: string;
  imageHeight?: number;
  imageWidth?: number;
  nextNode: WorkflowCanvasNode;
  storage: "asset-media" | "indexeddb" | "data-url";
};

export function buildCodexGeneratedImageCanvasPayload(input: {
  dimensions: { width?: number; height?: number };
  displayUrl: string;
  event: CodexSidecarGeneratedImageEvent;
  fileName: string;
  node: WorkflowCanvasNode;
  position: WorkflowCanvasNode["position"];
  sourceNode?: WorkflowCanvasNode;
  stableImage: StableWorkflowImageUploadResult | null;
  storedArtifactId?: string;
}): CodexGeneratedImageCanvasPayload {
  const now = new Date().toISOString();
  const imageArtifactId = input.storedArtifactId || `artifact-${input.node.id}-image-current`;
  const caption = input.event.caption?.trim() || "";
  const codexRunId = input.event.placeholderId ? `codex-${input.event.placeholderId}` : `codex-${input.node.id}`;
  const imageWidth = getStableWorkflowImageDimension(input.stableImage, input.dimensions, "width");
  const imageHeight = getStableWorkflowImageDimension(input.stableImage, input.dimensions, "height");
  const storage = input.stableImage?.mediaRef ? "asset-media" : input.storedArtifactId ? "indexeddb" : "data-url";

  const artifact: WorkflowArtifact = {
    id: imageArtifactId,
    kind: "image",
    label: input.fileName,
    createdAt: now,
    sourceNodeId: input.node.id,
    sourceOutputId: "image",
    url: input.displayUrl,
    width: imageWidth,
    height: imageHeight,
    metadata: {
      storage,
      ...(input.stableImage?.mediaRef ? { mediaRef: input.stableImage.mediaRef } : {}),
      ...(input.stableImage?.thumbnailUrl ? { thumbnailUrl: input.stableImage.thumbnailUrl } : {}),
      ...(input.stableImage?.thumbnailRef ? { thumbnailRef: input.stableImage.thumbnailRef } : {}),
      ...(input.stableImage?.previewUrl ? { previewUrl: input.stableImage.previewUrl } : {}),
      ...(input.stableImage?.mimeType ? { mimeType: input.stableImage.mimeType } : {}),
      ...(input.stableImage?.sizeBytes ? { sizeBytes: input.stableImage.sizeBytes } : {}),
      sourceKind: "generated",
      sourcePrompt: caption || undefined,
      sourceModelName: "Codex CLI",
      codexPlaceholderId: input.event.placeholderId ?? undefined,
      codexSourceNodeId: input.sourceNode?.id,
    },
  };

  const nextNode: WorkflowCanvasNode = {
    ...input.node,
    position: input.position,
    selected: true,
    data: {
      ...input.node.data,
      title: "Codex Image",
      eyebrow: "Codex CLI",
      status: "success",
      runningStartedAt: undefined,
      canCancelGeneration: false,
      thumbnailUrl: input.stableImage?.thumbnailUrl ?? input.node.data.thumbnailUrl,
      params: {
        ...(input.node.data.params as WorkflowImageParams),
        sourceKind: "generated",
        sourceId: input.event.placeholderId ?? imageArtifactId,
        sourceLabel: input.fileName,
        sourcePrompt: caption,
        sourceModelName: "Codex CLI",
        sourceImageUrl: input.displayUrl,
        sourceImageName: input.fileName,
        sourceImageArtifactId: input.storedArtifactId ?? imageArtifactId,
        sourceImageWidth: imageWidth,
        sourceImageHeight: imageHeight,
        displayImageWidth: undefined,
        displayImageHeight: undefined,
      },
      artifacts: upsertNodeArtifact(input.node.data.artifacts ?? [], artifact),
      history: upsertNodeHistoryEntry(input.node.data.history ?? [], {
        id: codexRunId,
        status: "success",
        startedAt:
          typeof input.node.data.runningStartedAt === "string" && input.node.data.runningStartedAt
            ? input.node.data.runningStartedAt
            : now,
        completedAt: now,
        inputArtifactIds: [],
        outputArtifactIds: [artifact.id],
        message: "Codex 图片生成完成",
      }),
      outputs: updateNodeOutputArtifacts(input.node.data.outputs, "image", [artifact.id]),
      sourceNodeId: input.sourceNode?.id,
      codexPlaceholderId: input.event.placeholderId ?? undefined,
      error: undefined,
    },
  };

  return {
    artifact,
    caption,
    codexRunId,
    imageArtifactId,
    imageHeight,
    imageWidth,
    nextNode,
    storage,
  };
}
