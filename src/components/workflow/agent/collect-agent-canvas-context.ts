import type { Viewport } from "@xyflow/react";
import type { AgentCanvasContext, AgentCanvasNodeSummary, AgentImageGenerationSettings, AgentNodeReferenceSummary } from "./agent-types";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams, WorkflowTextParams } from "../workflow-types";

const MAX_CONTEXT_NODES = 80;
const MAX_SUMMARY_IMAGE_URL_LENGTH = 8_192;

function getPrompt(node: WorkflowCanvasNode) {
  if (node.data.kind === "text") {
    return ((node.data.params as WorkflowTextParams).prompt || "").trim();
  }

  return ((node.data.params as WorkflowImageParams).prompt || "").trim();
}

function getModel(node: WorkflowCanvasNode) {
  if (node.data.kind === "text") {
    return (node.data.params as WorkflowTextParams).model || "";
  }

  return (node.data.params as WorkflowImageParams).model || "";
}

function getMode(node: WorkflowCanvasNode) {
  if (node.data.kind === "text") {
    return (node.data.params as WorkflowTextParams).mode;
  }

  return undefined;
}

function summarizeReferences(node: WorkflowCanvasNode): AgentNodeReferenceSummary[] {
  return (node.data.references ?? []).map((reference) => ({
    sourceNodeId: reference.sourceNodeId,
    sourceNodeKind: reference.sourceNodeKind,
    label: reference.label,
    title: reference.title,
    hasImage: Boolean(reference.imageUrl),
    imageName: reference.imageName,
  }));
}

function summarizeImageGenerationSettings(params: WorkflowImageParams): AgentImageGenerationSettings {
  return {
    model: params.model,
    aspectRatio: params.aspectRatio,
    quality: params.quality,
    resolution: params.resolution,
    multiplier:
      params.multiplier === "1x" || params.multiplier === "2x" || params.multiplier === "4x" || params.multiplier === "8x"
        ? params.multiplier
        : undefined,
  };
}

function isUsableImageUrl(value: unknown) {
  if (typeof value !== "string") return false;
  const normalized = value.trim();
  if (!normalized) return false;
  if (normalized.startsWith("blob:")) return true;
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(normalized)) return true;
  if (/^https?:\/\//i.test(normalized)) return true;
  if (normalized.startsWith("/")) return true;
  return false;
}

function summarizeImageUrl(value: string | undefined) {
  if (!value) return undefined;
  if (value.startsWith("data:image/") && value.length > MAX_SUMMARY_IMAGE_URL_LENGTH) {
    return undefined;
  }
  return value;
}

function resolveUsableImage(node: WorkflowCanvasNode) {
  if (node.data.kind !== "image") return undefined;

  const params = node.data.params as WorkflowImageParams;
  const imageArtifacts = (node.data.artifacts ?? []).filter((artifact) => artifact.kind === "image");
  const artifactById = new Map(imageArtifacts.map((artifact) => [artifact.id, artifact]));

  for (const historyEntry of [...(node.data.history ?? [])].reverse()) {
    if (historyEntry.status !== "success") continue;
    for (const artifactId of [...historyEntry.outputArtifactIds].reverse()) {
      const artifact = artifactById.get(artifactId);
      if (!artifact?.url || !isUsableImageUrl(artifact.url)) continue;
      return {
        source: "history" as const,
        imageUrl: summarizeImageUrl(artifact.url),
        artifactId: artifact.id,
      };
    }
  }

  for (const artifact of imageArtifacts) {
    if (!artifact.url || !isUsableImageUrl(artifact.url)) continue;
    return {
      source: "artifact" as const,
      imageUrl: summarizeImageUrl(artifact.url),
      artifactId: artifact.id,
    };
  }

  for (const output of node.data.outputs ?? []) {
    if (output.kind !== "image") continue;
    for (const artifactId of output.artifactIds) {
      const artifact = artifactById.get(artifactId);
      if (!artifact?.url || !isUsableImageUrl(artifact.url)) continue;
      return {
        source: "output" as const,
        imageUrl: summarizeImageUrl(artifact.url),
        artifactId: artifact.id,
      };
    }
  }

  if (isUsableImageUrl(params.sourceImageUrl)) {
    return {
      source: "param_url" as const,
      imageUrl: summarizeImageUrl(params.sourceImageUrl),
      artifactId: params.sourceImageArtifactId || undefined,
    };
  }

  if (params.sourceImageArtifactId) {
    const artifact = artifactById.get(params.sourceImageArtifactId);
    if (artifact?.url && isUsableImageUrl(artifact.url)) {
      return {
        source: "param_artifact" as const,
        imageUrl: summarizeImageUrl(artifact.url),
        artifactId: artifact.id,
      };
    }
  }

  return undefined;
}

