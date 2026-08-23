import type { AgentToolCall } from "@/lib/workflow-agent/agent-types";
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";

export type AgentGenerationPreflightInput = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  toolCalls: AgentToolCall[];
};

export type AgentGenerationPreflightResult =
  | { ok: true; generatedNodeIds: string[]; referenceNodeIds: string[] }
  | { ok: false; detail: string };

function getReferenceNodeIds(node: WorkflowCanvasNode) {
  if (node.data.kind !== "image") return [];
  return Array.from(
    new Set([
      ...(node.data.visualBrief?.sourceReferenceNodeIds ?? []),
      ...((node.data.references ?? []).map((reference) => reference.sourceNodeId)),
    ])
  );
}

function hasSameOrder(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function validateAgentGenerationPreflight(
  input: AgentGenerationPreflightInput
): AgentGenerationPreflightResult {
  const imageToolCalls = input.toolCalls.filter((toolCall) => toolCall.name === "run_image_generation");
  const generatedNodeIds = imageToolCalls.map((toolCall) => toolCall.arguments.nodeId);
  const nodeById = new Map(input.nodes.map((node) => [node.id, node] as const));
  const edgeKeys = new Set(input.edges.map((edge) => `${edge.source}->${edge.target}`));
  const referenceNodeIds = new Set<string>();

  for (const nodeId of generatedNodeIds) {
    const node = nodeById.get(nodeId);
    if (!node || node.data.kind !== "image") {
      return { ok: false, detail: `生成节点尚未创建：${nodeId}` };
    }
    if (node.data.status !== "running") {
      return { ok: false, detail: `生成节点尚未进入生成中状态：${nodeId}` };
    }

    const visualReferenceNodeIds = node.data.visualBrief?.sourceReferenceNodeIds ?? [];
    const storedReferenceNodeIds = (node.data.references ?? []).map((reference) => reference.sourceNodeId);
    if (
      visualReferenceNodeIds.length > 0 &&
      storedReferenceNodeIds.length > 0 &&
      !hasSameOrder(visualReferenceNodeIds, storedReferenceNodeIds)
    ) {
      return { ok: false, detail: `参考图顺序未保持：${nodeId}` };
    }

    for (const sourceNodeId of getReferenceNodeIds(node)) {
      referenceNodeIds.add(sourceNodeId);
      if (!nodeById.has(sourceNodeId)) {
        return { ok: false, detail: `参考图节点不存在：${sourceNodeId}` };
      }
      if (!edgeKeys.has(`${sourceNodeId}->${nodeId}`)) {
        return { ok: false, detail: `参考图尚未连接到生成节点：${sourceNodeId} -> ${nodeId}` };
      }
    }
  }

  return {
    ok: true,
    generatedNodeIds,
    referenceNodeIds: Array.from(referenceNodeIds),
  };
}

export function assertAgentGenerationPreflight(input: AgentGenerationPreflightInput) {
  const result = validateAgentGenerationPreflight(input);
  if (!result.ok) throw new Error(`Agent generation preflight failed: ${result.detail}`);
  return result;
}
