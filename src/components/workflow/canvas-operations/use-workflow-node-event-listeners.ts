import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { CanvasSnapshot } from "../canvas-history";
import type { WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";
import {
  IMAGE_GENERATION_CANCEL_EVENT,
  NODE_IMAGE_CROP_EXIT_EVENT,
  NODE_IMAGE_CROP_SUBMIT_EVENT,
  NODE_IMAGE_EXPAND_EXIT_EVENT,
  NODE_IMAGE_EXPAND_SUBMIT_EVENT,
  NODE_IMAGE_REDRAW_EXIT_EVENT,
  NODE_IMAGE_REDRAW_SUBMIT_EVENT,
  NODE_RESIZE_HISTORY_EVENT,
  AGENT_CANCEL_EVENT,
  AGENT_RUN_EVENT,
  type CropSubmitEventDetail,
  type ExpandSubmitEventDetail,
  type ImageGenerationCancelEventDetail,
  type NodeResizeHistoryEventDetail,
  type RedrawSubmitEventDetail,
  type AgentCancelEventDetail,
  type AgentRunEventDetail,
} from "./workflow-node-event-contracts";
import type { ImageRedrawProcessMode } from "./use-image-redraw-runner";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSnapshot["selection"]
) => CanvasSnapshot;

type RunImageRedraw = (input: {
  nodeId: string;
  prompt: string;
  maskDataUrl: string;
  maskWidth: number;
  maskHeight: number;
  multiplier?: string;
  processMode?: ImageRedrawProcessMode;
}) => Promise<void>;

type RunImageExpand = (input: {
  nodeId: string;
  prompt: string;
  sourceFrameSize: NonNullable<ExpandSubmitEventDetail["sourceFrameSize"]>;
  sourceNaturalSize: ExpandSubmitEventDetail["sourceNaturalSize"];
  targetFrameRect: NonNullable<ExpandSubmitEventDetail["targetFrameRect"]>;
  marginsCanvas: NonNullable<ExpandSubmitEventDetail["marginsCanvas"]>;
  aspectRatioPreset: NonNullable<ExpandSubmitEventDetail["aspectRatioPreset"]>;
  model: string;
  resolution: "1k" | "2k" | "4k";
  count: number;
}) => Promise<void>;

type RunImageCrop = (input: {
  nodeId: string;
  sourceFrameSize: NonNullable<CropSubmitEventDetail["sourceFrameSize"]>;
  sourceNaturalSize: NonNullable<CropSubmitEventDetail["sourceNaturalSize"]>;
  cropFrameRect: NonNullable<CropSubmitEventDetail["cropFrameRect"]>;
  cropPixelRect: NonNullable<CropSubmitEventDetail["cropPixelRect"]>;
  aspectRatioPreset: NonNullable<CropSubmitEventDetail["aspectRatioPreset"]>;
}) => Promise<void>;

type UseWorkflowNodeEventListenersOptions = {
  imageGenerationControllersRef: MutableRefObject<globalThis.Map<string, AbortController>>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  commitCanvasHistory: (label: string, before: CanvasSnapshot, after: CanvasSnapshot) => void;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  clearInterruptedImageGeneration: (node: WorkflowCanvasNode, message: string) => WorkflowCanvasNode;
  showNotice: (message: string) => void;
  setActiveRedrawNodeId: Dispatch<SetStateAction<string | null>>;
  setActiveExpandNodeId: Dispatch<SetStateAction<string | null>>;
  setActiveCropNodeId: Dispatch<SetStateAction<string | null>>;
  runImageRedraw: RunImageRedraw;
  runImageExpand: RunImageExpand;
  runImageCrop: RunImageCrop;
  runAgentNode: (nodeId: string) => Promise<void>;
  cancelAgentNode: (nodeId: string) => boolean;
};

