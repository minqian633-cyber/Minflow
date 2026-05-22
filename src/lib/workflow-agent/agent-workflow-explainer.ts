import type {
  WorkflowAgentCanvasAnalysis,
  WorkflowAgentCanvasIssue,
} from "./agent-context-analyzer";
import {
  buildAgentNodeDescriptors,
  getAgentNodeDescriptor,
  getAgentNodePrompt,
  hasAgentNodeResult,
  normalizeAgentNodeKind,
  resolveAgentUsableImage,
} from "./agent-node-adapters";
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
} from "@/components/workflow/workflow-types";

export type WorkflowExplanation = {
  title: string;
  summary: string;
  sections: Array<{
    title: string;
    content: string;
    nodeIds?: string[];
  }>;
  nextSteps: string[];
};

type BuildWorkflowExplanationArgs = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  focusedNodeId: string | null;
  workflowName?: string;
  analysis?: WorkflowAgentCanvasAnalysis | null;
};

type ResolvedUsableImage = {
  source: "history" | "artifact" | "output" | "node" | "param_url" | "param_artifact";
  imageUrl?: string;
  artifactId?: string;
};

const EXPLAIN_PATTERNS = [
  "解释当前工作流",
  "帮我看看这个画布在做什么",
  "这个画布在做什么",
  "这些节点之间是什么关系",
  "解释当前选中节点",
  "我下一步应该做什么",
  "分析当前工作流",
  "解释这个工作流",
];

const EXECUTION_HINTS = [
  "创建",
  "生成",
  "运行",
  "删除",
  "修改",
  "优化",
  "搭一个",
  "执行",
  "重试",
];

function normalizeMessage(message: string) {
  return message.toLowerCase().replace(/\s+/g, "");
}

export function isWorkflowExplainRequest(message: string) {
  const normalized = normalizeMessage(message);
  const matchedExplainPattern = EXPLAIN_PATTERNS.some((pattern) =>
    normalized.includes(normalizeMessage(pattern))
  );

  if (!matchedExplainPattern) {
    return false;
  }

  const hasExecutionHint = EXECUTION_HINTS.some((pattern) =>
    normalized.includes(normalizeMessage(pattern))
  );

  if (!hasExecutionHint) {
    return true;
  }

  return (
    normalized.includes("下一步") ||
    normalized.includes("关系") ||
    normalized.includes("做什么") ||
    normalized.includes("选中节点")
  );
}

function getNodePrompt(node: WorkflowCanvasNode) {
  return getAgentNodePrompt(node);
}

function resolveUsableImage(node: WorkflowCanvasNode): ResolvedUsableImage | undefined {
  return resolveAgentUsableImage(node);
}

function hasNodeResult(node: WorkflowCanvasNode) {
  return hasAgentNodeResult(node);
}

function formatNodeLabel(node: WorkflowCanvasNode) {
  return `「${node.data.title}」(${node.data.kind})`;
}

function formatNodeList(nodes: WorkflowCanvasNode[]) {
  return nodes.map((node) => formatNodeLabel(node)).join("、");
}

function buildOverviewSection(args: {
  workflowName?: string;
  nodes: WorkflowCanvasNode[];
  analysis?: WorkflowAgentCanvasAnalysis | null;
}) {
  const stats =
    args.analysis?.nodeStats ?? {
      total: args.nodes.length,
      text: args.nodes.filter((node) => node.data.kind === "text").length,
      image: args.nodes.filter((node) => node.data.kind === "image").length,
      withResult: args.nodes.filter((node) => hasNodeResult(node)).length,
      withoutResult: args.nodes.filter((node) => !hasNodeResult(node)).length,
      failed: args.nodes.filter((node) => node.data.status === "error").length,
      running: args.nodes.filter((node) => node.data.status === "running").length,
    };
  const workflowName = args.workflowName?.trim() || "当前工作流";
  const parts = [
    `${workflowName} 目前共有 ${stats.total} 个节点，其中 text 节点 ${stats.text} 个，image 节点 ${stats.image} 个。`,
    `已有结果的节点 ${stats.withResult} 个，仍待补全结果的节点 ${stats.withoutResult} 个。`,
  ];

  if (stats.running > 0) {
    parts.push(`当前还有 ${stats.running} 个节点处于运行中。`);
  }

  if (stats.failed > 0) {
    parts.push(`另外有 ${stats.failed} 个节点处于失败状态，需要额外关注。`);
  }

  return {
    title: "画布概览",
    content: parts.join(" "),
  };
}

