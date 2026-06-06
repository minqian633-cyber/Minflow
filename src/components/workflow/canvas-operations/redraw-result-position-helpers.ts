import { buildRedrawCommandResultNodePosition } from "../redraw/redraw-command-executor";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";

export const REDRAW_RESULT_NODE_GAP = 96;

export function getRedrawResultNodePosition(sourceNode: WorkflowCanvasNode, sourceParams: WorkflowImageParams) {
  return buildRedrawCommandResultNodePosition({ sourceNode, sourceImageParams: sourceParams }).resultNodePosition;
}
