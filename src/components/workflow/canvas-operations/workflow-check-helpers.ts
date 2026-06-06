import type { WorkflowCanvasNode, WorkflowValidationIssue } from "../workflow-types";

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
