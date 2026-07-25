import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";

export type ControlMapConnectionRejectionCode =
  | "control-map-source-reserved"
  | "control-map-input-requires-image"
  | "control-map-input-already-connected";

export type ControlMapConnectionDecision =
  | { allowed: true }
  | {
      allowed: false;
      code: ControlMapConnectionRejectionCode;
      message: string;
    };

type ValidateControlMapConnectionInput = {
  sourceNode: WorkflowCanvasNode;
  targetNode: WorkflowCanvasNode;
  edges: readonly WorkflowCanvasEdge[];
};

export function validateControlMapConnection({
  sourceNode,
  targetNode,
  edges,
}: ValidateControlMapConnectionInput): ControlMapConnectionDecision {
  if (sourceNode.data.kind === "control-map") {
    return {
      allowed: false,
      code: "control-map-source-reserved",
      message: "ControlNet 的输出由运行结果自动创建，无需手动连线。",
    };
  }

  if (targetNode.data.kind !== "control-map") return { allowed: true };

  if (sourceNode.data.kind !== "image") {
    return {
      allowed: false,
      code: "control-map-input-requires-image",
      message: "ControlNet 节点只能连接一个图片节点作为输入。",
    };
  }

  const hasAnotherInput = edges.some(
    (edge) => edge.target === targetNode.id && edge.source !== sourceNode.id
  );
  if (hasAnotherInput) {
    return {
      allowed: false,
      code: "control-map-input-already-connected",
      message: "ControlNet 节点已经连接了输入图片，请先移除原连线。",
    };
  }

  return { allowed: true };
}
