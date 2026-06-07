import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { AgentToolExecutionResult } from "../agent/agent-types";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowTextParams } from "../workflow-types";
import { DEFAULT_VISUAL_REVERSE_PROMPT, collectVisualReverseImageInputs } from "./visual-reverse-helpers";
import {
  buildVisualReverseFailureNode,
  buildVisualReverseRunningNode,
  buildVisualReverseSuccessNode,
  buildVisualReverseTextArtifact,
  buildVisualReverseWarningNode,
} from "./visual-reverse-payload-helpers";

type VisualReverseRunOptions = {
  nodes?: WorkflowCanvasNode[];
  edges?: WorkflowCanvasEdge[];
};

type UseVisualReverseRunnerOptions = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  showNotice: (message: string) => void;
  getReasoningModelId: (model: string) => string;
  getReasoningModelConfigId: (model: string) => string | undefined;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
  resolveModelImageUrl: (url: string) => Promise<string>;
};

export function useVisualReverseRunner({
  nodes,
  edges,
  setNodes,
  showNotice,
  getReasoningModelId,
  getReasoningModelConfigId,
  normalizeWorkflowRunErrorMessage,
  resolveModelImageUrl,
}: UseVisualReverseRunnerOptions) {
  const runVisualReverse = useCallback(
    async (node: WorkflowCanvasNode, options?: VisualReverseRunOptions): Promise<AgentToolExecutionResult | void> => {
      if (node.data.kind !== "text") return;

      const contextNodes = options?.nodes ?? nodes;
      const contextEdges = options?.edges ?? edges;
      const visualReverseInputs = collectVisualReverseImageInputs({
        targetNode: node,
        nodes: contextNodes,
        edges: contextEdges,
      });
      if (!visualReverseInputs) return;

      const { runTargetNode, resolvedImageUrls, inputArtifactIds } = visualReverseInputs;
      const textParams = runTargetNode.data.params as WorkflowTextParams;
      const rawPrompt = textParams.prompt.trim();
      const originalPrompt = rawPrompt === DEFAULT_VISUAL_REVERSE_PROMPT ? "" : rawPrompt;
      const instruction = originalPrompt || DEFAULT_VISUAL_REVERSE_PROMPT;
      const runId = `run-${runTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();

      if (resolvedImageUrls.length === 0) {
        const message = "视觉反推需要先接入带图片的上游节点。";
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id ? buildVisualReverseWarningNode(currentNode) : currentNode
          )
        );
        showNotice(message);
        throw new Error(message);
      }

      setNodes((current) =>
        current.map((currentNode) =>
          currentNode.id === runTargetNode.id && currentNode.data.kind === "text"
            ? buildVisualReverseRunningNode(currentNode, { inputArtifactIds, runId, startedAt })
            : currentNode
        )
      );
      showNotice("视觉反推中，正在调用推理模型。");

      try {
        const modelImageUrls = await Promise.all(resolvedImageUrls.map((url) => resolveModelImageUrl(url)));
        const response = await fetch("/api/ai/reason", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            prompt: instruction,
            imageUrls: modelImageUrls,
            model: textParams.providerId ? textParams.model : getReasoningModelId(textParams.model),
            providerId: textParams.providerId,
            modelConfigId: textParams.providerId ? undefined : getReasoningModelConfigId(textParams.model),
            agentToolCall: true,
            mock: process.env.NEXT_PUBLIC_MINFLOW_WORKFLOW_AGENT_MOCK_AI === "true",
          }),
        });
        const payload = (await response.json()) as {
          content?: unknown;
          text?: unknown;
          error?: unknown;
          errorMessage?: unknown;
        };
        if (typeof payload.errorMessage === "string") {
          payload.error = `[run_visual_reverse] ${payload.errorMessage}`;
        }
        if (typeof payload.text === "string" && typeof payload.content !== "string") {
          payload.content = payload.text;
        }

        if (!response.ok) {
          throw new Error(typeof payload.error === "string" ? payload.error : "视觉反推失败");
        }

        const content = typeof payload.content === "string" ? payload.content.trim() : "";
        if (!content) {
          throw new Error("视觉反推没有返回可用内容。");
        }

        const completedAt = new Date().toISOString();
        const textArtifact = buildVisualReverseTextArtifact({ completedAt, node: runTargetNode });

        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "text"
              ? buildVisualReverseSuccessNode(currentNode, {
                  completedAt,
                  content,
                  inputArtifactIds,
                  runId,
                  startedAt,
                  textArtifact,
                })
              : currentNode
          )
        );
        showNotice("视觉反推完成。");
        return {
          nodeId: runTargetNode.id,
          status: "success" as const,
          prompt: content,
          artifactIds: [textArtifact.id],
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "视觉反推失败，请稍后再试。");
        const completedAt = new Date().toISOString();
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "text"
              ? buildVisualReverseFailureNode(currentNode, {
                  completedAt,
                  inputArtifactIds,
                  message,
                  originalPrompt,
                  runId,
                  startedAt,
                })
              : currentNode
          )
        );
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      edges,
      getReasoningModelConfigId,
      getReasoningModelId,
      nodes,
      normalizeWorkflowRunErrorMessage,
      resolveModelImageUrl,
      setNodes,
      showNotice,
    ]
  );

  return { runVisualReverse };
}
