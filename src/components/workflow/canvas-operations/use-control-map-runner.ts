"use client";

import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { CanvasSnapshot } from "../canvas-history";
import { controlMapProcessAdapter } from "../control-map/control-map-process-client";
import {
  CONTROL_MAP_RUN_REQUEST_EVENT,
  CONTROL_MAP_RUNTIME_INSTALL_ACTION_EVENT,
  isControlMapRunRequest,
  isControlMapRuntimeInstallActionEventDetail,
  publishControlMapRuntimeInstallState,
  type ControlMapRunRequest,
  type ControlMapRuntimeInstallActionEventDetail,
} from "../control-map/control-map-events";
import { storeControlMapResult } from "../control-map/control-map-result-storage";
import {
  controlMapRuntimeAdapter,
} from "../control-map/control-map-runtime-client";
import {
  mapControlMapRuntimeProbeToInstallState,
  mapControlMapRuntimeProgressToInstallState,
  type ControlMapRuntimeInstallRequest,
} from "../control-map/control-map-runtime-contract";
import type { WorkflowImageStableSourceResolution } from "../workflow-image-source";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import type { CommitControlMapResultInput } from "./use-control-map-result-commit";

type UseControlMapRunnerOptions = {
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  stabilizeWorkflowImageNodeSource: (
    node: WorkflowCanvasNode
  ) => Promise<WorkflowImageStableSourceResolution>;
  commitControlMapResult: (input: CommitControlMapResultInput) => Promise<unknown>;
  showNotice: (message: string) => void;
  trackAssetObjectUrl: (url: string) => string;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
};

function findControlMapRunNodes(snapshot: CanvasSnapshot, request: ControlMapRunRequest) {
  const controlMapNode = snapshot.nodes.find((node) => node.id === request.nodeId);
  if (!controlMapNode || controlMapNode.data.kind !== "control-map") {
    throw new Error("没有找到要运行的 ControlNet 节点。");
  }
  const sourceNodeId = controlMapNode.data.references.find(
    (reference) => reference.sourceNodeKind === "image"
  )?.sourceNodeId;
  const sourceImageNode = snapshot.nodes.find((node) => node.id === sourceNodeId);
  if (!sourceImageNode || sourceImageNode.data.kind !== "image") {
    throw new Error("请先连接一张图片，再生成控制图。");
  }
  const connected = snapshot.edges.some(
    (edge) => edge.source === sourceImageNode.id && edge.target === controlMapNode.id
  );
  if (!connected) throw new Error("图片连接已失效，请重新连接后再试。");
  return { controlMapNode, sourceImageNode };
}

