// Extension guide: docs/workflow-agent-extension-guide.md
import type { WorkflowAgentTemplateRequiredSelection } from "./agent-types";
import type { AgentNodeDescriptor } from "./agent-node-adapters";

export type WorkflowAgentSuggestedActionKind = "template" | "prompt" | "image" | "analysis" | "retry";

export type WorkflowAgentSuggestedAction = {
  id: string;
  label: string;
  description: string;
  prompt: string;
  kind: WorkflowAgentSuggestedActionKind;
  requiredSelection?: WorkflowAgentTemplateRequiredSelection;
};

type BuildSuggestedActionsArgs = {
  nodeCount: number;
  failedNodeCount: number;
  selectedDescriptor?: AgentNodeDescriptor;
  maxActions?: number;
};

function pushSuggestedAction(
  actions: WorkflowAgentSuggestedAction[],
  nextAction: WorkflowAgentSuggestedAction,
  maxActions: number
) {
  if (actions.length >= maxActions) return;
  if (actions.some((action) => action.id === nextAction.id || action.prompt === nextAction.prompt)) return;
  actions.push(nextAction);
}

export function buildWorkflowAgentSuggestedActions(args: BuildSuggestedActionsArgs): WorkflowAgentSuggestedAction[] {
  const maxActions = args.maxActions ?? 5;
  const actions: WorkflowAgentSuggestedAction[] = [];
  const selected = args.selectedDescriptor;

  if (args.nodeCount === 0) {
    pushSuggestedAction(
      actions,
      {
        id: "empty-hero-flow",
        label: "搭一个 Hero 创作流程",
        description: "快速生成个人网站 Hero 的文案和主视觉工作流。",
        prompt: "帮我搭一个个人网站 Hero 创作流程",
        kind: "template",
        requiredSelection: "none",
      },
      maxActions
    );
    pushSuggestedAction(
      actions,
      {
        id: "empty-ecommerce-flow",
        label: "搭一个电商主图流程",
        description: "生成卖点提炼、主图 prompt 和 A/B/C 主图方向。",
        prompt: "帮我搭一个电商主图创作流程",
        kind: "template",
        requiredSelection: "none",
      },
      maxActions
    );
    pushSuggestedAction(
      actions,
      {
        id: "empty-create-text-node",
        label: "先创建一个文本节点",
        description: "从一句创作目标开始搭建新的工作流。",
        prompt: "创建一个文本节点，帮我写创作目标",
        kind: "prompt",
        requiredSelection: "none",
      },
      maxActions
    );
  }

  if (selected?.kind === "text" && selected.hasPrompt) {
    pushSuggestedAction(
      actions,
      {
        id: "selected-text-create-image",
        label: "根据 prompt 创建图片节点",
        description: "沿用当前文本节点的 prompt 创建新的 image 节点。",
        prompt: "根据当前选中的文本节点创建一个图片节点",
        kind: "image",
        requiredSelection: "text_node",
      },
      maxActions
    );
    pushSuggestedAction(
      actions,
      {
        id: "selected-text-optimize-prompt",
        label: "优化当前 prompt",
        description: "让选中文本节点更适合生成高级科技感画面。",
        prompt: "把选中文本节点的 prompt 改得更适合生成高级科技感海报",
        kind: "prompt",
        requiredSelection: "text_node",
      },
      maxActions
    );
  }

  if (selected?.kind === "image" && selected.hasUsableAsset) {
    pushSuggestedAction(
      actions,
      {
        id: "selected-image-variants",
        label: "生成 3 个图片变体",
        description: "基于当前图片继续探索 3 个视觉方向。",
        prompt: "帮我创建 3 个图片变体节点",
        kind: "image",
        requiredSelection: "image_node",
      },
      maxActions
    );
    pushSuggestedAction(
      actions,
      {
        id: "selected-image-reverse",
        label: "反推出提示词节点",
        description: "把当前图片反推成一个可继续编辑的 text prompt 节点。",
        prompt: "帮我基于当前图片生成一个反推提示词节点",
        kind: "analysis",
        requiredSelection: "image_node",
      },
      maxActions
    );
  }

  if (selected?.kind === "image" && !selected.hasUsableAsset) {
    pushSuggestedAction(
      actions,
      {
        id: "selected-image-run-first",
        label: "先运行这个图片节点",
        description: "先拿到真实图片结果，再继续做图生图或视觉反推。",
        prompt: "运行当前选中的图片节点",
        kind: "retry",
        requiredSelection: "image_node",
      },
      maxActions
    );
    pushSuggestedAction(
      actions,
      {
        id: "selected-image-optimize-prompt",
        label: "先优化这个图片节点的 prompt",
        description: "在正式生成前，先把当前 image 节点的 prompt 打磨一下。",
        prompt: "帮我优化当前选中的图片节点 prompt",
        kind: "prompt",
        requiredSelection: "image_node",
      },
      maxActions
    );
  }

  if (selected?.kind === "unknown") {
    pushSuggestedAction(
      actions,
      {
        id: "selected-unknown-explain",
        label: "解释当前节点",
        description: "当前节点类型暂未接入 Agent 动作，只能先做安全解释。",
        prompt: "解释当前选中节点",
        kind: "analysis",
        requiredSelection: "any_node",
      },
      maxActions
    );
  }

  if (args.failedNodeCount > 0) {
    pushSuggestedAction(
      actions,
      {
        id: "failed-node-check",
        label: "检查失败节点",
        description: "让 Agent 解释失败节点的现状，并给出下一步建议。",
        prompt: "帮我检查当前失败节点并给出下一步建议",
        kind: "analysis",
      },
      maxActions
    );
  }

  if (args.nodeCount > 0) {
    pushSuggestedAction(
      actions,
      {
        id: "explain-workflow",
        label: "解释当前工作流",
        description: "快速梳理当前画布正在做什么、缺什么、下一步怎么走。",
        prompt: "解释当前工作流",
        kind: "analysis",
      },
      maxActions
    );
  }

  return actions.slice(0, maxActions);
}
