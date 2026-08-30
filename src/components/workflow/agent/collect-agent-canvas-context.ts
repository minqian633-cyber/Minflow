import type { Viewport } from "@xyflow/react";
import type { AgentCanvasContext, AgentCanvasNodeSummary, AgentImageGenerationSettings, AgentNodeReferenceSummary } from "./agent-types";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams, WorkflowNodeKind, WorkflowTextParams } from "../workflow-types";
import { resolveAgentUsableImage } from "@/lib/workflow-agent/agent-node-adapters";

const MAX_CONTEXT_NODES = 80;
const MAX_SUMMARY_IMAGE_URL_LENGTH = 8_192;
const MAX_AGENT_IMAGE_MODEL_LENGTH = 120;

type AgentCanvasSourceNode = WorkflowCanvasNode & {
  data: WorkflowCanvasNode["data"] & { kind: WorkflowNodeKind };
};

function isAgentCanvasSourceNode(node: WorkflowCanvasNode): node is AgentCanvasSourceNode {
  return node.data.kind === "text" || node.data.kind === "image" || node.data.kind === "annotation";
}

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
  return (node.data.references ?? [])
    .filter(
      (reference) =>
        reference.sourceNodeKind === "text" ||
        reference.sourceNodeKind === "image" ||
        reference.sourceNodeKind === "annotation"
    )
    .map((reference) => ({
    sourceNodeId: reference.sourceNodeId,
    sourceNodeKind: reference.sourceNodeKind,
    label: reference.label,
    title: reference.title,
    hasImage: Boolean(reference.imageUrl),
    imageName: reference.imageName,
    }));
}

function sanitizeAgentImageModel(value: unknown) {
  if (typeof value !== "string") return undefined;
  const model = value.trim();
  if (!model || model.length > MAX_AGENT_IMAGE_MODEL_LENGTH) return undefined;
  if (model.toLowerCase().startsWith("local-")) return undefined;
  return model;
}

function sanitizeAgentImageAspectRatio(value: unknown) {
  switch (value) {
    case "auto":
    case "1:1":
    case "3:4":
    case "4:3":
    case "2:3":
    case "3:2":
    case "4:5":
    case "5:4":
    case "16:9":
    case "9:16":
    case "21:9":
    case "9:21":
      return value;
    default:
      return undefined;
  }
}

function sanitizeAgentImageQuality(value: unknown): AgentImageGenerationSettings["quality"] | undefined {
  switch (value) {
    case "low":
    case "medium":
    case "high":
      return value;
    default:
      return undefined;
  }
}

function sanitizeAgentImageResolution(value: unknown): AgentImageGenerationSettings["resolution"] | undefined {
  switch (value) {
    case "1k":
    case "2k":
    case "4k":
      return value;
    default:
      return undefined;
  }
}

function summarizeImageGenerationSettings(params: WorkflowImageParams): AgentImageGenerationSettings | undefined {
  const settings: AgentImageGenerationSettings = {};
  const model = sanitizeAgentImageModel(params.model);
  const aspectRatio = sanitizeAgentImageAspectRatio(params.aspectRatio);
  const quality = sanitizeAgentImageQuality(params.quality);
  const resolution = sanitizeAgentImageResolution(params.resolution);

  if (model) settings.model = model;
  if (aspectRatio) settings.aspectRatio = aspectRatio;
  if (quality) settings.quality = quality;
  if (resolution) settings.resolution = resolution;
  return Object.keys(settings).length > 0 ? settings : undefined;
}

function summarizeImageUrl(value: string | undefined) {
  if (!value) return undefined;
  if (value.startsWith("data:image/") && value.length > MAX_SUMMARY_IMAGE_URL_LENGTH) {
    return undefined;
  }
  return value;
}

function resolveUsableImage(node: WorkflowCanvasNode) {
  const resolved = resolveAgentUsableImage(node);
  if (!resolved) return undefined;

  return {
    ...resolved,
    imageUrl: summarizeImageUrl(resolved.imageUrl),
  };
}

function summarizeNode(node: AgentCanvasSourceNode): AgentCanvasNodeSummary {
  const references = summarizeReferences(node);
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
    referenceCount: references.length,
    references,
  };

  if (node.data.kind !== "image") {
    return baseSummary;
  }

  const params = node.data.params as WorkflowImageParams;
  const usableImage = resolveUsableImage(node);
  const imageGenerationSettings = summarizeImageGenerationSettings(params);
  const hasAnyImageSignal =
    Boolean(params.sourceImageUrl || params.sourceImageArtifactId) ||
    (node.data.outputs ?? []).some((output) => output.kind === "image" && output.artifactIds.length > 0) ||
    (node.data.artifacts ?? []).some((artifact) => artifact.kind === "image") ||
    (node.data.history ?? []).some((entry) => entry.status === "success" && entry.outputArtifactIds.length > 0);

  return {
    ...baseSummary,
    visualBrief: node.data.visualBrief,
    ...(imageGenerationSettings ? { imageGenerationSettings } : {}),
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
  nodes: AgentCanvasSourceNode[];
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
  const nodes = orderNodesForAgentContext({
    ...input,
    nodes: input.nodes.filter(isAgentCanvasSourceNode),
  });
  const includedNodeIds = new Set(nodes.map((node) => node.id));
  const edges = input.edges.filter((edge) => includedNodeIds.has(edge.source) && includedNodeIds.has(edge.target));
  const includedEdgeIds = new Set(edges.map((edge) => edge.id));

  return {
    selectedNodeIds: input.selectedNodeIds.filter((nodeId) => includedNodeIds.has(nodeId)),
    selectedEdgeIds: input.selectedEdgeIds.filter((edgeId) => includedEdgeIds.has(edgeId)),
    focusedNodeId: input.focusedNodeId && includedNodeIds.has(input.focusedNodeId) ? input.focusedNodeId : null,
    viewport: { ...input.viewport },
    nodes: nodes.map(summarizeNode),
    edges: edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
      })),
  };
}
