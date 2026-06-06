"use client";

import { useRef } from "react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { initialEdges, initialNodes } from "../canvas-core/workflow-canvas-defaults";
import type { WorkflowCanvasAssetRef, WorkflowCanvasEdge, WorkflowCanvasGroup, WorkflowCanvasNode } from "../workflow-types";

export function useCanvasRuntimeRefs() {
  const canvasRootRef = useRef<HTMLDivElement | null>(null);
  const workflowIdRef = useRef("local-workflow");
  const pendingCodexReferenceNodeIdsRef = useRef<string[]>([]);
  const codexGenerationBeforeSnapshotByPlaceholderRef = useRef(new globalThis.Map<string, CanvasSnapshot>());
  const nodesRef = useRef<WorkflowCanvasNode[]>(initialNodes);
  const edgesRef = useRef<WorkflowCanvasEdge[]>(initialEdges);
  const canvasGroupsRef = useRef<WorkflowCanvasGroup[]>([]);
  const canvasAssetRefsRef = useRef<WorkflowCanvasAssetRef[]>([]);
  const selectionRef = useRef<CanvasSelectionSnapshot>({
    selectedNodeId: null,
    selectedNodeIds: [],
    selectedEdgeIds: [],
  });
  const skipNextPaneClickRef = useRef(false);
  const imageGenerationControllersRef = useRef<globalThis.Map<string, AbortController>>(new globalThis.Map());

  return {
    canvasRootRef,
    workflowIdRef,
    pendingCodexReferenceNodeIdsRef,
    codexGenerationBeforeSnapshotByPlaceholderRef,
    nodesRef,
    edgesRef,
    canvasGroupsRef,
    canvasAssetRefsRef,
    selectionRef,
    skipNextPaneClickRef,
    imageGenerationControllersRef,
  };
}
