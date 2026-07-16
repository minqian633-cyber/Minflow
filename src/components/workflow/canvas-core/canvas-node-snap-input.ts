import type { NodeSnapInput } from "../node-snapping";
import type { WorkflowCanvasNode, WorkflowImageParams, WorkflowTextParams } from "../workflow-types";
import { MODEL3D_NODE_SIZE } from "../model3d/model3d-node-constants";

const IMAGE_FRAME_MIN_RATIO = 9 / 16;
const IMAGE_FRAME_MAX_RATIO = 2.15;

function getAspectRatioValue(aspectRatio?: string) {
  const match = aspectRatio?.match(/^\s*(\d+)\s*:\s*(\d+)\s*$/);
  if (!match) return 1;

  const width = Number(match[1]);
  const height = Number(match[2]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  return width / height;
}

function getFallbackImageNodeSnapSize(params: WorkflowImageParams) {
  const displayWidth = params.displayImageWidth;
  const displayHeight = params.displayImageHeight;
  if (displayWidth && displayHeight) {
    const rawRatio =
      params.sourceImageWidth && params.sourceImageHeight
        ? params.sourceImageWidth / params.sourceImageHeight
        : displayWidth / displayHeight;
    const ratio = Math.min(Math.max(rawRatio, IMAGE_FRAME_MIN_RATIO), IMAGE_FRAME_MAX_RATIO);

    return {
      width: displayWidth,
      height: Math.round(displayWidth / ratio),
    };
  }

  const rawRatio =
    params.sourceImageWidth && params.sourceImageHeight
      ? params.sourceImageWidth / params.sourceImageHeight
      : getAspectRatioValue(params.aspectRatio);
  const ratio = Math.min(Math.max(rawRatio, IMAGE_FRAME_MIN_RATIO), IMAGE_FRAME_MAX_RATIO);

  if (ratio < 1) {
    const height = 320;
    return {
      width: Math.round(height * ratio),
      height,
    };
  }

  const width = 360;
  return {
    width,
    height: Math.round(width / ratio),
  };
}

export function getWorkflowNodeSnapInput(node: WorkflowCanvasNode): NodeSnapInput {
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
