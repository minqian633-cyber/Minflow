import type {
  AgentCanvasContext,
  AgentCanvasNodeSummary,
  WorkflowAgentTemplate,
  WorkflowAgentTemplateValidationResult,
} from "./agent-types";

function getSelectionIds(context: AgentCanvasContext, selectedNodeIds?: string[]) {
  const ids = new Set<string>();

  if (context.focusedNodeId) {
    ids.add(context.focusedNodeId);
  }

  for (const nodeId of selectedNodeIds ?? context.selectedNodeIds) {
    ids.add(nodeId);
  }

  return [...ids];
}

function getSelectedNodes(context: AgentCanvasContext, selectedNodeIds?: string[]) {
  const idSet = new Set(getSelectionIds(context, selectedNodeIds));
  return context.nodes.filter((node) => idSet.has(node.id));
}

function pickSelectedNode(
  context: AgentCanvasContext,
  selectedNodeIds: string[] | undefined,
  predicate: (node: AgentCanvasNodeSummary) => boolean
) {
  const preferredIds = getSelectionIds(context, selectedNodeIds);
  for (const nodeId of preferredIds) {
    const node = context.nodes.find((item) => item.id === nodeId);
    if (node && predicate(node)) {
      return node;
    }
  }

  return null;
}

function hasPrompt(node: AgentCanvasNodeSummary | null) {
  return Boolean(node?.prompt?.trim());
}

function buildValidationMessage(template: WorkflowAgentTemplate, fallback: string) {
  return template.validationMessage?.trim() || fallback;
}

export function validateTemplateInputs(input: {
  template: WorkflowAgentTemplate;
  canvasContext: AgentCanvasContext;
  selectedNodeIds?: string[];
}): WorkflowAgentTemplateValidationResult {
  const { template, canvasContext, selectedNodeIds } = input;
  const selectedNodes = getSelectedNodes(canvasContext, selectedNodeIds);
  const selectedCount = selectedNodes.length;

  if (template.maxSelectedNodes && selectedCount > template.maxSelectedNodes) {
    return {
      ok: false,
      code: "too_many_nodes_selected",
      reason: `这个流程一次最多处理 ${template.maxSelectedNodes} 个节点，请缩小当前选区后再试。`,
    };
  }

  if (template.minSelectedNodes && selectedCount < template.minSelectedNodes) {
    return {
      ok: false,
      code: "selection_required",
      reason: buildValidationMessage(template, "这个流程需要先选中节点后再试。"),
    };
  }

  let targetNode: AgentCanvasNodeSummary | null = null;

  if (template.requiredSelection === "any_node") {
    targetNode = pickSelectedNode(canvasContext, selectedNodeIds, () => true);
    if (!targetNode) {
      return {
        ok: false,
        code: "selection_required",
        reason: buildValidationMessage(template, "这个流程需要先选中一个节点。"),
      };
    }
  }

  if (template.requiredSelection === "image_node") {
    targetNode = pickSelectedNode(canvasContext, selectedNodeIds, (node) => node.kind === "image");
    if (!targetNode) {
      return {
        ok: false,
        code: "image_node_required",
        reason: buildValidationMessage(template, "这个流程需要先选中一个 image 节点。"),
      };
    }
  }

  if (template.requiredSelection === "text_node") {
    targetNode = pickSelectedNode(canvasContext, selectedNodeIds, (node) => node.kind === "text");
    if (!targetNode) {
      return {
        ok: false,
        code: "text_node_required",
        reason: buildValidationMessage(template, "这个流程需要先选中一个 text 节点。"),
      };
    }
  }

  if (template.requiresPrompt && !hasPrompt(targetNode)) {
    return {
      ok: false,
      code: "prompt_required",
      reason: "这个流程需要目标节点先有可用 prompt，再继续执行。",
    };
  }

  if (template.requiresUsableImage) {
    const imageNode = targetNode && targetNode.kind === "image" ? targetNode : null;
    const usableImage = imageNode?.imageSummary?.usableImage;

    if (!imageNode) {
      return {
        ok: false,
        code: "image_node_required",
        reason: buildValidationMessage(template, "这个流程需要先选中一个 image 节点。"),
      };
    }

    if (!imageNode.imageSummary?.hasUsableImage || !usableImage) {
      return {
        ok: false,
        code: "usable_image_required",
        reason: buildValidationMessage(
          template,
          "这个流程需要先选中一个已经有图片结果的 image 节点。请先上传图片、从资产库插入图片，或运行图片生成后再试。"
        ),
      };
    }

    return {
      ok: true,
      usableImage: {
        nodeId: imageNode.id,
        imageUrl: usableImage.imageUrl,
        artifactId: usableImage.artifactId,
        source: usableImage.source,
      },
    };
  }

  return { ok: true };
}
