import { useCallback, type Dispatch, type SetStateAction } from "react";
import type { AgentToolExecutionResult } from "../agent/agent-types";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import {
  collectDetailPageScreenImageInputs,
  collectDetailPageStitchImageInputs,
  isDetailPageStitchNode,
  readDetailPageScreenConfig,
} from "./detail-page-generation-helpers";
import {
  buildDetailPageScreenFailureNode,
  buildDetailPageScreenRunningNode,
  buildDetailPageStitchFailureNode,
  buildDetailPageStitchRunningNode,
} from "./detail-page-result-payload-helpers";
import type { GeneratedImageResultCommitInput } from "./use-generated-image-result-commit";

type CommitGeneratedImageResult = (input: GeneratedImageResultCommitInput) => Promise<{
  artifactId: string;
  displayUrl: string;
  width?: number;
  height?: number;
}>;

type DetailPageScreenGenerationOptions = {
  nodes?: WorkflowCanvasNode[];
};

type LongImageStitchOptions = {
  nodes?: WorkflowCanvasNode[];
  edges?: WorkflowCanvasEdge[];
};

type UseDetailPageGenerationRunnerOptions = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  showNotice: (message: string) => void;
  commitGeneratedImageResult: CommitGeneratedImageResult;
  getImageUrlFromCanvasNode: (node: WorkflowCanvasNode | undefined) => string;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
  resolveModelImageUrl: (url: string) => Promise<string>;
};

