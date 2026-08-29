import type { NodeTypes } from "@xyflow/react";
import ControlMapNode from "../control-map/ControlMapNode";
import Model3DNode from "../model3d/Model3DNode";
import WorkflowNode from "../WorkflowNode";
import AgentNode from "../agent/AgentNode";

export const workflowCanvasNodeTypes = {
  workflowNode: WorkflowNode,
  agentNode: AgentNode,
  model3dNode: Model3DNode,
  controlMapNode: ControlMapNode,
} satisfies NodeTypes;
