import type { MediaInsertPayload } from "../asset-history-types";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";

function buildInsertMediaImageParams(node: WorkflowCanvasNode, payload: MediaInsertPayload) {
  return {
    ...(node.data.params as WorkflowImageParams),
    sourceKind: payload.sourceType,
    sourceId: payload.sourceId,
    sourceLabel: payload.sourceLabel ?? payload.name,
    sourcePrompt: payload.sourcePrompt,
    sourceModelName: payload.sourceModelName,
    sourceImageUrl: payload.url,
    sourceImageName: payload.name,
    sourceImageWidth: payload.width,
    sourceImageHeight: payload.height,
  } satisfies WorkflowImageParams;
}

export function buildInsertMediaImageNodeData(
  node: WorkflowCanvasNode,
  payload: MediaInsertPayload
): WorkflowCanvasNode["data"] {
  return {
    ...node.data,
    status: "ready",
    sourceType: payload.sourceType,
    sourceId: payload.sourceId,
    thumbnailUrl: payload.thumbnailUrl,
    params: buildInsertMediaImageParams(node, payload),
  };
}
