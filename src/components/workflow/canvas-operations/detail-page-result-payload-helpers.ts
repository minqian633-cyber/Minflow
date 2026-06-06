import type { WorkflowCanvasNode } from "../workflow-types";
import { upsertNodeHistoryEntry } from "./workflow-node-result-helpers";

function buildDetailPageImageRunningNode(
  node: WorkflowCanvasNode,
  input: {
    inputArtifactIds: string[];
    message: string;
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  if (node.data.kind !== "image") return node;
  return {
    ...node,
    data: {
      ...node.data,
      status: "running",
      runningStartedAt: input.startedAt,
      canCancelGeneration: false,
      history: upsertNodeHistoryEntry(node.data.history ?? [], {
        id: input.runId,
        status: "running",
        startedAt: input.startedAt,
        inputArtifactIds: input.inputArtifactIds,
        outputArtifactIds: [],
        message: input.message,
      }),
      error: undefined,
    },
  };
}

function buildDetailPageImageFailureNode(
  node: WorkflowCanvasNode,
  input: {
    completedAt: string;
    errorCode: string;
    inputArtifactIds: string[];
    message: string;
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  if (node.data.kind !== "image") return node;
  return {
    ...node,
    data: {
      ...node.data,
      status: "error",
      runningStartedAt: undefined,
      canCancelGeneration: false,
      history: upsertNodeHistoryEntry(node.data.history ?? [], {
        id: input.runId,
        status: "error",
        startedAt: input.startedAt,
        completedAt: input.completedAt,
        inputArtifactIds: input.inputArtifactIds,
        outputArtifactIds: [],
        message: input.message,
      }),
      error: {
        message: input.message,
        code: input.errorCode,
        at: input.completedAt,
      },
    },
  };
}

export function buildDetailPageScreenRunningNode(
  node: WorkflowCanvasNode,
  input: {
    inputArtifactIds: string[];
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  return buildDetailPageImageRunningNode(node, {
    ...input,
    message: "详情页单屏生成中",
  });
}

export function buildDetailPageScreenFailureNode(
  node: WorkflowCanvasNode,
  input: {
    completedAt: string;
    inputArtifactIds: string[];
    message: string;
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  return buildDetailPageImageFailureNode(node, {
    ...input,
    errorCode: "detail_screen_generation_failed",
  });
}

export function buildDetailPageStitchRunningNode(
  node: WorkflowCanvasNode,
  input: {
    inputArtifactIds: string[];
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  return buildDetailPageImageRunningNode(node, {
    ...input,
    message: "详情页长图拼接中",
  });
}

export function buildDetailPageStitchFailureNode(
  node: WorkflowCanvasNode,
  input: {
    completedAt: string;
    inputArtifactIds: string[];
    message: string;
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  return buildDetailPageImageFailureNode(node, {
    ...input,
    errorCode: "detail_long_image_stitch_failed",
  });
}
