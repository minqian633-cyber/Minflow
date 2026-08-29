import type {
  WorkflowAgentParams,
  WorkflowArtifact,
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

export const AGENT_SYSTEM_INPUT_ID = "system-prompt";
export const AGENT_USER_INPUT_ID = "user-request";
export const AGENT_OUTPUT_ID = "text";
export const AGENT_CURRENT_OUTPUT_ARTIFACT_SUFFIX = "text-current";

export type AgentNodeInputs = {
  systemPrompt: string;
  userRequest: string;
  inputArtifactIds: string[];
};

export type AgentMessage = {
  role: "system" | "user";
  content: string;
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

  for (const edge of edges) {
    if (edge.target !== node.id) continue;
    const targetInputId = edge.targetHandle === AGENT_SYSTEM_INPUT_ID ? AGENT_SYSTEM_INPUT_ID : AGENT_USER_INPUT_ID;
    const sourceNode = nodeById.get(edge.source);
    if (!sourceNode) continue;

    const text = readNodeOutputText(sourceNode);
    if (!text || (sourceNode.data.kind !== "text" && sourceNode.data.kind !== "agent")) continue;
    valuesByInput.set(targetInputId, [...(valuesByInput.get(targetInputId) ?? []), text]);
    const artifactId = readCurrentTextArtifactId(sourceNode);
    if (artifactId) inputArtifactIds.push(artifactId);
  }

  return {
    systemPrompt: joinInputParts([params.systemPrompt, ...(valuesByInput.get(AGENT_SYSTEM_INPUT_ID) ?? [])]),
    userRequest: joinInputParts([params.userRequest, ...(valuesByInput.get(AGENT_USER_INPUT_ID) ?? [])]),
    inputArtifactIds,
  };
}

export function buildAgentMessages(inputs: AgentNodeInputs): AgentMessage[] {
  return [
    ...(inputs.systemPrompt ? [{ role: "system" as const, content: inputs.systemPrompt }] : []),
    ...(inputs.userRequest ? [{ role: "user" as const, content: inputs.userRequest }] : []),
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