function buildRelationshipSection(args: {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
}) {
  const nodeMap = new Map(args.nodes.map((node) => [node.id, node]));
  const outgoingEdges = new Map<string, WorkflowCanvasNode[]>();
  const incomingEdges = new Map<string, WorkflowCanvasNode[]>();

  for (const edge of args.edges) {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    if (!sourceNode || !targetNode) continue;

    outgoingEdges.set(edge.source, [...(outgoingEdges.get(edge.source) ?? []), targetNode]);
    incomingEdges.set(edge.target, [...(incomingEdges.get(edge.target) ?? []), sourceNode]);
  }

  const paragraphs: string[] = [];
  const relatedNodeIds = new Set<string>();

  for (const textNode of args.nodes.filter((node) => node.data.kind === "text")) {
    const downstreamImages = (outgoingEdges.get(textNode.id) ?? []).filter(
      (node) => node.data.kind === "image"
    );
    const referencedImages = args.nodes.filter(
      (node) =>
        node.data.kind === "image" &&
        (node.data.references ?? []).some((reference) => reference.sourceNodeId === textNode.id)
    );
    const linkedImages = Array.from(
      new Map(
        [...downstreamImages, ...referencedImages].map((node) => [node.id, node])
      ).values()
    );

    if (linkedImages.length === 0) continue;

    paragraphs.push(
      `${formatNodeLabel(textNode)} 正在为 ${linkedImages.length} 个 image 节点提供 prompt 或上游文案：${formatNodeList(
        linkedImages
      )}。`
    );
    relatedNodeIds.add(textNode.id);
    linkedImages.forEach((node) => relatedNodeIds.add(node.id));
  }

  for (const imageNode of args.nodes.filter((node) => node.data.kind === "image")) {
    const referencedBy = args.nodes.filter((node) =>
      (node.data.references ?? []).some((reference) => reference.sourceNodeId === imageNode.id)
    );
    const downstreamVariants = referencedBy.filter((node) => node.data.kind === "image");
    const reversePromptNodes = referencedBy.filter((node) => node.data.kind === "text");

    if (downstreamVariants.length > 0) {
      paragraphs.push(
        `${formatNodeLabel(imageNode)} 正在被当作参考图使用，已经衍生出 ${downstreamVariants.length} 个变体方向：${formatNodeList(
          downstreamVariants
        )}。`
      );
      relatedNodeIds.add(imageNode.id);
      downstreamVariants.forEach((node) => relatedNodeIds.add(node.id));
    }

    if (reversePromptNodes.length > 0) {
      paragraphs.push(
        `${formatNodeLabel(imageNode)} 还连接了 ${reversePromptNodes.length} 个反推或说明类 text 节点：${formatNodeList(
          reversePromptNodes
        )}。`
      );
      relatedNodeIds.add(imageNode.id);
      reversePromptNodes.forEach((node) => relatedNodeIds.add(node.id));
    }
  }

  const isolatedNodes = args.nodes.filter((node) => {
    const hasEdge = (outgoingEdges.get(node.id)?.length ?? 0) > 0 || (incomingEdges.get(node.id)?.length ?? 0) > 0;
    const hasReferences =
      (node.data.references?.length ?? 0) > 0 ||
      args.nodes.some((candidate) =>
        (candidate.data.references ?? []).some((reference) => reference.sourceNodeId === node.id)
      );
    return !hasEdge && !hasReferences;
  });

  if (isolatedNodes.length > 0) {
    paragraphs.push(
      `目前还有 ${isolatedNodes.length} 个孤立节点尚未接入主流程：${formatNodeList(
        isolatedNodes.slice(0, 4)
      )}${isolatedNodes.length > 4 ? " 等" : ""}。`
    );
    isolatedNodes.forEach((node) => relatedNodeIds.add(node.id));
  }

  if (paragraphs.length === 0) {
    paragraphs.push("当前节点之间的连线和 reference 关系还比较少，画布更像是一些待组织的独立节点。");
  }

  return {
    title: "节点关系",
    content: paragraphs.join("\n"),
    nodeIds: Array.from(relatedNodeIds),
  };
}