function summarizeNode(node: WorkflowCanvasNode): AgentCanvasNodeSummary {
  const baseSummary: AgentCanvasNodeSummary = {
    id: node.id,
    kind: node.data.kind,
    title: node.data.title,
    eyebrow: node.data.eyebrow,
    status: node.data.status,
    position: { ...node.position },
    size: {
      width: node.measured?.width,
      height: node.measured?.height,
    },
    prompt: getPrompt(node),
    model: getModel(node),
    mode: getMode(node),
    referenceCount: node.data.references?.length ?? 0,
    references: summarizeReferences(node),
  };

  if (node.data.kind !== "image") {
    return baseSummary;
  }

  const params = node.data.params as WorkflowImageParams;
  const usableImage = resolveUsableImage(node);
  const hasAnyImageSignal =
    Boolean(params.sourceImageUrl || params.sourceImageArtifactId) ||
    (node.data.outputs ?? []).some((output) => output.kind === "image" && output.artifactIds.length > 0) ||
    (node.data.artifacts ?? []).some((artifact) => artifact.kind === "image") ||
    (node.data.history ?? []).some((entry) => entry.status === "success" && entry.outputArtifactIds.length > 0);

  return {
    ...baseSummary,
    visualBrief: node.data.visualBrief,
    imageGenerationSettings: summarizeImageGenerationSettings(params),
    imageSummary: {
      imageName: params.sourceImageName || undefined,
      hasImage: hasAnyImageSignal,
      hasUsableImage: Boolean(usableImage),
      width: params.sourceImageWidth || undefined,
      height: params.sourceImageHeight || undefined,
      sourceKind: params.sourceKind,
      sourceLabel: params.sourceLabel || params.sourceImageName || undefined,
      usableImage,
    },
  };
}

function orderNodesForAgentContext(input: {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  focusedNodeId: string | null;
}) {
  if (input.nodes.length <= MAX_CONTEXT_NODES) {
    return input.nodes;
  }

  const preferredIds = new Set<string>();
  if (input.focusedNodeId) preferredIds.add(input.focusedNodeId);
  input.selectedNodeIds.forEach((id) => preferredIds.add(id));

  for (const edge of input.edges) {
    if (preferredIds.has(edge.source)) preferredIds.add(edge.target);
    if (preferredIds.has(edge.target)) preferredIds.add(edge.source);
  }

  for (const node of input.nodes) {
    if (preferredIds.has(node.id)) {
      (node.data.references ?? []).forEach((reference) => preferredIds.add(reference.sourceNodeId));
    }
  }

  const selectedAndRelated = input.nodes.filter((node) => preferredIds.has(node.id));
  const rest = input.nodes.filter((node) => !preferredIds.has(node.id));
  return [...selectedAndRelated, ...rest].slice(0, MAX_CONTEXT_NODES);
}

export function collectAgentCanvasContext(input: {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  focusedNodeId: string | null;
  viewport: Viewport;
}): AgentCanvasContext {
  const nodes = orderNodesForAgentContext(input);
  const includedNodeIds = new Set(nodes.map((node) => node.id));

  return {
    selectedNodeIds: [...input.selectedNodeIds],
    selectedEdgeIds: [...input.selectedEdgeIds],
    focusedNodeId: input.focusedNodeId,
    viewport: { ...input.viewport },
    nodes: nodes.map(summarizeNode),
    edges: input.edges
      .filter((edge) => includedNodeIds.has(edge.source) && includedNodeIds.has(edge.target))
      .map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
      })),
  };
}
