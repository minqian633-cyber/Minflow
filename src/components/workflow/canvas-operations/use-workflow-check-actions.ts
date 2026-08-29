import { useCallback, type Dispatch, type SetStateAction } from "react";
import { validateWorkflow } from "../workflow-data";
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";
import { applyWorkflowValidationIssuesToNodes, getWorkflowCheckRunTarget } from "./workflow-check-helpers";

type UseWorkflowCheckActionsOptions = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeId: string | null;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  runImageGeneration: (node: WorkflowCanvasNode) => Promise<unknown>;
  runVisualReverse: (node: WorkflowCanvasNode) => Promise<unknown>;
  runAgentNode: (nodeId: string) => Promise<void>;
  showNotice: (message: string) => void;
};

export function useWorkflowCheckActions({
  nodes,
  edges,
  selectedNodeId,
  setNodes,
  runImageGeneration,
  runVisualReverse,
  runAgentNode,
  showNotice,
}: UseWorkflowCheckActionsOptions) {
  const runWorkflowCheck = useCallback(() => {
    const runTarget = getWorkflowCheckRunTarget(nodes, selectedNodeId);

    if (runTarget.kind === "image-generation") {
      void runImageGeneration(runTarget.node).catch((error) => {
        console.warn("[workflow-canvas] image generation failed", error);
      });
      return;
    }

    if (runTarget.kind === "visual-reverse") {
      void runVisualReverse(runTarget.node).catch((error) => {
        console.warn("[workflow-canvas] visual reverse failed", error);
      });
      return;
    }

    if (runTarget.kind === "agent-generation") {
      void runAgentNode(runTarget.node.id).catch((error) => {
        console.warn("[workflow-canvas] Agent generation failed", error);
      });
      return;
    }

    const issues = validateWorkflow(nodes, edges);

    setNodes((current) => applyWorkflowValidationIssuesToNodes(current, issues));

    if (issues.length === 0) {
      showNotice("运行前检查通过，后续可以接真实生成接口。");
      return;
    }

    showNotice(issues[0].message);
  }, [edges, nodes, runAgentNode, runImageGeneration, runVisualReverse, selectedNodeId, setNodes, showNotice]);

  return { runWorkflowCheck };
}
