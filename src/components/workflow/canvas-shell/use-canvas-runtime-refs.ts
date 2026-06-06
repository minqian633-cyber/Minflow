"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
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

type UseCanvasRuntimeRefSyncParams = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  canvasGroups: WorkflowCanvasGroup[];
  canvasAssetRefs: WorkflowCanvasAssetRef[];
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  edgesRef: MutableRefObject<WorkflowCanvasEdge[]>;
  canvasGroupsRef: MutableRefObject<WorkflowCanvasGroup[]>;
  canvasAssetRefsRef: MutableRefObject<WorkflowCanvasAssetRef[]>;
  selectionRef: MutableRefObject<CanvasSelectionSnapshot>;
};

export function useCanvasRuntimeRefSync({
  nodes,
  edges,
  canvasGroups,
  canvasAssetRefs,
  selectedNodeId,
  selectedNodeIds,
  selectedEdgeIds,
  nodesRef,
  edgesRef,
  canvasGroupsRef,
  canvasAssetRefsRef,
  selectionRef,
}: UseCanvasRuntimeRefSyncParams) {
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes, nodesRef]);

  useEffect(() => {
    edgesRef.current = edges;
  }, [edges, edgesRef]);

  useEffect(() => {
    canvasGroupsRef.current = canvasGroups;
  }, [canvasGroups, canvasGroupsRef]);

  useEffect(() => {
    canvasAssetRefsRef.current = canvasAssetRefs;
  }, [canvasAssetRefs, canvasAssetRefsRef]);

  useEffect(() => {
    selectionRef.current = {
      selectedNodeId,
      selectedNodeIds,
      selectedEdgeIds,
    };
  }, [selectedEdgeIds, selectedNodeId, selectedNodeIds, selectionRef]);
}