function buildSelectedNodeSection(args: {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  selectedNodeIds: string[];
  focusedNodeId: string | null;
}) {
  const nodeMap = new Map(args.nodes.map((node) => [node.id, node]));
  const focusedNode = args.focusedNodeId ? nodeMap.get(args.focusedNodeId) ?? null : null;
  const selectedNodes = args.nodes.filter((node) => args.selectedNodeIds.includes(node.id));
  const selectedOrFocusedNodes =
    selectedNodes.length > 0
      ? selectedNodes
      : focusedNode
        ? [focusedNode]
        : [];
  if (selectedOrFocusedNodes.length === 0) {
    return null;
  }

  const primaryNode =
    selectedOrFocusedNodes.find((node) => node.id === args.focusedNodeId) ?? selectedOrFocusedNodes[0];
  const upstreamEdgeNodes = args.edges
    .filter((edge) => edge.target === primaryNode.id)
    .map((edge) => nodeMap.get(edge.source))
    .filter((node): node is WorkflowCanvasNode => Boolean(node));
  const downstreamEdgeNodes = args.edges
    .filter((edge) => edge.source === primaryNode.id)
    .map((edge) => nodeMap.get(edge.target))
    .filter((node): node is WorkflowCanvasNode => Boolean(node));
  const upstreamReferenceNodes = (primaryNode.data.references ?? [])
    .map((reference) => nodeMap.get(reference.sourceNodeId))
    .filter((node): node is WorkflowCanvasNode => Boolean(node));
  const downstreamReferenceNodes = args.nodes.filter((node) =>
    (node.data.references ?? []).some((reference) => reference.sourceNodeId === primaryNode.id)
  );
  const prompt = getNodePrompt(primaryNode);
  const usableImage = resolveUsableImage(primaryNode);
  const descriptors = buildAgentNodeDescriptors({
    nodes: args.nodes,
    edges: args.edges,
  });
  const descriptor = getAgentNodeDescriptor(descriptors, primaryNode.id);
  const primaryKind = descriptor?.kind ?? normalizeAgentNodeKind(primaryNode.data.kind);
  const lines = [
    `当前选中的是 ${formatNodeLabel(primaryNode)}，状态为 ${primaryNode.data.status}。`,
  ];

  if (primaryKind === "text") {
    lines.push(
      prompt
        ? `这个 text 节点已有可用 prompt，长度约 ${prompt.length} 个字符。`
        : "这个 text 节点目前还是空 prompt，后续生成图片前最好先补齐文案。"
    );
  } else if (primaryKind === "image") {
    lines.push(
      usableImage
        ? `这个 image 节点已经有可用图片结果，可继续做视觉反推或生成变体。`
        : "这个 image 节点还没有真实图片结果，当前更适合先运行它本身。"
    );
  } else {
    lines.push("这个节点类型暂未接入 Agent 动作，只能先做结构解释，不会自动执行或修改画布。");
  }

  if (upstreamReferenceNodes.length > 0) {
    lines.push(`它当前引用的上游节点有：${formatNodeList(upstreamReferenceNodes)}。`);
  } else if (upstreamEdgeNodes.length > 0) {
    lines.push(`它通过连线接收上游输入：${formatNodeList(upstreamEdgeNodes)}。`);
  }

  if (downstreamReferenceNodes.length > 0) {
    lines.push(`下游已有 ${downstreamReferenceNodes.length} 个节点在引用它：${formatNodeList(downstreamReferenceNodes)}。`);
  } else if (downstreamEdgeNodes.length > 0) {
    lines.push(`它还连向下游节点：${formatNodeList(downstreamEdgeNodes)}。`);
  }

  const suggestedNextStep =
    primaryKind === "text"
      ? prompt
        ? "下一步可以直接基于这段 prompt 创建 image 节点，或者先把 prompt 再打磨得更聚焦。"
        : "下一步建议先补全 prompt，再继续生成 image 节点。"
      : primaryKind === "image"
        ? usableImage
          ? "下一步可以基于这张图做 3 个变体，或者先反推出一个可编辑的 prompt 节点。"
          : "下一步建议先运行这个 image 节点，拿到真实图片结果后再继续变体或反推。"
        : "下一步建议先解释当前工作流，或等待该节点类型接入专门的 Agent 能力。";
  lines.push(suggestedNextStep);

  return {
    title: "当前选中节点",
    content: lines.join(" "),
    nodeIds: [
      primaryNode.id,
      ...upstreamReferenceNodes.map((node) => node.id),
      ...downstreamReferenceNodes.map((node) => node.id),
    ],
  };
}

