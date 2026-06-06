import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";

export function buildCancelledGenerationError() {
  const error = new Error("IMAGE_GENERATION_CANCELLED");
  error.name = "AbortError";
  return error;
}

export function isCancelledGenerationError(error: unknown) {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && (error.name === "AbortError" || error.message === "IMAGE_GENERATION_CANCELLED"))
  );
}

export function normalizeWorkflowRunErrorMessage(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;

  if (/^aborted$/i.test(message.trim()) || /socket hang up|ECONNRESET|UND_ERR_ABORTED/i.test(message)) {
    return `${fallback}：模型服务连接中断，上游可能已经开始处理但没有返回结果。请稍后查看 API 后台，或重新生成。`;
  }

  if (/fetch failed|failed to fetch|networkerror/i.test(message)) {
    return `${fallback}：无法连接模型服务，请检查 API 地址、网络或模型服务状态。`;
  }

  return message;
}

export function getImageNodeRestingStatus(node: WorkflowCanvasNode): WorkflowCanvasNode["data"]["status"] {
  if (node.data.kind !== "image") return node.data.status;

  const params = node.data.params as WorkflowImageParams;
  if (params.sourceImageUrl) return "success";
  if (String(params.prompt ?? "").trim() || (node.data.references?.length ?? 0) > 0) return "ready";
  return "idle";
}

export function clearInterruptedImageGeneration(node: WorkflowCanvasNode, message: string): WorkflowCanvasNode {
  if (
    node.data.kind !== "image" ||
    (node.data.status !== "running" && !node.data.runningStartedAt && !node.data.canCancelGeneration)
  ) {
    return node;
  }

  return {
    ...node,
    data: {
      ...node.data,
      status: getImageNodeRestingStatus(node),
      runningStartedAt: undefined,
      canCancelGeneration: false,
      error: {
        message,
        code: "image_generation_interrupted",
        at: new Date().toISOString(),
      },
    },
  };
}