export function useDetailPageGenerationRunner({
  nodes,
  edges,
  setNodes,
  showNotice,
  commitGeneratedImageResult,
  getImageUrlFromCanvasNode,
  normalizeWorkflowRunErrorMessage,
  resolveModelImageUrl,
}: UseDetailPageGenerationRunnerOptions) {
  const runDetailPageScreenGeneration = useCallback(
    async (
      node: WorkflowCanvasNode,
      options?: DetailPageScreenGenerationOptions
    ): Promise<AgentToolExecutionResult | void> => {
      const contextNodes = options?.nodes ?? nodes;
      const runTargetNode = contextNodes.find((currentNode) => currentNode.id === node.id) ?? node;
      const detailConfig = readDetailPageScreenConfig(runTargetNode);
      if (!detailConfig || runTargetNode.data.kind !== "image") return;

      const imageParams = runTargetNode.data.params as WorkflowImageParams;
      const runId = `run-${runTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const nodeById = new globalThis.Map(contextNodes.map((currentNode) => [currentNode.id, currentNode]));
      const { referenceImages, inputArtifactIds } = collectDetailPageScreenImageInputs({
        config: detailConfig,
        nodeById,
        getImageUrl: getImageUrlFromCanvasNode,
      });

      if (referenceImages.length === 0) {
        const message = "通用一键详情页需要先引用至少一张产品白底图。";
        showNotice(message);
        throw new Error(message);
      }

      setNodes((current) =>
        current.map((currentNode) =>
          currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
            ? buildDetailPageScreenRunningNode(currentNode, {
                runId,
                startedAt,
                inputArtifactIds,
              })
            : currentNode
        )
      );
      showNotice(`正在生成详情页第 ${detailConfig.screenIndex} 屏。`);

      try {
        const modelImageUrls = await Promise.all(referenceImages.map((url) => resolveModelImageUrl(url)));
        const screenCopy = [
          detailConfig.screenGoal,
          detailConfig.sellingPoints ? `商品卖点：${detailConfig.sellingPoints}` : "",
          detailConfig.designStyle ? `设计风格：${detailConfig.designStyle}` : "",
          detailConfig.analysisSummary ? `图片分析：${detailConfig.analysisSummary}` : "",
        ].filter(Boolean).join("\n");
        const response = await fetch("/api/generate-screen", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            screenIndex: detailConfig.screenIndex,
            productName: "当前商品",
            referenceImages: modelImageUrls,
            aspectRatio: detailConfig.aspectRatio,
            resolution: detailConfig.resolution.toUpperCase(),
            imageCount: detailConfig.imageCount,
            language: "中文",
            productDesc: detailConfig.sellingPoints,
            designReq: detailConfig.designStyle,
            screenTitle: detailConfig.screenTitle,
            screenCopy,
          }),
        });
        const payload = (await response.json()) as { success?: unknown; dataUrl?: unknown; url?: unknown; error?: unknown };
        if (!response.ok || payload.success === false) {
          throw new Error(typeof payload.error === "string" ? payload.error : "详情页单屏生成失败");
        }

        const generatedImageUrl =
          typeof payload.dataUrl === "string" && payload.dataUrl.trim()
            ? payload.dataUrl.trim()
            : typeof payload.url === "string" && payload.url.trim()
              ? payload.url.trim()
              : "";
        if (!generatedImageUrl) {
          throw new Error("详情页单屏生成没有返回图片。");
        }

        const imageName = `detail-screen-${detailConfig.screenIndex}-${Date.now()}.png`;
        const result = await commitGeneratedImageResult({
          node: runTargetNode,
          runId,
          startedAt,
          inputArtifactIds,
          imageUrl: generatedImageUrl,
          imageName,
          sourcePrompt: screenCopy || imageParams.prompt,
          sourceModelName: imageParams.model,
          historyMessage: "详情页单屏生成完成",
        });
        showNotice(`详情页第 ${detailConfig.screenIndex} 屏生成完成。`);

        return {
          nodeId: runTargetNode.id,
          status: "success",
          prompt: screenCopy || imageParams.prompt,
          artifactIds: [result.artifactId],
          generatedImageUrl: result.displayUrl,
          generatedCount: 1,
          historyId: runId,
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "详情页单屏生成失败");
        const completedAt = new Date().toISOString();
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
              ? buildDetailPageScreenFailureNode(currentNode, {
                  runId,
                  startedAt,
                  completedAt,
                  inputArtifactIds,
                  message,
                })
              : currentNode
          )
        );
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      commitGeneratedImageResult,
      getImageUrlFromCanvasNode,
      nodes,
      normalizeWorkflowRunErrorMessage,
      resolveModelImageUrl,
      setNodes,
      showNotice,
    ]
  );

  const runLongImageStitch = useCallback(
    async (
      node: WorkflowCanvasNode,
      options?: LongImageStitchOptions
    ): Promise<AgentToolExecutionResult | void> => {
      if (!isDetailPageStitchNode(node) || node.data.kind !== "image") return;

      const contextNodes = options?.nodes ?? nodes;
      const contextEdges = options?.edges ?? edges;
      const runTargetNode = contextNodes.find((currentNode) => currentNode.id === node.id) ?? node;
      const runId = `run-${runTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();
      const nodeById = new globalThis.Map(contextNodes.map((currentNode) => [currentNode.id, currentNode]));
      const { upstreamImageUrls, inputArtifactIds } = collectDetailPageStitchImageInputs({
        edges: contextEdges,
        nodeById,
        targetNodeId: runTargetNode.id,
        getImageUrl: getImageUrlFromCanvasNode,
      });

      if (upstreamImageUrls.length === 0) {
        const message = "没有找到可拼接的上游详情页图片。请先生成上游图片节点。";
        showNotice(message);
        throw new Error(message);
      }

      setNodes((current) =>
        current.map((currentNode) =>
          currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
            ? buildDetailPageStitchRunningNode(currentNode, {
                runId,
                startedAt,
                inputArtifactIds,
              })
            : currentNode
        )
      );
      showNotice("正在拼接详情页长图。");

      try {
        const modelImageUrls = await Promise.all(upstreamImageUrls.map((url) => resolveModelImageUrl(url)));
        const response = await fetch("/api/workflow/long-image-stitch", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            imageUrls: modelImageUrls,
          }),
        });
        const payload = (await response.json()) as { ok?: unknown; url?: unknown; error?: unknown };
        if (!response.ok || payload.ok === false) {
          throw new Error(typeof payload.error === "string" ? payload.error : "详情页长图拼接失败");
        }

        const stitchedImageUrl = typeof payload.url === "string" && payload.url.trim() ? payload.url.trim() : "";
        if (!stitchedImageUrl) {
          throw new Error("详情页长图拼接没有返回图片。");
        }

        const result = await commitGeneratedImageResult({
          node: runTargetNode,
          runId,
          startedAt,
          inputArtifactIds,
          imageUrl: stitchedImageUrl,
          imageName: `detail-long-page-${Date.now()}.jpg`,
          sourcePrompt: "详情页长图拼接",
          sourceModelName: "local-stitch",
          historyMessage: "详情页长图拼接完成",
        });
        showNotice("详情页长图拼接完成。");

        return {
          nodeId: runTargetNode.id,
          status: "success",
          artifactIds: [result.artifactId],
          generatedImageUrl: result.displayUrl,
          generatedCount: 1,
          historyId: runId,
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "详情页长图拼接失败");
        const completedAt = new Date().toISOString();
        setNodes((current) =>
          current.map((currentNode) =>
            currentNode.id === runTargetNode.id && currentNode.data.kind === "image"
              ? buildDetailPageStitchFailureNode(currentNode, {
                  runId,
                  startedAt,
                  completedAt,
                  inputArtifactIds,
                  message,
                })
              : currentNode
          )
        );
        showNotice(message);
        throw error instanceof Error ? error : new Error(message);
      }
    },
    [
      commitGeneratedImageResult,
      edges,
      getImageUrlFromCanvasNode,
      nodes,
      normalizeWorkflowRunErrorMessage,
      resolveModelImageUrl,
      setNodes,
      showNotice,
    ]
  );

  return { runDetailPageScreenGeneration, runLongImageStitch };
}
