import {
  buildAgentNodeDescriptors,
  getAgentNodeDescriptor,
  getAgentNodePrompt,
  hasAgentNodeResult,
  normalizeAgentNodeKind,
  resolveAgentUsableImage,
  type AgentNodeKind,
} from "./agent-node-adapters";
import {
  buildWorkflowAgentSuggestedActions,
  type WorkflowAgentSuggestedAction,
} from "./agent-suggested-actions";
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowRunStatus,
} from "@/components/workflow/workflow-types";

const MAX_SUGGESTED_ACTIONS = 5;

export type WorkflowAgentCanvasIssueCode =
  | "image_missing_result"
  | "image_failed"
  | "text_prompt_empty"
  | "reference_pending"
  | "selection_not_ready_for_image_variants"
  | "isolated_node";

export type WorkflowAgentCanvasIssue = {
  id: string;
  code: WorkflowAgentCanvasIssueCode;
  severity: "warning" | "error";
  title: string;
  description: string;
  nodeId?: string;
};

export type WorkflowAgentCanvasSuggestedAction = WorkflowAgentSuggestedAction;

export type WorkflowAgentCanvasSelectedContext = {
  selectionKind: "none" | "single" | "multiple";
  selectedNodeId?: string;
  selectedNodeKind?: AgentNodeKind;
  selectedNodeTitle?: string;
  selectedNodeStatus?: WorkflowRunStatus;
  hasPrompt: boolean;
  hasUsableImage: boolean;
  canRunImageVariation: boolean;
  canRunImageGeneration: boolean;
};

export type WorkflowAgentCanvasAnalysis = {
  summary: string;
  nodeStats: {
    total: number;
    text: number;
    image: number;
    withResult: number;
    withoutResult: number;
    failed: number;
    running: number;
  };
  selectedContext: WorkflowAgentCanvasSelectedContext;
  issues: WorkflowAgentCanvasIssue[];
  suggestedActions: WorkflowAgentCanvasSuggestedAction[];
};

type AnalyzeWorkflowAgentCanvasArgs = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  focusedNodeId: string | null;
  workflowName?: string;
};

type ResolvedUsableImage = {
  source: "history" | "artifact" | "output" | "node" | "param_url" | "param_artifact";
  imageUrl?: string;
  artifactId?: string;
};

function getNodePrompt(node: WorkflowCanvasNode) {
  return getAgentNodePrompt(node);
}

function resolveUsableImage(node: WorkflowCanvasNode): ResolvedUsableImage | undefined {
  return resolveAgentUsableImage(node);
}

function hasNodeResult(node: WorkflowCanvasNode) {
  return hasAgentNodeResult(node);
}

function hasNodeHistory(node: WorkflowCanvasNode) {
  return (node.data.history ?? []).length > 0;
}

function isNodeConnected(
  node: WorkflowCanvasNode,
  incidentEdgeNodeIds: Set<string>,
  referencedSourceIds: Set<string>
) {
  return incidentEdgeNodeIds.has(node.id) || referencedSourceIds.has(node.id) || (node.data.references?.length ?? 0) > 0;
}

function buildSelectedContext(args: {
  nodes: WorkflowCanvasNode[];
  selectedNodeIds: string[];
  focusedNodeId: string | null;
}): WorkflowAgentCanvasSelectedContext {
  const selectedNodes = args.nodes.filter((node) => args.selectedNodeIds.includes(node.id));

  if (selectedNodes.length === 0) {
    return {
      selectionKind: "none",
      hasPrompt: false,
      hasUsableImage: false,
      canRunImageVariation: false,
      canRunImageGeneration: false,
    };
  }

  const primaryNode =
    selectedNodes.find((node) => node.id === args.focusedNodeId) ??
    selectedNodes[0];
  const primaryKind = normalizeAgentNodeKind(primaryNode.data.kind);
  const hasPrompt = getNodePrompt(primaryNode).length > 0;
  const usableImage = resolveUsableImage(primaryNode);

  return {
    selectionKind: selectedNodes.length > 1 ? "multiple" : "single",
    selectedNodeId: primaryNode.id,
    selectedNodeKind: primaryKind,
    selectedNodeTitle: primaryNode.data.title,
    selectedNodeStatus: primaryNode.data.status,
    hasPrompt,
    hasUsableImage: Boolean(usableImage),
    canRunImageVariation: primaryKind === "image" && Boolean(usableImage),
    canRunImageGeneration: primaryKind === "image" && hasPrompt,
  };
}

