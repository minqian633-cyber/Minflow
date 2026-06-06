import { useCallback, type MutableRefObject } from "react";
import { buildWorkflowDocument } from "../workflow-data";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowDocument,
} from "../workflow-types";

type UseWorkflowDocumentBuilderOptions = {
  projectId?: string;
  workflowIdRef: MutableRefObject<string>;
  workflowName: string;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
  canvasHistory: WorkflowDocument["history"];
  getViewport: () => WorkflowDocument["viewport"];
};

export function useWorkflowDocumentBuilder({
  projectId,
  workflowIdRef,
  workflowName,
  nodes,
  edges,
  canvasGroups,
  canvasAssetRefs,
  canvasHistory,
  getViewport,
}: UseWorkflowDocumentBuilderOptions) {
  const createDocument = useCallback((): WorkflowDocument => {
    return buildWorkflowDocument({
      id: projectId ?? workflowIdRef.current,
      name: workflowName.trim() || "Untitled",
      nodes,
      edges,
      canvasGroups,
      canvasAssetRefs,
      viewport: getViewport(),
      history: canvasHistory,
    });
  }, [canvasAssetRefs, canvasGroups, canvasHistory, edges, getViewport, nodes, projectId, workflowIdRef, workflowName]);

  return { createDocument };
}
