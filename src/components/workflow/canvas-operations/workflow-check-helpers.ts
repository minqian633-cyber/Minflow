import type { WorkflowCanvasNode, WorkflowTextParams, WorkflowValidationIssue } from "../workflow-types";

export type WorkflowCheckRunTarget =
  | { kind: "image-generation"; node: WorkflowCanvasNode }
  | { kind: "visual-reverse"; node: WorkflowCanvasNode }
  | { kind: "agent-generation"; node: WorkflowCanvasNode }
  | { kind: "workflow-check" };

export function getWorkflowCheckRunTarget(
  nodes: WorkflowCanvasNode[],
  selectedNodeId: string | null
): WorkflowCheckRunTarget {
  const selectedNode = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) : null;
  if (selectedNode?.data.kind === "agent") return { kind: "agent-generation", node: selectedNode };
  if (selectedNode?.data.kind === "image") return { kind: "image-generation", node: selectedNode };

  const isReversePromptTextNode =
    selectedNode?.data.kind === "text" &&
    (selectedNode.data.references ?? []).some((reference) => reference.sourceNodeKind === "image") &&
    (selectedNode.data.params as WorkflowTextParams).mode === "reverse-prompt";

  if (selectedNode && isReversePromptTextNode) return { kind: "visual-reverse", node: selectedNode };
  return { kind: "workflow-check" };
}

export function applyWorkflowValidationIssuesToNodes(
  nodes: WorkflowCanvasNode[],
  issues: WorkflowValidationIssue[]
): WorkflowCanvasNode[] {
  const issueNodeIds = new Set(issues.map((issue) => issue.nodeId).filter((nodeId): nodeId is string => Boolean(nodeId)));

  return nodes.map((node) => ({
    ...node,
    data: {
      ...node.data,
      status: issueNodeIds.has(node.id) ? "warning" : "ready",
    },
  }));
}
