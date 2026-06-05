import { isAgentUsableImageUrl, resolveAgentUsableImage } from "@/lib/workflow-agent/agent-node-adapters";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowNodeReference } from "../workflow-types";

type CollectVisualReverseImageInputsOptions = {
  targetNode: WorkflowCanvasNode;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
};

export type VisualReverseImageInputs = {
  runTargetNode: WorkflowCanvasNode;
  resolvedImageUrls: string[];
  inputArtifactIds: string[];
};

export function collectVisualReverseImageInputs({
  targetNode,
  nodes,
  edges,
}: CollectVisualReverseImageInputsOptions): VisualReverseImageInputs | null {
  if (targetNode.data.kind !== "text") return null;

  const nodesById = new globalThis.Map(nodes.map((currentNode) => [currentNode.id, currentNode]));
  const runTargetNode = nodesById.get(targetNode.id) ?? targetNode;
  if (runTargetNode.data.kind !== "text") return null;

  const imageReferenceBySourceId = new globalThis.Map<string, WorkflowNodeReference>();
  for (const reference of runTargetNode.data.references ?? []) {
    const sourceNode = nodesById.get(reference.sourceNodeId);
    if (reference.sourceNodeKind !== "image" && sourceNode?.data.kind !== "image") continue;
    imageReferenceBySourceId.set(reference.sourceNodeId, reference);
  }

  for (const edge of edges) {
    if (edge.target !== runTargetNode.id) continue;
    const sourceNode = nodesById.get(edge.source);
    if (sourceNode?.data.kind !== "image" || imageReferenceBySourceId.has(sourceNode.id)) continue;
    imageReferenceBySourceId.set(sourceNode.id, {
      id: `edge-ref-${sourceNode.id}-${runTargetNode.id}`,
      sourceNodeId: sourceNode.id,
      sourceNodeKind: "image",
      title: sourceNode.data.title,
      label: sourceNode.data.eyebrow || sourceNode.data.title,
      createdAt: new Date().toISOString(),
    });
  }

  const resolvedImageUrls: string[] = [];
  const inputArtifactIds: string[] = [];
  for (const reference of imageReferenceBySourceId.values()) {
    const sourceNode = nodesById.get(reference.sourceNodeId);
    const usableImage = sourceNode ? resolveAgentUsableImage(sourceNode) : undefined;
    const imageUrl = usableImage?.imageUrl || (isAgentUsableImageUrl(reference.imageUrl) ? reference.imageUrl : undefined);
    const artifactId = usableImage?.artifactId || reference.imageArtifactId;

    if (imageUrl && !resolvedImageUrls.includes(imageUrl)) {
      resolvedImageUrls.push(imageUrl);
    }
    if (artifactId && !inputArtifactIds.includes(artifactId)) {
      inputArtifactIds.push(artifactId);
    }
  }

  return {
    runTargetNode,
    resolvedImageUrls,
    inputArtifactIds,
  };
}
