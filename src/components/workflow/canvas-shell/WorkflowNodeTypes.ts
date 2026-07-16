import type { NodeTypes } from "@xyflow/react";
import Model3DNode from "../model3d/Model3DNode";
import WorkflowNode from "../WorkflowNode";

export const workflowCanvasNodeTypes = {
  workflowNode: WorkflowNode,
  model3dNode: Model3DNode,
} satisfies NodeTypes;
