// Extension guide: docs/workflow-agent-extension-guide.md
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowTextParams,
} from "@/components/workflow/workflow-types";

export type AgentNodeKind = "text" | "image" | "video" | "audio" | "storyboard" | "unknown";

export type AgentNodeCapability =
  | "has_prompt"
  | "has_usable_image"
  | "can_generate_image"
  | "can_reverse_image"
  | "can_create_variations"
  | "can_reference"
  | "can_run"
  | "can_retry"
  | "can_explain";

export type AgentUsableImage = {
  source: "history" | "artifact" | "output" | "node" | "param_url" | "param_artifact";
  imageUrl?: string;
  artifactId?: string;
  width?: number;
  height?: number;
};

export type AgentNodeDescriptor = {
  id: string;
  kind: AgentNodeKind;
  title?: string;
  status?: string;
  hasPrompt: boolean;
  hasUsableAsset: boolean;
  references: string[];
  upstreamNodeIds: string[];
  downstreamNodeIds: string[];
  capabilities: AgentNodeCapability[];
  usableImage?: AgentUsableImage;
};

type BuildAgentNodeDescriptorsArgs = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
};

export function normalizeAgentNodeKind(value: unknown): AgentNodeKind {
  if (value === "text" || value === "image" || value === "video" || value === "audio" || value === "storyboard") {
    return value;
  }
  return "unknown";
}

export function getAgentNodePrompt(node: WorkflowCanvasNode) {
  if (node.data.kind === "text") {
    return ((node.data.params as WorkflowTextParams).prompt ?? "").trim();
  }

  if (node.data.kind === "image") {
    return ((node.data.params as WorkflowImageParams).prompt ?? "").trim();
  }

  const params = node.data.params as Partial<WorkflowTextParams | WorkflowImageParams> | undefined;
  return typeof params?.prompt === "string" ? params.prompt.trim() : "";
}

export function isAgentUsableImageUrl(value: unknown) {
  if (typeof value !== "string") return false;
  const normalized = value.trim();
  if (!normalized) return false;
  if (normalized.startsWith("blob:")) return true;
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(normalized)) return true;
  if (/^https?:\/\//i.test(normalized)) return true;
  if (normalized.startsWith("/")) return true;
  return false;
}

function getRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined;
  return value as Record<string, unknown>;
}

function readNestedString(root: unknown, path: string[]) {
  let current: unknown = root;

  for (const key of path) {
    const record = getRecord(current);
    if (!record) return undefined;
    current = record[key];
  }

  return typeof current === "string" && current.trim().length > 0 ? current.trim() : undefined;
}

function getImageUrlFromNodeData(node: WorkflowCanvasNode) {
  const data = node.data as Record<string, unknown>;
  const candidates = [
    readNestedString(data, ["imageUrl"]),
    readNestedString(data, ["resultUrl"]),
    readNestedString(data, ["outputUrl"]),
    readNestedString(data, ["generatedImageUrl"]),
    readNestedString(data, ["mediaUrl"]),
    readNestedString(data, ["artifactUrl"]),
    readNestedString(data, ["historyUrl"]),
    readNestedString(data, ["url"]),
    readNestedString(data, ["src"]),
    readNestedString(data, ["image", "url"]),
    readNestedString(data, ["image", "src"]),
    readNestedString(data, ["image", "resultUrl"]),
    readNestedString(data, ["asset", "url"]),
    readNestedString(data, ["artifact", "url"]),
    readNestedString(data, ["output", "imageUrl"]),
    readNestedString(data, ["output", "url"]),
    readNestedString(data, ["outputs", "imageUrl"]),
    readNestedString(data, ["generatedImage", "url"]),
    readNestedString(data, ["uploadedImage", "url"]),
    readNestedString(data, ["visualBrief", "resultImageUrl"]),
    readNestedString(data, ["images", "0", "url"]),
    readNestedString(data, ["imageUrls", "0"]),
    readNestedString(data, ["params", "sourceImageUrl"]),
  ];

  return candidates.find(isAgentUsableImageUrl);
}

