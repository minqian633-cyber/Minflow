import { useEffect, useRef } from "react";
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";
import { validateEdgeReferenceConsistency } from "../workflow-reference-sync";

type UseEdgeReferenceConsistencyWarningOptions = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
};

export function useEdgeReferenceConsistencyWarning({ nodes, edges }: UseEdgeReferenceConsistencyWarningOptions) {
  const validationSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;

    const report = validateEdgeReferenceConsistency(nodes, edges);
    const signature = JSON.stringify({
      issueCount: report.issueCount,
      missingReferenceCount: report.missingReferenceCount,
      danglingReferenceCount: report.danglingReferenceCount,
      referenceWithoutEdgeCount: report.referenceWithoutEdgeCount,
      inputsMissingReferenceCount: report.inputsMissingReferenceCount,
      inputsWithoutReferenceCount: report.inputsWithoutReferenceCount,
      danglingInputSourceCount: report.danglingInputSourceCount,
      samples: report.samples,
    });

    if (validationSignatureRef.current === signature) return;
    validationSignatureRef.current = signature;

    if (report.issueCount > 0) {
      console.warn("[workflow-canvas:edge-reference-consistency]", report);
    }
  }, [edges, nodes]);
}
