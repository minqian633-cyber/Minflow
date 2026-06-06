import { useCallback, type MutableRefObject } from "react";
import { getWorkflowNodeCenter } from "./use-canvas-group-actions";
import { getWorkflowNodeSnapInput } from "../canvas-core/canvas-node-snap-input";
import {
  CANVAS_IMAGE_FOCUS_DURATION_MS,
  CANVAS_IMAGE_FOCUS_ZOOM,
} from "../canvas-shell/canvas-view-constants";
import { getCodexPlaceholderIdFromNode } from "../canvas-operations/use-codex-image-placeholder-actions";
import type { AgentMessageAttachment } from "../agent/agent-types";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";

type SetCanvasCenter = (
  x: number,
  y: number,
  options: { zoom: number; duration: number }
) => Promise<boolean> | void;

type UseCanvasImageFocusActionsOptions = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  setCenter: SetCanvasCenter;
  applyCanvasSelectionState: (nodeIds: string[], edgeIds: string[]) => void;
  showNotice: (message: string) => void;
};

export function useCanvasImageFocusActions({
  nodesRef,
  setCenter,
  applyCanvasSelectionState,
  showNotice,
}: UseCanvasImageFocusActionsOptions) {
  const focusImageNodeOnCanvas = useCallback(
    (node: WorkflowCanvasNode) => {
      if (node.data.kind !== "image") return;
      const center = getWorkflowNodeCenter(node, getWorkflowNodeSnapInput);
      window.requestAnimationFrame(() => {
        void setCenter(center.x, center.y, {
          zoom: CANVAS_IMAGE_FOCUS_ZOOM,
          duration: CANVAS_IMAGE_FOCUS_DURATION_MS,
        });
      });
    },
    [setCenter]
  );

  const focusAgentImageAttachmentOnCanvas = useCallback(
    (attachment: AgentMessageAttachment) => {
      if (attachment.type !== "image") return;
      const imageUrl = attachment.imageUrl?.trim();
      const artifactId = attachment.artifactId?.trim();
      const nodeId = attachment.nodeId?.trim() || attachment.id?.trim();
      const placeholderId = attachment.placeholderId?.trim();
      const targetNode = nodesRef.current.find((node) => {
        if (node.data.kind !== "image") return false;
        if (nodeId && node.id === nodeId) return true;
        if (placeholderId && getCodexPlaceholderIdFromNode(node) === placeholderId) return true;
        const params = node.data.params as WorkflowImageParams;
        if (artifactId) {
          if (params.sourceImageArtifactId === artifactId) return true;
          if ((node.data.artifacts ?? []).some((artifact) => artifact.id === artifactId)) return true;
          if ((node.data.outputs ?? []).some((output) => output.artifactIds.includes(artifactId))) return true;
        }
        if (imageUrl) {
          if (params.sourceImageUrl === imageUrl || node.data.thumbnailUrl === imageUrl) return true;
          if ((node.data.artifacts ?? []).some((artifact) => artifact.url === imageUrl)) return true;
        }
        return false;
      });

      if (!targetNode) {
        showNotice("画布中找不到这张图片节点，可能已经被删除。");
        return;
      }

      applyCanvasSelectionState([targetNode.id], []);
      focusImageNodeOnCanvas(targetNode);
    },
    [applyCanvasSelectionState, focusImageNodeOnCanvas, nodesRef, showNotice]
  );

  return { focusImageNodeOnCanvas, focusAgentImageAttachmentOnCanvas };
}