export function resolveAgentUsableImage(node: WorkflowCanvasNode): AgentUsableImage | undefined {
  if (node.data.kind !== "image") return undefined;

  const params = (node.data.params ?? {}) as Partial<WorkflowImageParams>;
  const imageArtifacts = (node.data.artifacts ?? []).filter((artifact) => artifact.kind === "image");
  const artifactById = new Map(imageArtifacts.map((artifact) => [artifact.id, artifact]));

  if (params.sourceImageArtifactId) {
    const artifact = artifactById.get(params.sourceImageArtifactId);
    if (artifact?.url && isAgentUsableImageUrl(artifact.url)) {
      return {
        source: "param_artifact",
        imageUrl: artifact.url,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  if (isAgentUsableImageUrl(params.sourceImageUrl)) {
    return {
      source: "param_url",
      imageUrl: params.sourceImageUrl,
      artifactId: params.sourceImageArtifactId || undefined,
      width: params.sourceImageWidth,
      height: params.sourceImageHeight,
    };
  }

  for (const historyEntry of [...(node.data.history ?? [])].reverse()) {
    if (historyEntry.status !== "success") continue;
    for (const artifactId of [...historyEntry.outputArtifactIds].reverse()) {
      const artifact = artifactById.get(artifactId);
      if (!artifact?.url || !isAgentUsableImageUrl(artifact.url)) continue;
      return {
        source: "history",
        imageUrl: artifact.url,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  for (const artifact of imageArtifacts) {
    if (!artifact.url || !isAgentUsableImageUrl(artifact.url)) continue;
    return {
      source: "artifact",
      imageUrl: artifact.url,
      artifactId: artifact.id,
      width: artifact.width ?? params.sourceImageWidth,
      height: artifact.height ?? params.sourceImageHeight,
    };
  }

  for (const output of node.data.outputs ?? []) {
    if (output.kind !== "image") continue;
    for (const artifactId of output.artifactIds) {
      const artifact = artifactById.get(artifactId);
      if (!artifact?.url || !isAgentUsableImageUrl(artifact.url)) continue;
      return {
        source: "output",
        imageUrl: artifact.url,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  const nodeImageUrl = getImageUrlFromNodeData(node);
  if (nodeImageUrl) {
    return {
      source: "node",
      imageUrl: nodeImageUrl,
      artifactId: params.sourceImageArtifactId || undefined,
      width: params.sourceImageWidth,
      height: params.sourceImageHeight,
    };
  }

  return undefined;
}

export function hasAgentNodeResult(node: WorkflowCanvasNode) {
  if (node.data.kind === "text") return getAgentNodePrompt(node).length > 0;
  if (node.data.kind === "image") return Boolean(resolveAgentUsableImage(node));
  return (node.data.artifacts ?? []).length > 0 || (node.data.outputs ?? []).some((output) => output.artifactIds.length > 0);
}

function collectCapabilities(args: {
  kind: AgentNodeKind;
  hasPrompt: boolean;
  hasUsableAsset: boolean;
  status?: string;
}): AgentNodeCapability[] {
  const capabilities = new Set<AgentNodeCapability>(["can_explain"]);

  if (args.kind === "text" || args.kind === "image") {
    capabilities.add("can_reference");
    capabilities.add("can_run");
  }

  if (args.hasPrompt) {
    capabilities.add("has_prompt");
  }

  if (args.hasUsableAsset && args.kind === "image") {
    capabilities.add("has_usable_image");
    capabilities.add("can_reverse_image");
    capabilities.add("can_create_variations");
  }

  if (args.kind === "image" && args.hasPrompt) {
    capabilities.add("can_generate_image");
  }

  if (args.status === "error") {
    capabilities.add("can_retry");
  }

  return Array.from(capabilities);
}

export function buildAgentNodeDescriptors(args: BuildAgentNodeDescriptorsArgs): AgentNodeDescriptor[] {
  const incomingByNodeId = new Map<string, Set<string>>();
  const outgoingByNodeId = new Map<string, Set<string>>();

  for (const edge of args.edges) {
    if (!incomingByNodeId.has(edge.target)) incomingByNodeId.set(edge.target, new Set());
    if (!outgoingByNodeId.has(edge.source)) outgoingByNodeId.set(edge.source, new Set());
    incomingByNodeId.get(edge.target)?.add(edge.source);
    outgoingByNodeId.get(edge.source)?.add(edge.target);
  }

  const referencedByNodeId = new Map<string, Set<string>>();
  for (const node of args.nodes) {
    for (const reference of node.data.references ?? []) {
      if (!referencedByNodeId.has(reference.sourceNodeId)) {
        referencedByNodeId.set(reference.sourceNodeId, new Set());
      }
      referencedByNodeId.get(reference.sourceNodeId)?.add(node.id);
    }
  }

  return args.nodes.map((node) => {
    const kind = normalizeAgentNodeKind(node.data.kind);
    const prompt = getAgentNodePrompt(node);
    const usableImage = resolveAgentUsableImage(node);
    const references = (node.data.references ?? []).map((reference) => reference.sourceNodeId);
    const upstreamNodeIds = Array.from(new Set([...references, ...(incomingByNodeId.get(node.id) ?? [])]));
    const downstreamNodeIds = Array.from(new Set([...(outgoingByNodeId.get(node.id) ?? []), ...(referencedByNodeId.get(node.id) ?? [])]));
    const hasPrompt = prompt.length > 0;
    const hasUsableAsset = kind === "image" ? Boolean(usableImage) : hasAgentNodeResult(node);

    return {
      id: node.id,
      kind,
      title: node.data.title,
      status: node.data.status,
      hasPrompt,
      hasUsableAsset,
      references,
      upstreamNodeIds,
      downstreamNodeIds,
      capabilities: collectCapabilities({
        kind,
        hasPrompt,
        hasUsableAsset,
        status: node.data.status,
      }),
      usableImage,
    };
  });
}

export function getAgentNodeDescriptor(
  descriptors: AgentNodeDescriptor[],
  nodeId: string | undefined | null
) {
  if (!nodeId) return undefined;
  return descriptors.find((descriptor) => descriptor.id === nodeId);
}
