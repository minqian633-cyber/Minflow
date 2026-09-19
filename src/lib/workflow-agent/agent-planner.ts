import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import type { AgentCanvasContext, AgentMessage, WorkflowAgentPlannerDraft } from "./agent-types";
import { parseWorkflowAgentPlannerDraft } from "./agent-schemas";
import { runWorkflowAgentReasoning } from "./reasoning-runtime";

type PlanWorkflowAgentWithLlmInput = {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  message: string;
  canvasContext: AgentCanvasContext;
  conversation?: AgentMessage[];
  plannerModel?: string;
};

const PLANNER_SYSTEM_PROMPT = [
  "You are the Workflow Agent planner for a React Flow canvas.",
  "The canvas only supports text nodes, image nodes, edges, references, and two tool calls.",
  "Return JSON only. Do not wrap in markdown. Do not return code.",
  "Never return JavaScript, shell commands, SQL, JSX, HTML, or any executable code.",
  "You are producing a plan draft, not executing anything yourself.",
  "Allowed intent values:",
  [
    "create_text_node",
    "create_image_node",
    "create_image_variants",
    "update_prompt",
    "connect_nodes",
    "run_image_generation",
    "run_visual_reverse",
    "reverse_prompt_then_generate_variants",
    "build_hero_flow",
    "build_ecommerce_main_image_flow",
    "visual_brief_generate",
    "explain_workflow",
    "destructive_request",
    "reject_request",
    "unknown",
  ].join(", "),
  "Available template ids:",
  [
    "personal_website_hero_flow",
    "image_variant_exploration_flow",
    "ecommerce_main_image_flow",
  ].join(", "),
  "Allowed templateParams fields:",
  [
    "siteGoal",
    "tone",
    "visualStyle",
    "variantCount",
    "variationStyle",
    "shouldRunVisualReverse",
    "shouldRunImageGeneration",
    "productType",
    "sellingPoints",
  ].join(", "),
  "Allowed action types:",
  [
    "create_node",
    "update_node_prompt",
    "create_edge",
    "add_node_reference",
    "run_tool",
    "show_notice",
    "refuse",
  ].join(", "),
  "Rules:",
  "- Never ask for arbitrary code execution.",
  "- Never invent unsupported action types.",
  "- Use only the provided canvasContext, selectedNodeIds, focusedNodeId, nodes, and edges.",
  "- Only reference existing canvas node ids that appear in the context, except aliases for newly created nodes.",
  "- Do not invent edge ids or external system ids.",
  "- If there is no selected or focused node, do not pretend to know what '当前图片', '这个节点', or '选中文本节点' means. Refuse safely instead.",
  "- Never delete nodes. For destructive requests such as deleting all nodes, set intent to destructive_request and return a single refuse action.",
  "- Destructive operations such as delete all nodes, clear canvas, overwrite images, batch rewrite many nodes, or export to external unsupported tools must be refused or explicitly gated with requiresConfirmation.",
  "- If the request is unclear or unsupported, set intent to reject_request or unknown and return a single refuse action. Do not use show_notice as the only action in that case.",
  "- Use existing node ids from the provided context when referring to current nodes.",
  "- For a newly created node, use a short alias id such as text_reverse_1 or image_variant_2. The server will map aliases to real canvas ids.",
  "- For reverse prompting from an image, create a text node, connect image -> text, add the image as a reference to the text node, then run the run_visual_reverse tool on the new text node.",
  "- For creating image variants from a selected source, create one image node per variant and attach the selected node as both edge source and reference source when that source is available.",
  "- Do not create more than 5 nodes in one plan.",
  "- If the request clearly matches a template workflow, prefer returning templateId and concise steps. Template-driven plans may omit executable actions because the server will compile the template.",
  "- If you choose a template, you may include templateParams, but only with the allowed templateParams fields.",
  "- variantCount must be an integer between 1 and 5. If unsure, omit it and let the server use defaults.",
  "- For personal_website_hero_flow, use only siteGoal, tone, visualStyle, variantCount.",
  "- For image_variant_exploration_flow, use only variantCount, variationStyle, shouldRunVisualReverse, shouldRunImageGeneration.",
  "- For ecommerce_main_image_flow, use only productType, sellingPoints, visualStyle, variantCount.",
  "- Only choose image_variant_exploration_flow when the selected image node already has a usable image result. Otherwise refuse safely and ask the user to provide or generate an image first.",
  "- For prompt edits, update only one focused or selected node unless the request explicitly names a specific node id.",
  "- For update_node_prompt, target must be focused_or_selected or node. If target is node, include nodeId.",
  "- For run_tool, toolName should be run_image_generation or run_visual_reverse.",
  "- Omit unknown or empty optional fields instead of returning null.",
  "- Write summary, steps, and refusal messages in the same language as the user request.",
  "- Keep steps concise and practical.",
  "Output schema:",
  JSON.stringify(
    {
      intent: "create_image_variants",
      templateId: "image_variant_exploration_flow",
      templateParams: {
        variantCount: 3,
        variationStyle: "cinematic lighting and composition variations",
        shouldRunVisualReverse: true,
        shouldRunImageGeneration: true,
      },
      summary: "Create 3 image variant nodes from the selected source node.",
      previewSummary: "Create 1 reverse-prompt text node and 3 image variant nodes from the selected image.",
      recommendedNextActions: ["Pick one strong variant and keep iterating."],
      steps: [
        {
          kind: "analysis",
          title: "Understand the request",
          detail: "Use the current selected image node as the source for the new variants.",
        },
        {
          kind: "patch",
          title: "Create variant nodes",
          detail: "Create 3 image nodes, connect them to the source node, and add references.",
        },
      ],
      actions: [
        {
          type: "create_node",
          nodeId: "image_variant_1",
          nodeKind: "image",
          title: "Image Variant 1",
          prompt: "Variant prompt",
          sourceNodeId: "focused",
          connectFromSource: true,
          addReferenceFromSource: true,
          offsetX: 360,
          offsetY: -160,
        },
      ],
      requiresConfirmation: false,
    },
    null,
    2
  ),
].join("\n");

