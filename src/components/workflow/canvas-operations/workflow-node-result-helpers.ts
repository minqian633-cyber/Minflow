import type {
  WorkflowArtifact,
  WorkflowCanvasNode,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";
import type { StableWorkflowImageUploadResult } from "../canvas-interactions/canvas-image-input-helpers";

export function upsertNodeHistoryEntry(history: WorkflowNodeRunHistoryEntry[], entry: WorkflowNodeRunHistoryEntry) {
  return [...history.filter((item) => item.id !== entry.id), entry].slice(-10);
}

export function upsertNodeArtifact(artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) {
  return [artifact, ...artifacts.filter((item) => item.id !== artifact.id)];
}

export function getStableWorkflowImageDimension(
  stableImage: StableWorkflowImageUploadResult | null,
  fallback: { width?: number; height?: number },
  dimension: "width" | "height"
) {
  return stableImage?.[dimension] ?? fallback[dimension];
}

export function updateNodeOutputArtifacts(
  outputs: WorkflowCanvasNode["data"]["outputs"],
  outputId: string,
  artifactIds: string[]
) {
  return outputs.map((output) => (output.id === outputId ? { ...output, artifactIds } : output));
}
