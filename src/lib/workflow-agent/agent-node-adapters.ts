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

function pickPreferredAgentImageUrl(values: unknown[]) {
  const usableUrls = values.filter((value): value is string => isAgentUsableImageUrl(value));
  return usableUrls.find((url) => !url.trim().toLowerCase().startsWith("blob:") && !/^data:/i.test(url)) ?? usableUrls[0];
}

function mediaRefToAgentImageUrl(mediaRef: unknown) {
  if (typeof mediaRef !== "string" || !mediaRef.trim()) return undefined;
  const normalized = mediaRef.trim().replace(/^\/+/, "");
  if (!/^(assets|history)\/(originals|thumbnails|previews)\//i.test(normalized)) return undefined;
  const prefix = normalized.startsWith("history/") ? "/api/history-media/" : "/api/asset-media/";
  return `${prefix}${normalized
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

function getImageArtifactUrl(artifact: NonNullable<WorkflowCanvasNode["data"]["artifacts"]>[number]) {
  return pickPreferredAgentImageUrl([
    mediaRefToAgentImageUrl(readNestedString(artifact.metadata, ["mediaRef"])),
    mediaRefToAgentImageUrl(readNestedString(artifact.metadata, ["previewRef"])),
    mediaRefToAgentImageUrl(readNestedString(artifact.metadata, ["thumbnailRef"])),
    readNestedString(artifact.metadata, ["thumbnailUrl"]),
    readNestedString(artifact.metadata, ["previewUrl"]),
    artifact.url,
  ]);
}

function getImageUrlFromNodeData(node: WorkflowCanvasNode) {
  const data = node.data as Record<string, unknown>;
  const candidates = [
    mediaRefToAgentImageUrl(readNestedString(data, ["mediaRef"])),
    mediaRefToAgentImageUrl(readNestedString(data, ["previewRef"])),
    mediaRefToAgentImageUrl(readNestedString(data, ["thumbnailRef"])),
    readNestedString(data, ["imageUrl"]),
    readNestedString(data, ["resultUrl"]),
    readNestedString(data, ["outputUrl"]),
    readNestedString(data, ["generatedImageUrl"]),
    readNestedString(data, ["mediaUrl"]),
    readNestedString(data, ["artifactUrl"]),
    readNestedString(data, ["historyUrl"]),
    readNestedString(data, ["thumbnailUrl"]),
    readNestedString(data, ["previewUrl"]),
    readNestedString(data, ["url"]),
    readNestedString(data, ["src"]),
    readNestedString(data, ["image", "url"]),
    readNestedString(data, ["image", "src"]),
    readNestedString(data, ["image", "resultUrl"]),
    readNestedString(data, ["asset", "url"]),
    readNestedString(data, ["asset", "thumbnailUrl"]),
    readNestedString(data, ["asset", "previewUrl"]),
    readNestedString(data, ["artifact", "url"]),
    readNestedString(data, ["artifact", "metadata", "thumbnailUrl"]),
    readNestedString(data, ["artifact", "metadata", "previewUrl"]),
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
  const parameterMediaUrl = pickPreferredAgentImageUrl([
    mediaRefToAgentImageUrl(readNestedString(params, ["mediaRef"])),
    mediaRefToAgentImageUrl(readNestedString(params, ["previewRef"])),
    mediaRefToAgentImageUrl(readNestedString(params, ["thumbnailRef"])),
  ]);

  if (params.sourceImageArtifactId) {
    const artifact = artifactById.get(params.sourceImageArtifactId);
    const artifactUrl = artifact ? getImageArtifactUrl(artifact) : undefined;
    if (artifact && artifactUrl) {
      return {
        source: "param_artifact",
        imageUrl: artifactUrl,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  const nodeImageUrl = parameterMediaUrl ?? getImageUrlFromNodeData(node);
  const paramImageUrl = params.sourceImageUrl;
  const paramIsTransient = typeof paramImageUrl === "string" && /^(blob:|data:)/i.test(paramImageUrl.trim());
  if (isAgentUsableImageUrl(paramImageUrl) && (!paramIsTransient || !nodeImageUrl)) {
    return {
      source: "param_url",
      imageUrl: paramImageUrl,
      artifactId: params.sourceImageArtifactId || undefined,
      width: params.sourceImageWidth,
      height: params.sourceImageHeight,
    };
  }

  for (const historyEntry of [...(node.data.history ?? [])].reverse()) {
    if (historyEntry.status !== "success") continue;
    for (const artifactId of [...historyEntry.outputArtifactIds].reverse()) {
      const artifact = artifactById.get(artifactId);
      const artifactUrl = artifact ? getImageArtifactUrl(artifact) : undefined;
      if (!artifact || !artifactUrl) continue;
      return {
        source: "history",
        imageUrl: artifactUrl,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

  for (const artifact of imageArtifacts) {
    const artifactUrl = getImageArtifactUrl(artifact);
    if (!artifactUrl) continue;
    return {
      source: "artifact",
      imageUrl: artifactUrl,
      artifactId: artifact.id,
      width: artifact.width ?? params.sourceImageWidth,
      height: artifact.height ?? params.sourceImageHeight,
    };
  }

  for (const output of node.data.outputs ?? []) {
    if (output.kind !== "image") continue;
    for (const artifactId of output.artifactIds) {
      const artifact = artifactById.get(artifactId);
      const artifactUrl = artifact ? getImageArtifactUrl(artifact) : undefined;
      if (!artifact || !artifactUrl) continue;
      return {
        source: "output",
        imageUrl: artifactUrl,
        artifactId: artifact.id,
        width: artifact.width ?? params.sourceImageWidth,
        height: artifact.height ?? params.sourceImageHeight,
      };
    }
  }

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