function createIssue(
  issue: Omit<WorkflowAgentCanvasIssue, "id">
): WorkflowAgentCanvasIssue {
  return {
    ...issue,
    id: `${issue.code}:${issue.nodeId ?? issue.title}`,
  };
}

function buildSummary(args: {
  workflowName?: string;
  nodeStats: WorkflowAgentCanvasAnalysis["nodeStats"];
  selectedContext: WorkflowAgentCanvasSelectedContext;
  issues: WorkflowAgentCanvasIssue[];
}) {
  const name = args.workflowName?.trim() || "当前工作流";
  const { nodeStats, selectedContext, issues } = args;

  if (nodeStats.total === 0) {
    return `${name} 还是空画布，可以先从一个创作流程模板开始。`;
  }

  const parts = [
    `${name} 当前有 ${nodeStats.total} 个节点`,
    `text ${nodeStats.text} 个`,
    `image ${nodeStats.image} 个`,
    `已有结果 ${nodeStats.withResult} 个`,
  ];

  if (nodeStats.running > 0) {
    parts.push(`运行中 ${nodeStats.running} 个`);
  }

  if (nodeStats.failed > 0) {
    parts.push(`失败 ${nodeStats.failed} 个`);
  }

  let selectionSummary = "";
  if (selectedContext.selectionKind !== "none" && selectedContext.selectedNodeTitle) {
    if (selectedContext.selectedNodeKind === "text") {
      selectionSummary = selectedContext.hasPrompt
        ? `已选中 text 节点“${selectedContext.selectedNodeTitle}”，可以继续生成图片或优化 prompt。`
        : `已选中 text 节点“${selectedContext.selectedNodeTitle}”，建议先补充 prompt。`;
    } else if (selectedContext.selectedNodeKind === "image") {
      selectionSummary = selectedContext.hasUsableImage
        ? `已选中 image 节点“${selectedContext.selectedNodeTitle}”，已有可用图片结果，可以继续做反推或变体探索。`
        : `已选中 image 节点“${selectedContext.selectedNodeTitle}”，但还没有可用图片结果，建议先运行该节点。`;
    } else {
      selectionSummary = `已选中暂不支持的节点“${selectedContext.selectedNodeTitle}”，Agent 只会做安全解释，不会自动执行动作。`;
    }
  } else if (issues.length > 0) {
    selectionSummary = `当前有 ${issues.length} 个需要留意的问题。`;
  } else {
    selectionSummary = "当前没有选中节点，可以从整体流程继续往下推进。";
  }

  return `${parts.join("，")}。${selectionSummary}`;
}