async function loadSourceBlob(source: WorkflowImageStableSourceResolution) {
  const response = await fetch(source.imageUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("无法读取 Control Map 的源图片。");
  const blob = await response.blob();
  if (blob.size <= 0) throw new Error("Control Map 的源图片为空。");
  return blob;
}

export function useControlMapRunner({
  getCurrentCanvasSnapshot,
  nodesRef,
  setNodes,
  stabilizeWorkflowImageNodeSource,
  commitControlMapResult,
  showNotice,
  trackAssetObjectUrl,
  normalizeWorkflowRunErrorMessage,
}: UseControlMapRunnerOptions) {
  const pendingRunRef = useRef<ControlMapRunRequest | null>(null);
  const activeInstallRef = useRef<ControlMapRuntimeInstallRequest | null>(null);
  const activeNodeIdsRef = useRef<Set<string>>(new Set());

  const patchControlMapNode = useCallback(
    (nodeId: string, patch: (node: WorkflowCanvasNode) => WorkflowCanvasNode) => {
      const nextNodes = nodesRef.current.map((node) => (node.id === nodeId ? patch(node) : node));
      nodesRef.current = nextNodes;
      setNodes(nextNodes);
    },
    [nodesRef, setNodes]
  );

  const markRequestProcessor = useCallback(
    (request: ControlMapRunRequest) => {
      patchControlMapNode(request.nodeId, (node) =>
        node.data.kind === "control-map"
          ? {
              ...node,
              data: {
                ...node.data,
                params: { processor: request.processor },
              },
            }
          : node
      );
    },
    [patchControlMapNode]
  );

  const runProcessor = useCallback(
    async (request: ControlMapRunRequest) => {
      if (activeNodeIdsRef.current.has(request.nodeId)) {
        showNotice("这个 ControlNet 节点正在处理，请稍候。");
        return;
      }
      const snapshot = getCurrentCanvasSnapshot();
      const { controlMapNode, sourceImageNode } = findControlMapRunNodes(snapshot, request);
      activeNodeIdsRef.current.add(request.nodeId);
      const generatedAt = Date.now();
      const startedAt = new Date().toISOString();
      const runId = `run-${request.nodeId}-${request.processor}-${generatedAt}`;
      patchControlMapNode(request.nodeId, (node) =>
        node.data.kind === "control-map"
          ? {
              ...node,
              data: {
                ...node.data,
                status: "running",
                runningStartedAt: startedAt,
                canCancelGeneration: false,
                params: { processor: request.processor },
                error: undefined,
              },
            }
          : node
      );

      let resultCommitStarted = false;
      try {
        const source = await stabilizeWorkflowImageNodeSource(sourceImageNode);
        const sourceBlob = await loadSourceBlob(source);
        const processed = await controlMapProcessAdapter.process({
          processor: request.processor,
          sourceBlob,
          sourceFileName:
            source.sourceImageName ||
            (sourceImageNode.data.params as WorkflowImageParams).sourceImageName ||
            "source-image",
        });
        const stored = await storeControlMapResult({
          nodeId: request.nodeId,
          processor: request.processor,
          generatedAt,
          result: processed,
          trackObjectUrl: trackAssetObjectUrl,
        });
        resultCommitStarted = true;
        await commitControlMapResult({
          controlMapNodeId: request.nodeId,
          processor: request.processor,
          result: stored,
          generatedAt,
          runId,
          startedAt,
          completedAt: new Date().toISOString(),
          beforeRunControlMapNode: controlMapNode,
        });
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "控制图生成失败");
        patchControlMapNode(request.nodeId, (node) =>
          node.data.kind === "control-map"
            ? {
                ...node,
                data: {
                  ...node.data,
                  status: "error",
                  runningStartedAt: undefined,
                  canCancelGeneration: false,
                  params: { processor: request.processor },
                  error: {
                    message,
                    code: "control_map_processing_failed",
                    at: new Date().toISOString(),
                  },
                },
              }
            : node
        );
        if (!resultCommitStarted) showNotice(message);
      } finally {
        activeNodeIdsRef.current.delete(request.nodeId);
      }
    },
    [
      commitControlMapResult,
      getCurrentCanvasSnapshot,
      normalizeWorkflowRunErrorMessage,
      patchControlMapNode,
      showNotice,
      stabilizeWorkflowImageNodeSource,
      trackAssetObjectUrl,
    ]
  );

  const handleRunRequest = useCallback(
    async (request: ControlMapRunRequest) => {
      try {
        findControlMapRunNodes(getCurrentCanvasSnapshot(), request);
        pendingRunRef.current = request;
        markRequestProcessor(request);
        const probe = await controlMapRuntimeAdapter.probe(request.processor);
        if (probe.availability === "ready") {
          pendingRunRef.current = null;
          publishControlMapRuntimeInstallState(null);
          await runProcessor(request);
          return;
        }
        if (probe.availability === "installing") {
          publishControlMapRuntimeInstallState({
            ...mapControlMapRuntimeProbeToInstallState(request.nodeId, probe),
            stage: "error",
            canCancel: false,
            canRetry: true,
            errorMessage: "另一个 Control Map 依赖安装任务正在运行，请稍后重试。",
          });
          return;
        }
        publishControlMapRuntimeInstallState(
          mapControlMapRuntimeProbeToInstallState(request.nodeId, probe)
        );
      } catch (error) {
        pendingRunRef.current = null;
        const message = normalizeWorkflowRunErrorMessage(error, "Control Map 运行环境检查失败");
        showNotice(message);
      }
    },
    [
      getCurrentCanvasSnapshot,
      markRequestProcessor,
      normalizeWorkflowRunErrorMessage,
      runProcessor,
      showNotice,
    ]
  );

  const handleInstallAction = useCallback(
    async (detail: ControlMapRuntimeInstallActionEventDetail) => {
      const pending = pendingRunRef.current;
      if (
        !pending ||
        pending.nodeId !== detail.nodeId ||
        pending.processor !== detail.processor
      ) {
        return;
      }
      if (detail.action === "close") {
        pendingRunRef.current = null;
        publishControlMapRuntimeInstallState(null);
        return;
      }
      if (detail.action === "continue") {
        pendingRunRef.current = null;
        publishControlMapRuntimeInstallState(null);
        await runProcessor(pending);
        return;
      }
      if (detail.action === "cancel") {
        const active = activeInstallRef.current;
        if (active) await controlMapRuntimeAdapter.cancel(active);
        return;
      }
      if (activeInstallRef.current) return;

      const installRequest: ControlMapRuntimeInstallRequest = {
        requestId: `control-map-install-${detail.nodeId}-${detail.processor}-${Date.now()}`,
        processor: detail.processor,
      };
      activeInstallRef.current = installRequest;
      let lastStage: string | undefined;
      try {
        await controlMapRuntimeAdapter.install(installRequest, (progress) => {
          lastStage = progress.stage;
          publishControlMapRuntimeInstallState(
            mapControlMapRuntimeProgressToInstallState(detail.nodeId, progress)
          );
        });
        if (lastStage !== "ready") {
          publishControlMapRuntimeInstallState({
            nodeId: detail.nodeId,
            processor: detail.processor,
            stage: "ready",
            progressPercent: 100,
            canCancel: false,
          });
        }
      } catch (error) {
        if (lastStage !== "cancelled") {
          publishControlMapRuntimeInstallState({
            nodeId: detail.nodeId,
            processor: detail.processor,
            stage: "error",
            canCancel: false,
            canRetry: true,
            canResume: true,
            errorMessage: normalizeWorkflowRunErrorMessage(error, "Control Map 依赖安装失败"),
          });
        }
      } finally {
        activeInstallRef.current = null;
      }
    },
    [normalizeWorkflowRunErrorMessage, runProcessor]
  );

  useEffect(() => {
    const onRunRequest = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isControlMapRunRequest(detail)) void handleRunRequest(detail);
    };
    const onInstallAction = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      if (isControlMapRuntimeInstallActionEventDetail(detail)) {
        void handleInstallAction(detail);
      }
    };
    window.addEventListener(CONTROL_MAP_RUN_REQUEST_EVENT, onRunRequest);
    window.addEventListener(CONTROL_MAP_RUNTIME_INSTALL_ACTION_EVENT, onInstallAction);
    return () => {
      window.removeEventListener(CONTROL_MAP_RUN_REQUEST_EVENT, onRunRequest);
      window.removeEventListener(CONTROL_MAP_RUNTIME_INSTALL_ACTION_EVENT, onInstallAction);
    };
  }, [handleInstallAction, handleRunRequest]);
}