function buildPlannerContext(context: AgentCanvasContext) {
  const focusedNode = context.nodes.find((node) => node.id === context.focusedNodeId) ?? null;
  const selectedNodes = context.nodes.filter((node) => context.selectedNodeIds.includes(node.id));

  return {
    selectedNodeIds: context.selectedNodeIds,
    selectedEdgeIds: context.selectedEdgeIds,
    focusedNodeId: context.focusedNodeId,
    focusedNode: focusedNode
      ? {
          id: focusedNode.id,
          kind: focusedNode.kind,
          title: focusedNode.title,
          prompt: focusedNode.prompt.slice(0, 600),
          model: focusedNode.model,
          status: focusedNode.status,
          imageSummary: focusedNode.imageSummary,
          references: focusedNode.references.slice(0, 6),
        }
      : null,
    selectedNodes: selectedNodes.map((node) => ({
      id: node.id,
      kind: node.kind,
      title: node.title,
      prompt: node.prompt.slice(0, 600),
      model: node.model,
      status: node.status,
      imageSummary: node.imageSummary,
      references: node.references.slice(0, 6),
    })),
    viewport: context.viewport,
    nodeCount: context.nodes.length,
    edgeCount: context.edges.length,
    nodes: context.nodes.slice(0, 24).map((node) => ({
      id: node.id,
      kind: node.kind,
      title: node.title,
      status: node.status,
      prompt: node.prompt.slice(0, 300),
      model: node.model,
      position: node.position,
      imageSummary: node.imageSummary,
      referenceCount: node.referenceCount,
    })),
    edges: context.edges.slice(0, 24),
  };
}

function buildConversationTranscript(conversation?: AgentMessage[]) {
  if (!conversation?.length) return "No prior conversation.";

  return conversation
    .slice(-6)
    .map((message) => `${message.role}: ${message.content}`)
    .join("\n");
}

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Planner returned an empty response.");
  }

  const withoutFence = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(withoutFence) as unknown;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("Planner did not return valid JSON.");
    }

    return JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  }
}

export async function planWorkflowAgentWithLlm(input: PlanWorkflowAgentWithLlmInput): Promise<WorkflowAgentPlannerDraft> {
  const plannerContext = buildPlannerContext(input.canvasContext);
  const result = await runWorkflowAgentReasoning({
    reasoningRunner: input.reasoningRunner,
    model: input.plannerModel?.trim() || undefined,
    messages: [
      {
        role: "system",
        content: PLANNER_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: [
          "User request:",
          input.message,
          "",
          "Recent conversation:",
          buildConversationTranscript(input.conversation),
          "",
          "Canvas context JSON:",
          JSON.stringify(plannerContext, null, 2),
        ].join("\n"),
      },
    ],
  });

  return parseWorkflowAgentPlannerDraft(extractJsonObject(result.content));
}