export function analyzeWorkflowAgentCanvas(
  args: AnalyzeWorkflowAgentCanvasArgs
): WorkflowAgentCanvasAnalysis {
  const descriptors = buildAgentNodeDescriptors({
    nodes: args.nodes,
    edges: args.edges,
  });
  const nodeStats = {
    total: args.nodes.length,
    text: args.nodes.filter((node) => node.data.kind === "text").length,
    image: args.nodes.filter((node) => node.data.kind === "image").length,
    withResult: args.nodes.filter((node) => hasNodeResult(node)).length,
    withoutResult: args.nodes.filter((node) => !hasNodeResult(node)).length,
    failed: args.nodes.filter((node) => node.data.status === "error").length,
    running: args.nodes.filter((node) => node.data.status === "running").length,
  };

  const selectedContext = buildSelectedContext({
    nodes: args.nodes,
    selectedNodeIds: args.selectedNodeIds,
    focusedNodeId: args.focusedNodeId,
  });
  const selectedDescriptor = getAgentNodeDescriptor(
    descriptors,
    selectedContext.selectedNodeId ?? args.focusedNodeId
  );

  const incidentEdgeNodeIds = new Set<string>();
  for (const edge of args.edges) {
    incidentEdgeNodeIds.add(edge.source);
    incidentEdgeNodeIds.add(edge.target);
  }

  const referencedSourceIds = new Set<string>();
  for (const node of args.nodes) {
    for (const reference of node.data.references ?? []) {
      referencedSourceIds.add(reference.sourceNodeId);
    }
  }

  const issues: WorkflowAgentCanvasIssue[] = [];

  for (const node of args.nodes) {
    const prompt = getNodePrompt(node);
    const usableImage = resolveUsableImage(node);
    const hasReferences = (node.data.references?.length ?? 0) > 0;

    if (node.data.kind === "image" && !usableImage && node.data.status !== "running") {
      issues.push(
        createIssue({
          code: "image_missing_result",
          severity: "warning",
          nodeId: node.id,
          title: `${node.data.title} 还没有可用图片结果`,
          description: "这个 image 节点还没有可用于视觉反推或图生图的真实图片结果。",
        })
      );
    }

    if (node.data.kind === "image" && node.data.status === "error") {
      issues.push(
        createIssue({
          code: "image_failed",
          severity: "error",
          nodeId: node.id,
          title: `${node.data.title} 运行失败`,
          description: node.data.error?.message || "这个 image 节点最近一次运行失败，建议检查参数或重试。",
        })
      );
    }

    if (node.data.kind === "text" && !prompt) {
      issues.push(
        createIssue({
          code: "text_prompt_empty",
          severity: "warning",
          nodeId: node.id,
          title: `${node.data.title} 还没有 prompt`,
          description: "这个 text 节点目前还是空的，后续很难继续生成或串联流程。",
        })
      );
    }

    if (hasReferences && !hasNodeHistory(node) && node.data.status !== "running" && node.data.status !== "success") {
      issues.push(
        createIssue({
          code: "reference_pending",
          severity: "warning",
          nodeId: node.id,
          title: `${node.data.title} 已接入引用但还没运行`,
          description: "这个节点已经依赖上游内容了，但还没有真正执行过。",
        })
      );
    }

    if (!isNodeConnected(node, incidentEdgeNodeIds, referencedSourceIds)) {
      issues.push(
        createIssue({
          code: "isolated_node",
          severity: "warning",
          nodeId: node.id,
          title: `${node.data.title} 是孤立节点`,
          description: "它目前没有 edge 或 reference 关系，可能还没接入工作流。",
        })
      );
    }
  }

  if (selectedContext.selectionKind !== "none" && !selectedContext.canRunImageVariation) {
    const title =
      selectedContext.selectedNodeKind === "image"
        ? "当前选中的 image 节点还不能直接做图生图"
        : "当前选中节点不满足图生图模板条件";
    const description =
      selectedContext.selectedNodeKind === "image"
        ? "请先让这个 image 节点产生真实图片结果，再做变体探索或视觉反推。"
        : "图生图模板需要先选中一个已有图片结果的 image 节点。";

    issues.push(
      createIssue({
        code: "selection_not_ready_for_image_variants",
        severity: "warning",
        nodeId: selectedContext.selectedNodeId,
        title,
        description,
      })
    );
  }

  const suggestedActions = buildWorkflowAgentSuggestedActions({
    nodeCount: nodeStats.total,
    failedNodeCount: nodeStats.failed,
    selectedDescriptor,
    maxActions: MAX_SUGGESTED_ACTIONS,
  });

  const summary = buildSummary({
    workflowName: args.workflowName,
    nodeStats,
    selectedContext,
    issues,
  });

  return {
    summary,
    nodeStats,
    selectedContext,
    issues,
    suggestedActions: suggestedActions.slice(0, MAX_SUGGESTED_ACTIONS),
  };
}
