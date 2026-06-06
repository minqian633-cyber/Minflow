import type { WorkflowArtifact, WorkflowCanvasNode, WorkflowTextParams } from "../workflow-types";
import {
  updateNodeOutputArtifacts,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
} from "./workflow-node-result-helpers";

export function buildVisualReverseWarningNode(node: WorkflowCanvasNode): WorkflowCanvasNode {
  if (node.data.kind !== "text") return node;
  return {
    ...node,
    data: {
      ...node.data,
      status: "warning",
    },
  };
}

export function buildVisualReverseRunningNode(
  node: WorkflowCanvasNode,
  input: {
    inputArtifactIds: string[];
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  if (node.data.kind !== "text") return node;
  return {
    ...node,
    data: {
      ...node.data,
      status: "running",
      runningStartedAt: input.startedAt,
      params: {
        ...(node.data.params as WorkflowTextParams),
        prompt: "",
        mode: "reverse-prompt",
      },
      history: upsertNodeHistoryEntry(node.data.history ?? [], {
        id: input.runId,
        status: "running",
        startedAt: input.startedAt,
        inputArtifactIds: input.inputArtifactIds,
        outputArtifactIds: [],
        message: "视觉反推中",
      }),
      error: undefined,
    },
  };
}

export function buildVisualReverseTextArtifact(input: {
  completedAt: string;
  node: WorkflowCanvasNode;
}): WorkflowArtifact {
  return {
    id: `artifact-${input.node.id}-text-current`,
    kind: "text",
    label: input.node.data.title,
    createdAt: input.completedAt,
    sourceNodeId: input.node.id,
    sourceOutputId: "text",
  };
}

export function buildVisualReverseSuccessNode(
  node: WorkflowCanvasNode,
  input: {
    completedAt: string;
    content: string;
    inputArtifactIds: string[];
    runId: string;
    startedAt: string;
    textArtifact: WorkflowArtifact;
  }
): WorkflowCanvasNode {
  if (node.data.kind !== "text") return node;
  return {
    ...node,
    data: {
      ...node.data,
      status: "success",
      params: {
        ...(node.data.params as WorkflowTextParams),
        prompt: input.content,
        mode: "reverse-prompt",
      },
      artifacts: upsertNodeArtifact(node.data.artifacts ?? [], input.textArtifact),
      history: upsertNodeHistoryEntry(node.data.history ?? [], {
        id: input.runId,
        status: "success",
        startedAt: input.startedAt,
        completedAt: input.completedAt,
        inputArtifactIds: input.inputArtifactIds,
        outputArtifactIds: [input.textArtifact.id],
        message: "视觉反推完成",
      }),
      outputs: updateNodeOutputArtifacts(node.data.outputs, "text", [input.textArtifact.id]),
      runningStartedAt: undefined,
      canCancelGeneration: false,
      error: undefined,
    },
  };
}

export function buildVisualReverseFailureNode(
  node: WorkflowCanvasNode,
  input: {
    completedAt: string;
    inputArtifactIds: string[];
    message: string;
    originalPrompt: string;
    runId: string;
    startedAt: string;
  }
): WorkflowCanvasNode {
  if (node.data.kind !== "text") return node;
  return {
    ...node,
    data: {
      ...node.data,
      status: "error",
      params: {
        ...(node.data.params as WorkflowTextParams),
        prompt: input.originalPrompt,
        mode: "reverse-prompt",
      },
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
        code: "visual_reverse_failed",
        at: input.completedAt,
      },
      runningStartedAt: undefined,
      canCancelGeneration: false,
    },
  };
}
