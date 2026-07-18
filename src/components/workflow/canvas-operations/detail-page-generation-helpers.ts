import { resolveAgentUsableImage } from "@/lib/workflow-agent/agent-node-adapters";
import { createWorkflowNode } from "../workflow-data";
import {
  DETAIL_PAGE_MAX_SCREEN_COUNT,
  DETAIL_PAGE_SCREEN_WORKFLOW_ROLE,
  DETAIL_PAGE_STITCH_WORKFLOW_ROLE,
} from "../workflow-detail-page-template";
import type { WorkflowCanvasEdge, WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";

export type DetailPageScreenConfig = {
  screenIndex: number;
  screenTitle: string;
  screenGoal: string;
  imageCount: number;
  aspectRatio: string;
  resolution: WorkflowImageParams["resolution"];
  sellingPoints: string;
  designStyle: string;
  analysisSummary: string;
  productNodeIds: string[];
  productImageUrls: string[];
  posterNodeId?: string;
};

function getWorkflowRole(node: WorkflowCanvasNode) {
  return typeof node.data.workflowRole === "string" ? node.data.workflowRole : "";
}

export function isDetailPageScreenNode(node: WorkflowCanvasNode) {
  return node.data.kind === "image" && getWorkflowRole(node) === DETAIL_PAGE_SCREEN_WORKFLOW_ROLE;
}

export function isDetailPageStitchNode(node: WorkflowCanvasNode) {
  return node.data.kind === "image" && getWorkflowRole(node) === DETAIL_PAGE_STITCH_WORKFLOW_ROLE;
}

export function getDetailPageImageUrlFromCanvasNode(node: WorkflowCanvasNode | undefined) {
  if (!node || node.data.kind !== "image") return "";
  const resolvedImageUrl = resolveAgentUsableImage(node)?.imageUrl;
  if (resolvedImageUrl) return resolvedImageUrl;

  const imageParams = node.data.params as Partial<WorkflowImageParams>;
  const sourceImageUrl = typeof imageParams.sourceImageUrl === "string" ? imageParams.sourceImageUrl.trim() : "";
  if (sourceImageUrl.startsWith("asset://localhost/")) return sourceImageUrl;

  const sourceArtifact = (node.data.artifacts ?? []).find(
    (artifact) =>
      artifact.kind === "image" &&
      typeof artifact.url === "string" &&
      artifact.url.trim().startsWith("asset://localhost/") &&
      (!imageParams.sourceImageArtifactId || artifact.id === imageParams.sourceImageArtifactId)
  );
  return sourceArtifact?.url?.trim() ?? "";
}

export function readDetailPageScreenConfig(node: WorkflowCanvasNode): DetailPageScreenConfig | null {
  if (!isDetailPageScreenNode(node) || !node.data.detailPageScreen || typeof node.data.detailPageScreen !== "object") {
    return null;
  }

  const raw = node.data.detailPageScreen as Record<string, unknown>;
  const screenIndex = Number(raw.screenIndex);
  const imageCount = Number(raw.imageCount);
  const productNodeIds = Array.isArray(raw.productNodeIds)
    ? raw.productNodeIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  const productImageUrls = Array.isArray(raw.productImageUrls)
    ? raw.productImageUrls.filter((url): url is string => typeof url === "string" && url.trim().length > 0)
    : [];

  if (!Number.isFinite(screenIndex) || screenIndex < 1) return null;

  return {
    screenIndex: Math.floor(screenIndex),
    screenTitle: typeof raw.screenTitle === "string" ? raw.screenTitle : "",
    screenGoal: typeof raw.screenGoal === "string" ? raw.screenGoal : "",
    imageCount: Number.isFinite(imageCount) ? Math.max(1, Math.min(DETAIL_PAGE_MAX_SCREEN_COUNT, Math.floor(imageCount))) : 4,
    aspectRatio: typeof raw.aspectRatio === "string" && raw.aspectRatio.trim() ? raw.aspectRatio.trim() : "9:16",
    resolution:
      raw.resolution === "2k" || raw.resolution === "4k" || raw.resolution === "1k"
        ? raw.resolution
        : "1k",
    sellingPoints: typeof raw.sellingPoints === "string" ? raw.sellingPoints : "",
    designStyle: typeof raw.designStyle === "string" ? raw.designStyle : "",
    analysisSummary: typeof raw.analysisSummary === "string" ? raw.analysisSummary : "",
    productNodeIds,
    productImageUrls,
    posterNodeId: typeof raw.posterNodeId === "string" && raw.posterNodeId.trim() ? raw.posterNodeId.trim() : undefined,
  };
}

type DetailPageImageUrlResolver = (node: WorkflowCanvasNode | undefined) => string;

export function collectDetailPageScreenImageInputs(input: {
  config: DetailPageScreenConfig;
  getImageUrl: DetailPageImageUrlResolver;
  nodeById: ReadonlyMap<string, WorkflowCanvasNode>;
}): {
  inputArtifactIds: string[];
  referenceImages: string[];
} {
  const productImageUrls = input.config.productNodeIds
    .map((nodeId) => input.getImageUrl(input.nodeById.get(nodeId)))
    .filter((url): url is string => Boolean(url));
  const referenceImages = Array.from(new Set([...productImageUrls, ...input.config.productImageUrls]));
  const posterImageUrl =
    input.config.screenIndex > 1 && input.config.posterNodeId
      ? input.getImageUrl(input.nodeById.get(input.config.posterNodeId))
      : "";
  if (posterImageUrl) referenceImages.push(posterImageUrl);

  return {
    inputArtifactIds: input.config.productNodeIds,
    referenceImages,
  };
}

export function collectDetailPageStitchImageInputs(input: {
  edges: WorkflowCanvasEdge[];
  getImageUrl: DetailPageImageUrlResolver;
  nodeById: ReadonlyMap<string, WorkflowCanvasNode>;
  targetNodeId: string;
}): {
  inputArtifactIds: string[];
  upstreamImageUrls: string[];
} {
  const upstreamEdges = input.edges
    .map((edge, index) => ({ edge, index }))
    .filter(({ edge }) => edge.target === input.targetNodeId)
    .sort((left, right) => {
      const leftNode = input.nodeById.get(left.edge.source);
      const rightNode = input.nodeById.get(right.edge.source);
      const topDelta = (leftNode?.position.y ?? 0) - (rightNode?.position.y ?? 0);
      if (Math.abs(topDelta) > 1) return topDelta;

      const leftDelta = (leftNode?.position.x ?? 0) - (rightNode?.position.x ?? 0);
      if (Math.abs(leftDelta) > 1) return leftDelta;

      return left.index - right.index;
    })
    .map(({ edge }) => edge);
  const upstreamImageUrls = upstreamEdges
    .map((edge) => input.getImageUrl(input.nodeById.get(edge.source)))
    .filter((url): url is string => Boolean(url));
  const inputArtifactIds = upstreamEdges.map((edge) => edge.source);

  return {
    inputArtifactIds,
    upstreamImageUrls,
  };
}

export function createLongImageStitchCanvasNode(position: { x: number; y: number }, index: number): WorkflowCanvasNode {
  const node = createWorkflowNode("image", position, index);
  const params = node.data.params as WorkflowImageParams;

  return {
    ...node,
    data: {
      ...node.data,
      title: "详情页长图拼接节点",
      eyebrow: "长图拼接",
      workflowRole: DETAIL_PAGE_STITCH_WORKFLOW_ROLE,
      status: "ready",
      params: {
        ...params,
        prompt: "接收上游多个图片节点输出，按连线顺序从上到下自动拼接成长图。请先把需要拼接的图片节点连到这里，再运行该节点。",
        model: "local-stitch",
        aspectRatio: "9:16",
        quality: "high",
        resolution: "1k",
        displayImageWidth: 260,
        displayImageHeight: 520,
      },
    },
  };
}
