import type {
  WorkflowAgentParams,
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

const AGENT_SYSTEM_INPUT_ID = "system-prompt";
const AGENT_USER_INPUT_ID = "user-request";
const AGENT_MEDIA_INPUT_ID = "reference-media";

export const AGENT_OUTPUT_ID = "text";
export const AGENT_CURRENT_OUTPUT_ARTIFACT_SUFFIX = "text-current";

export type AgentNodeInputs = {
  systemPrompt: string;
  userRequest: string;
  imageUrls: string[];
  inputArtifactIds: string[];
};

export type AgentMessage = {
  role: "system" | "user";
  content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;
};

function readNodeOutputText(node: WorkflowCanvasNode) {
  if (node.data.kind === "agent") {
    return (node.data.params as WorkflowAgentParams).outputText.trim();
  }

  if (node.data.kind === "text") {
    const prompt = (node.data.params as { prompt?: unknown }).prompt;
    return typeof prompt === "string" ? prompt.trim() : "";
  }

  return "";
}

function readCurrentTextArtifactId(node: WorkflowCanvasNode) {
  const artifact = node.data.artifacts.find(
    (candidate) => candidate.kind === "text" && candidate.sourceOutputId === AGENT_OUTPUT_ID
  );
  return artifact?.id;
}

function readImageSource(node: WorkflowCanvasNode, reference: WorkflowCanvasNode["data"]["references"][number]) {
  if (node.data.kind !== "image") return null;
  const params = node.data.params as { sourceImageUrl?: string; sourceImageArtifactId?: string };
  const artifact = node.data.artifacts.find(
    (candidate) => candidate.kind === "image" && candidate.id === (reference.imageArtifactId || params.sourceImageArtifactId)
  );
  const url = artifact?.url || params.sourceImageUrl || reference.imageUrl;
  return typeof url === "string" && url.trim() ? { url: url.trim(), artifactId: artifact?.id || reference.imageArtifactId || params.sourceImageArtifactId } : null;
}

function joinInputParts(parts: string[]) {
  return parts.map((part) => part.trim()).filter(Boolean).join("\n\n");
}

export function resolveAgentNodeInputs(
  node: WorkflowCanvasNode,
  nodes: readonly WorkflowCanvasNode[],
  edges: readonly WorkflowCanvasEdge[]
): AgentNodeInputs {
  const params = node.data.params as WorkflowAgentParams;
  const nodeById = new Map(nodes.map((candidate) => [candidate.id, candidate]));
  const inputArtifactIds: string[] = [];
  const valuesByInput = new Map<string, string[]>();
  const imageSources: Array<{ url: string; artifactId?: string }> = [];
  const seenImageSources = new Set<string>();

  for (const edge of edges) {
    if (edge.target !== node.id) continue;
    const targetInputId = edge.targetHandle === AGENT_SYSTEM_INPUT_ID
      ? AGENT_SYSTEM_INPUT_ID
      : edge.targetHandle === AGENT_MEDIA_INPUT_ID
        ? AGENT_MEDIA_INPUT_ID
        : AGENT_USER_INPUT_ID;
    const sourceNode = nodeById.get(edge.source);
    if (!sourceNode) continue;

    if (targetInputId === AGENT_MEDIA_INPUT_ID) {
      const reference = node.data.references.find(
        (candidate) => candidate.sourceNodeId === sourceNode.id && (candidate.targetInputId ?? AGENT_USER_INPUT_ID) === AGENT_MEDIA_INPUT_ID
      );
      const imageSource = reference ? readImageSource(sourceNode, reference) : null;
      if (imageSource && !seenImageSources.has(imageSource.url)) {
        seenImageSources.add(imageSource.url);
        imageSources.push(imageSource);
        if (imageSource.artifactId) inputArtifactIds.push(imageSource.artifactId);
      }
      continue;
    }

    const text = readNodeOutputText(sourceNode);
    if (!text || (sourceNode.data.kind !== "text" && sourceNode.data.kind !== "agent")) continue;
    valuesByInput.set(targetInputId, [...(valuesByInput.get(targetInputId) ?? []), text]);
    const artifactId = readCurrentTextArtifactId(sourceNode);
    if (artifactId) inputArtifactIds.push(artifactId);
  }

  for (const reference of node.data.references) {
    if (reference.targetInputId !== AGENT_MEDIA_INPUT_ID || seenImageSources.has(reference.imageUrl ?? "")) continue;
    const sourceNode = nodeById.get(reference.sourceNodeId);
    const imageSource = sourceNode ? readImageSource(sourceNode, reference) : reference.imageUrl ? { url: reference.imageUrl, artifactId: reference.imageArtifactId } : null;
    if (!imageSource || seenImageSources.has(imageSource.url)) continue;
    seenImageSources.add(imageSource.url);
    imageSources.push(imageSource);
    if (imageSource.artifactId) inputArtifactIds.push(imageSource.artifactId);
  }

  return {
    systemPrompt: joinInputParts([params.systemPrompt, ...(valuesByInput.get(AGENT_SYSTEM_INPUT_ID) ?? [])]),
    userRequest: joinInputParts([params.userRequest, ...(valuesByInput.get(AGENT_USER_INPUT_ID) ?? [])]),
    imageUrls: imageSources.map((source) => source.url),
    inputArtifactIds,
  };
}

export function buildAgentMessages(inputs: AgentNodeInputs): AgentMessage[] {
  const userContent = [
    ...(inputs.userRequest ? [{ type: "text" as const, text: inputs.userRequest }] : []),
    ...inputs.imageUrls.map((url) => ({ type: "image_url" as const, image_url: { url } })),
  ];

  return [
    ...(inputs.systemPrompt ? [{ role: "system" as const, content: inputs.systemPrompt }] : []),
    ...(userContent.length > 0 ? [{ role: "user" as const, content: userContent }] : []),
  ];
}


export function buildAgentOutputArtifact(
  node: WorkflowCanvasNode,
  outputText: string,
  createdAt = new Date().toISOString()
): WorkflowArtifact {
  return {
    id: `artifact-${node.id}-${AGENT_CURRENT_OUTPUT_ARTIFACT_SUFFIX}`,
    kind: "text",
    label: node.data.title,
    createdAt,
    sourceNodeId: node.id,
    sourceOutputId: AGENT_OUTPUT_ID,
    text: outputText,
  };
}

export function buildAgentRunHistoryEntry(input: {
  runId: string;
  status: WorkflowNodeRunHistoryEntry["status"];
  startedAt: string;
  completedAt?: string;
  inputArtifactIds: string[];
  outputArtifactIds: string[];
  message?: string;
}): WorkflowNodeRunHistoryEntry {
  return {
    id: input.runId,
    status: input.status,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    inputArtifactIds: [...input.inputArtifactIds],
    outputArtifactIds: [...input.outputArtifactIds],
    message: input.message,
  };
}