export function useWorkflowNodeEventListeners({
  imageGenerationControllersRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  commitCanvasHistory,
  setNodes,
  clearInterruptedImageGeneration,
  showNotice,
  setActiveRedrawNodeId,
  setActiveExpandNodeId,
  setActiveCropNodeId,
  runImageRedraw,
  runImageExpand,
  runImageCrop,
  runAgentNode,
  cancelAgentNode,
}: UseWorkflowNodeEventListenersOptions) {
  useEffect(() => {
    const handleAgentRun = (event: Event) => {
      const detail = (event as CustomEvent<AgentRunEventDetail>).detail;
      if (!detail?.nodeId) return;
      void runAgentNode(detail.nodeId).catch((error) => console.warn("[workflow-canvas] Agent run failed", error));
    };
    const handleAgentCancel = (event: Event) => {
      const detail = (event as CustomEvent<AgentCancelEventDetail>).detail;
      if (!detail?.nodeId) return;
      if (!cancelAgentNode(detail.nodeId)) showNotice("这个 Agent 当前没有正在运行的任务。");
    };

    window.addEventListener(AGENT_RUN_EVENT, handleAgentRun as EventListener);
    window.addEventListener(AGENT_CANCEL_EVENT, handleAgentCancel as EventListener);
    return () => {
      window.removeEventListener(AGENT_RUN_EVENT, handleAgentRun as EventListener);
      window.removeEventListener(AGENT_CANCEL_EVENT, handleAgentCancel as EventListener);
    };
  }, [cancelAgentNode, runAgentNode, showNotice]);
  useEffect(() => {
    const handleCancelImageGeneration = (event: Event) => {
      const detail = (event as CustomEvent<ImageGenerationCancelEventDetail>).detail;
      if (!detail?.nodeId) return;

      const controller = imageGenerationControllersRef.current.get(detail.nodeId);
      if (controller && !controller.signal.aborted) {
        controller.abort();
        return;
      }

      imageGenerationControllersRef.current.delete(detail.nodeId);
      setNodes((current) =>
        current.map((node) =>
          node.id === detail.nodeId ? clearInterruptedImageGeneration(node, "上次图片生成已中断，请重新生成。") : node
        )
      );
      showNotice("已停止这个节点的生成中状态，请重新生成。");
    };

    window.addEventListener(IMAGE_GENERATION_CANCEL_EVENT, handleCancelImageGeneration as EventListener);
    return () => {
      window.removeEventListener(IMAGE_GENERATION_CANCEL_EVENT, handleCancelImageGeneration as EventListener);
    };
  }, [clearInterruptedImageGeneration, imageGenerationControllersRef, setNodes, showNotice]);

  useEffect(() => {
    const handleNodeResizeHistory = (event: Event) => {
      const detail = (event as CustomEvent<NodeResizeHistoryEventDetail>).detail;
      if (!detail?.nodeId || (!detail.beforeParams && !detail.beforeNodeDimensions)) return;

      window.setTimeout(() => {
        const after = getCurrentCanvasSnapshot();
        if (!after.nodes.some((node) => node.id === detail.nodeId)) return;

        const beforeNodes = after.nodes.map((node) => {
          if (node.id !== detail.nodeId) return node;
          const beforeNode = {
            ...node,
            data: {
              ...node.data,
              params: {
                ...node.data.params,
                ...(detail.beforeParams ?? {}),
              },
            },
          };
          if (detail.beforeNodeDimensions) {
            if (detail.beforeNodeDimensions.width !== undefined) beforeNode.width = detail.beforeNodeDimensions.width;
            if (detail.beforeNodeDimensions.height !== undefined) beforeNode.height = detail.beforeNodeDimensions.height;
          }
          return beforeNode;
        });

        commitCanvasHistory(detail.label || "调整节点大小", createCanvasSnapshotRef.current(beforeNodes, after.edges, after.selection), after);
      }, 0);
    };

    window.addEventListener(NODE_RESIZE_HISTORY_EVENT, handleNodeResizeHistory as EventListener);
    return () => window.removeEventListener(NODE_RESIZE_HISTORY_EVENT, handleNodeResizeHistory as EventListener);
  }, [commitCanvasHistory, createCanvasSnapshotRef, getCurrentCanvasSnapshot]);

  useEffect(() => {
    const imageGenerationControllers = imageGenerationControllersRef.current;

    return () => {
      imageGenerationControllers.forEach((controller) => controller.abort());
      imageGenerationControllers.clear();
    };
  }, [imageGenerationControllersRef]);

  useEffect(() => {
    const handleNodeImageRedrawExit = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      setActiveRedrawNodeId((current) => (current === detail.nodeId ? null : current));
    };

    const handleNodeImageRedrawSubmit = (event: Event) => {
      const detail = (event as CustomEvent<RedrawSubmitEventDetail<ImageRedrawProcessMode>>).detail;
      if (!detail?.nodeId || !detail.maskDataUrl) {
        detail?.onComplete?.({ ok: false, error: "缺少局部重绘遮罩。" });
        return;
      }

      void runImageRedraw({
        nodeId: detail.nodeId,
        prompt: typeof detail.prompt === "string" ? detail.prompt : "",
        maskDataUrl: detail.maskDataUrl,
        maskWidth: Number(detail.maskWidth) || 0,
        maskHeight: Number(detail.maskHeight) || 0,
        multiplier: detail.multiplier,
        processMode: detail.processMode,
      }).then(
        () => {
          setActiveRedrawNodeId((current) => (current === detail.nodeId ? null : current));
          detail.onComplete?.({ ok: true });
        },
        (error) => {
          detail.onComplete?.({ ok: false, error: error instanceof Error ? error.message : "局部重绘失败" });
        }
      );
    };

    window.addEventListener(NODE_IMAGE_REDRAW_EXIT_EVENT, handleNodeImageRedrawExit as EventListener);
    window.addEventListener(NODE_IMAGE_REDRAW_SUBMIT_EVENT, handleNodeImageRedrawSubmit as EventListener);
    return () => {
      window.removeEventListener(NODE_IMAGE_REDRAW_EXIT_EVENT, handleNodeImageRedrawExit as EventListener);
      window.removeEventListener(NODE_IMAGE_REDRAW_SUBMIT_EVENT, handleNodeImageRedrawSubmit as EventListener);
    };
  }, [runImageRedraw, setActiveRedrawNodeId]);

  useEffect(() => {
    const handleNodeImageExpandExit = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      setActiveExpandNodeId((current) => (current === detail.nodeId ? null : current));
    };

    const handleNodeImageExpandSubmit = (event: Event) => {
      const detail = (event as CustomEvent<ExpandSubmitEventDetail>).detail;
      if (!detail?.nodeId || !detail.sourceFrameSize || !detail.targetFrameRect || !detail.marginsCanvas) {
        detail?.onComplete?.({ ok: false, error: "缺少扩图范围。" });
        return;
      }

      void runImageExpand({
        nodeId: detail.nodeId,
        prompt: typeof detail.prompt === "string" ? detail.prompt : "",
        sourceFrameSize: detail.sourceFrameSize,
        sourceNaturalSize: detail.sourceNaturalSize,
        targetFrameRect: detail.targetFrameRect,
        marginsCanvas: detail.marginsCanvas,
        aspectRatioPreset: detail.aspectRatioPreset ?? "custom",
        model: typeof detail.model === "string" && detail.model.trim() ? detail.model.trim() : "gpt-image-2",
        resolution:
          detail.resolution === "1k" || detail.resolution === "2k" || detail.resolution === "4k"
            ? detail.resolution
            : "2k",
        count: Number(detail.count) || 1,
      }).then(
        () => {
          setActiveExpandNodeId((current) => (current === detail.nodeId ? null : current));
          detail.onComplete?.({ ok: true });
        },
        (error) => {
          detail.onComplete?.({ ok: false, error: error instanceof Error ? error.message : "扩图失败" });
        }
      );
    };

    window.addEventListener(NODE_IMAGE_EXPAND_EXIT_EVENT, handleNodeImageExpandExit as EventListener);
    window.addEventListener(NODE_IMAGE_EXPAND_SUBMIT_EVENT, handleNodeImageExpandSubmit as EventListener);
    return () => {
      window.removeEventListener(NODE_IMAGE_EXPAND_EXIT_EVENT, handleNodeImageExpandExit as EventListener);
      window.removeEventListener(NODE_IMAGE_EXPAND_SUBMIT_EVENT, handleNodeImageExpandSubmit as EventListener);
    };
  }, [runImageExpand, setActiveExpandNodeId]);

  useEffect(() => {
    const handleNodeImageCropExit = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      setActiveCropNodeId((current) => (current === detail.nodeId ? null : current));
    };

    const handleNodeImageCropSubmit = (event: Event) => {
      const detail = (event as CustomEvent<CropSubmitEventDetail>).detail;
      if (!detail?.nodeId || !detail.sourceFrameSize || !detail.sourceNaturalSize || !detail.cropFrameRect || !detail.cropPixelRect) {
        detail?.onComplete?.({ ok: false, error: "缺少裁剪范围。" });
        return;
      }

      void runImageCrop({
        nodeId: detail.nodeId,
        sourceFrameSize: detail.sourceFrameSize,
        sourceNaturalSize: detail.sourceNaturalSize,
        cropFrameRect: detail.cropFrameRect,
        cropPixelRect: detail.cropPixelRect,
        aspectRatioPreset: detail.aspectRatioPreset ?? "custom",
      }).then(
        () => {
          setActiveCropNodeId((current) => (current === detail.nodeId ? null : current));
          detail.onComplete?.({ ok: true });
        },
        (error) => {
          detail.onComplete?.({ ok: false, error: error instanceof Error ? error.message : "裁剪失败" });
        }
      );
    };

    window.addEventListener(NODE_IMAGE_CROP_EXIT_EVENT, handleNodeImageCropExit as EventListener);
    window.addEventListener(NODE_IMAGE_CROP_SUBMIT_EVENT, handleNodeImageCropSubmit as EventListener);
    return () => {
      window.removeEventListener(NODE_IMAGE_CROP_EXIT_EVENT, handleNodeImageCropExit as EventListener);
      window.removeEventListener(NODE_IMAGE_CROP_SUBMIT_EVENT, handleNodeImageCropSubmit as EventListener);
    };
  }, [runImageCrop, setActiveCropNodeId]);
}
