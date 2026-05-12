// Extension guide: docs/workflow-agent-extension-guide.md
import type { AgentNodeKind } from "./agent-node-adapters";

export type AgentToolDefinition = {
  toolName: string;
  displayName: string;
  description: string;
  supportedNodeKinds: AgentNodeKind[];
  requiresSelection?: boolean;
  requiresUsableImage?: boolean;
  destructive?: boolean;
  retryableByDefault?: boolean;
};

const AGENT_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    toolName: "create_node",
    displayName: "创建节点",
    description: "通过现有 patch 白名单创建 text 或 image 节点。",
    supportedNodeKinds: ["text", "image", "unknown"],
  },
  {
    toolName: "update_node_data",
    displayName: "更新节点",
    description: "通过现有 patch 白名单更新节点标题、prompt、模式或状态。",
    supportedNodeKinds: ["text", "image"],
    requiresSelection: true,
  },
  {
    toolName: "create_edge",
    displayName: "创建连线",
    description: "通过现有 patch 白名单创建 React Flow edge。",
    supportedNodeKinds: ["text", "image"],
  },
  {
    toolName: "add_node_reference",
    displayName: "添加引用",
    description: "通过现有 patch 白名单为节点添加 reference。",
    supportedNodeKinds: ["text", "image"],
  },
  {
    toolName: "run_image_generation",
    displayName: "图片生成",
    description: "调用现有图片生成 ToolCall，并把结果写回 image 节点。",
    supportedNodeKinds: ["image"],
    requiresSelection: true,
    retryableByDefault: true,
  },
  {
    toolName: "run_visual_reverse",
    displayName: "视觉反推",
    description: "调用现有视觉反推 ToolCall，并把 prompt 写回 text 节点。",
    supportedNodeKinds: ["text"],
    requiresSelection: true,
    requiresUsableImage: true,
    retryableByDefault: true,
  },
  {
    toolName: "run_template",
    displayName: "运行模板",
    description: "运行模板并转换成现有 WorkflowAgentPlan / patch / toolCall。",
    supportedNodeKinds: ["text", "image", "unknown"],
  },
];

const AGENT_TOOL_REGISTRY = new Map(AGENT_TOOL_DEFINITIONS.map((definition) => [definition.toolName, definition]));

export function getAgentToolDefinitions() {
  return AGENT_TOOL_DEFINITIONS;
}

export function getAgentToolDefinition(toolName: string | undefined | null) {
  if (!toolName) return undefined;
  return AGENT_TOOL_REGISTRY.get(toolName);
}

export function getAgentToolDisplayName(toolName: string | undefined | null) {
  return getAgentToolDefinition(toolName)?.displayName ?? toolName ?? "未知工具";
}
