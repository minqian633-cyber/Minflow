import { createWorkflowNode } from "../workflow-data";
import {
  DETAIL_PAGE_MAX_SCREEN_COUNT,
  DETAIL_PAGE_SCREEN_WORKFLOW_ROLE,
  DETAIL_PAGE_STITCH_WORKFLOW_ROLE,
} from "../workflow-detail-page-template";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";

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
