import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { runAiReasonForWorkflow } from "../ai-runtime/ai-reason-client";
import {
  AGENT_OUTPUT_ID,
  buildAgentMessages,
  buildAgentOutputArtifact,
  buildAgentRunHistoryEntry,
  resolveAgentNodeInputs,
} from "./agent-node-runtime";
import { resolveModelImageUrl } from "./model-reference-image-helpers";
import { upsertNodeArtifact, updateNodeOutputArtifacts } from "./workflow-node-result-helpers";
import type { WorkflowAgentParams, WorkflowCanvasEdge, WorkflowCanvasNode } from "../workflow-types";

type UseWorkflowAgentNodeRunnerOptions = {
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  edgesRef: MutableRefObject<WorkflowCanvasEdge[]>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
  showNotice: (message: string) => void;
};

function createRunId(nodeId: string) {
  return `agent-run-${nodeId}-${Date.now()}`;
}

export function useWorkflowAgentNodeRunner({
  nodesRef,
  edgesRef,
  setNodes,
  normalizeWorkflowRunErrorMessage,
  showNotice,
}: UseWorkflowAgentNodeRunnerOptions) {
  const controllersRef = useRef(new Map<string, { controller: AbortController; runId: string }>());

  const cancelAgentNode = useCallback((nodeId: string) => {
    const active = controllersRef.current.get(nodeId);
    if (!active) return false;
    active.controller.abort();
    return true;
  }, []);

  const runAgentNode = useCallback(
    async (nodeId: string) => {
      const currentNode = nodesRef.current.find((node) => node.id === nodeId && node.data.kind === "agent");
      if (!currentNode) return;

      const existingRun = controllersRef.current.get(nodeId);
      if (existingRun) {
        showNotice("这个 Agent 正在运行，请等待完成或点击取消。");
        return;
      }

      const inputs = resolveAgentNodeInputs(currentNode, nodesRef.current, edgesRef.current);
      const messages = buildAgentMessages(inputs);
      if (messages.length === 0) {
        setNodes((current) =>
          current.map((node) =>
            node.id === nodeId
              ? {
                  ...node,
                  data: {
                    ...node.data,
                    status: "warning",
                    error: { message: "请先填写元提示词或用户需求。", code: "agent_empty_input", at: new Date().toISOString() },
                  },
                }
              : node
          )
        );
        showNotice("Agent 还没有可生成的输入。");
        return;
      }

      const params = currentNode.data.params as WorkflowAgentParams;
      const runId = createRunId(nodeId);
      const startedAt = new Date().toISOString();
      const controller = new AbortController();
      controllersRef.current.set(nodeId, { controller, runId });
      setNodes((current) =>
        current.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  status: "running",
                  runningStartedAt: startedAt,
                  canCancelGeneration: true,
                  error: undefined,
                },
              }
            : node
        )
      );

      try {
        const resolvedImageUrls = await Promise.all(inputs.imageUrls.map((url) => resolveModelImageUrl(url)));
        const resolvedMessages = buildAgentMessages({ ...inputs, imageUrls: resolvedImageUrls });
        const result = await runAiReasonForWorkflow({
          messages: resolvedMessages,
          model: params.model,
          providerId: params.providerId,
          signal: controller.signal,
        });
        if (controller.signal.aborted) throw new Error("agent_cancelled");
        const responseText = typeof result.payload.text === "string" ? result.payload.text.trim() : "";
        if (!result.ok || !responseText) {
          const payloadError = result.payload.error;
          const errorMessage =
            payloadError && typeof payloadError === "object" && "message" in payloadError && typeof payloadError.message === "string"
              ? payloadError.message
              : typeof result.payload.errorMessage === "string"
                ? result.payload.errorMessage
                : "LLM 没有返回可用文本。";
          throw new Error(errorMessage);
        }

        const completedAt = new Date().toISOString();
        const artifact = buildAgentOutputArtifact(currentNode, responseText, completedAt);
        setNodes((current) =>
          current.map((node) => {
            if (node.id !== nodeId || node.data.kind !== "agent") return node;
            const nextArtifacts = upsertNodeArtifact(node.data.artifacts, artifact);
            return {
              ...node,
              data: {
                ...node.data,
                status: "success",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                error: undefined,
                params: { ...(node.data.params as WorkflowAgentParams), outputText: responseText },
                artifacts: nextArtifacts,
                outputs: updateNodeOutputArtifacts(node.data.outputs, AGENT_OUTPUT_ID, [artifact.id]),
                history: [
                  ...node.data.history.filter((entry) => entry.id !== runId),
                  buildAgentRunHistoryEntry({
                    runId,
                    status: "success",
                    startedAt,
                    completedAt,
                    inputArtifactIds: inputs.inputArtifactIds,
                    outputArtifactIds: [artifact.id],
                  }),
                ].slice(-10),
              },
            };
          })
        );
        showNotice("Agent 已生成新的文本结果。");
      } catch (error) {
        const cancelled = controller.signal.aborted;
        const completedAt = new Date().toISOString();
        const message = cancelled ? "Agent 运行已取消。" : normalizeWorkflowRunErrorMessage(error, "Agent 运行失败");
        setNodes((current) =>
          current.map((node) =>
            node.id === nodeId
              ? {
                  ...node,
                  data: {
                    ...node.data,
                    status: cancelled ? "cancelled" : "error",
                    runningStartedAt: undefined,
                    canCancelGeneration: false,
                    error: { message, code: cancelled ? "agent_cancelled" : "agent_run_failed", at: completedAt },
                    history: [
                      ...node.data.history.filter((entry) => entry.id !== runId),
                      buildAgentRunHistoryEntry({
                        runId,
                        status: cancelled ? "cancelled" : "error",
                        startedAt,
                        completedAt,
                        inputArtifactIds: inputs.inputArtifactIds,
                        outputArtifactIds: [],
                        message,
                      }),
                    ].slice(-10),
                  },
                }
              : node
          )
        );
        showNotice(message);
        if (!cancelled) throw error;
      } finally {
        if (controllersRef.current.get(nodeId)?.runId === runId) controllersRef.current.delete(nodeId);
      }
    }, [edgesRef, nodesRef, normalizeWorkflowRunErrorMessage, setNodes, showNotice]
  );

  return { runAgentNode, cancelAgentNode };
}
