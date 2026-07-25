import type { NodeSnapInput } from "../node-snapping";
import type { WorkflowCanvasNode, WorkflowImageParams, WorkflowTextParams } from "../workflow-types";
import { CONTROL_MAP_NODE_SIZE } from "../control-map/control-map-node-constants";
import { MODEL3D_NODE_SIZE } from "../model3d/model3d-node-constants";
import { constrainImageFrameWidth, getImageFrameRatio, getImageFrameSize } from "./canvas-image-frame-size";

function getFallbackImageNodeSnapSize(params: WorkflowImageParams) {
  const displayWidth = params.displayImageWidth;
  const displayHeight = params.displayImageHeight;
  if (displayWidth && displayHeight) {
    const ratio = getImageFrameRatio(params.sourceImageWidth, params.sourceImageHeight, displayWidth / displayHeight);
    return constrainImageFrameWidth(displayWidth, ratio);
  }
  return getImageFrameSize(params.sourceImageWidth, params.sourceImageHeight, params.aspectRatio);
}

export function getWorkflowNodeSnapInput(node: WorkflowCanvasNode): NodeSnapInput {
  if (node.data.kind === "control-map") {
    return {
      id: node.id,
      position: node.position,
      size: CONTROL_MAP_NODE_SIZE,
    };
  }

  if (node.data.kind === "model3d") {
    return {
      id: node.id,
      position: node.position,
      size: MODEL3D_NODE_SIZE,
    };
  }

  if (node.data.kind === "image") {
    return {
      id: node.id,
      position: node.position,
      size: getFallbackImageNodeSnapSize(node.data.params as WorkflowImageParams),
    };
  }

  const measuredWidth = node.measured?.width ?? node.width;
  const measuredHeight = node.measured?.height ?? node.height;
  if (measuredWidth && measuredHeight) {
    return {
      id: node.id,
      position: node.position,
      size: {
        width: measuredWidth,
        height: measuredHeight,
      },
    };
  }

  const textParams = node.data.params as WorkflowTextParams;
  return {
    id: node.id,
    position: node.position,
    size: {
      width: Math.max(textParams.textBoxWidth ?? 620, 420),
      height: Math.max(textParams.textBoxHeight ?? 300, 220) + 30,
    },
  };
}