function buildIssuesSection(issues: WorkflowAgentCanvasIssue[]) {
  if (issues.length === 0) {
    return null;
  }

  const grouped = issues.slice(0, 5).map((issue) => `- ${issue.title}：${issue.description}`);
  return {
    title: "待处理问题",
    content: grouped.join("\n"),
    nodeIds: issues.map((issue) => issue.nodeId).filter((nodeId): nodeId is string => Boolean(nodeId)),
  };
}

export function buildWorkflowExplanation(
  args: BuildWorkflowExplanationArgs
): WorkflowExplanation {
  const workflowName = args.workflowName?.trim() || "当前工作流";
  const analysis = args.analysis ?? null;
  const sections: WorkflowExplanation["sections"] = [];

  if (args.nodes.length === 0) {
    return {
      title: workflowName,
      summary: `${workflowName} 还是空画布，现在还没有任何 text 或 image 节点。`,
      sections: [
        {
          title: "画布概览",
          content: "当前画布为空，所以还没有形成节点关系、生成结果或失败节点。",
        },
        {
          title: "下一步建议",
          content: "可以先从个人网站 Hero 创作流程或电商主图创作流程开始，快速搭出第一条工作流。",
        },
      ],
      nextSteps:
        analysis?.suggestedActions.map((action) => action.label).slice(0, 5) ?? [
          "搭一个个人网站 Hero 创作流程",
          "搭一个电商主图创作流程",
          "先创建一个文本节点",
        ],
    };
  }

  sections.push(
    buildOverviewSection({
      workflowName,
      nodes: args.nodes,
      analysis,
    })
  );
  sections.push(
    buildRelationshipSection({
      nodes: args.nodes,
      edges: args.edges,
    })
  );

  const selectedSection = buildSelectedNodeSection({
    nodes: args.nodes,
    edges: args.edges,
    selectedNodeIds: args.selectedNodeIds,
    focusedNodeId: args.focusedNodeId,
  });
  if (selectedSection) {
    sections.push(selectedSection);
  }

  const issuesSection = buildIssuesSection(analysis?.issues ?? []);
  if (issuesSection) {
    sections.push(issuesSection);
  }

  const nextSteps =
    analysis?.suggestedActions.map((action) => action.label).slice(0, 5) ?? [
      "解释当前工作流",
    ];
  sections.push({
    title: "下一步建议",
    content: nextSteps.map((step) => `- ${step}`).join("\n"),
  });

  return {
    title: workflowName,
    summary:
      analysis?.summary ??
      `${workflowName} 当前有 ${args.nodes.length} 个节点，已经形成了一条以 text/image 节点为核心的工作流。`,
    sections,
    nextSteps,
  };
}

export function formatWorkflowExplanation(explanation: WorkflowExplanation) {
  const sectionLines = explanation.sections
    .map((section) => `**${section.title}**\n${section.content}`)
    .join("\n\n");
  const nextStepLines =
    explanation.nextSteps.length > 0
      ? `\n\n**推荐下一步**\n${explanation.nextSteps.map((step) => `- ${step}`).join("\n")}`
      : "";

  return `**${explanation.title}**\n${explanation.summary}\n\n${sectionLines}${nextStepLines}`;
}
