import { getComflyConfig, runReasoning } from "@/lib/comfly";
import type { AgentCanvasContext, AgentMessage } from "./agent-types";

export type NormalChatAnswer = {
  route: "normal_chat";
  answer: string;
};

const NORMAL_CHAT_SYSTEM_PROMPT = [
  "You are the Minflow Canvas Agent ordinary chat assistant.",
  "Answer normal user questions in natural Chinese.",
  "This route is ordinary chat only. Do not create, edit, regenerate, or operate the canvas.",
  "Do not output JSON, patches, tool calls, steps, executable actions, finalImagePrompt, or backend route names.",
  "Do not mention internal terms such as VisualTaskGateway, VisualBrief, VisualTaskPlanner, VisualIntent, schema, Zod, run_image_generation, node, patch, toolCall, executable action, or validator.",
  "When asked what you can do, describe capabilities in user-friendly terms: ordinary chat, image analysis, text-to-image generation, reference-image generation, current-image local edits, and follow-up corrections.",
].join("\n");

const INTERNAL_USER_VISIBLE_TERMS = [
  "VisualTaskGateway",
  "VisualBrief",
  "VisualIntent",
  "VisualTaskIR",
  "VisualTaskPlanner",
  "run_image_generation",
  "toolCall",
  "patch",
  "schema",
  "Zod",
  "executionMode",
  "orchestrator",
  "Gateway",
  "Planner",
  "validator",
  "finalImagePrompt",
  "executable action",
  "Executable intents",
  "route",
];

function tryParseJsonAnswer(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fencedMatch?.[1]?.trim() || trimmed;
  if (!candidate.startsWith("{")) return null;

  try {
    const parsed = JSON.parse(candidate) as { answer?: unknown; message?: unknown; content?: unknown };
    const answer = parsed.answer ?? parsed.message ?? parsed.content;
    return typeof answer === "string" ? answer : null;
  } catch {
    return null;
  }
}

function getNormalChatModel(model?: string) {
  return model?.trim() || process.env.COMFLY_NORMAL_CHAT_MODEL?.trim() || getComflyConfig().reasoningModel;
}

function summarizeCanvasContext(context: AgentCanvasContext | undefined) {
  const nodes = context?.nodes ?? [];
  const selectedNodeIds = context?.selectedNodeIds ?? [];
  return {
    nodeCount: nodes.length,
    imageNodeCount: nodes.filter((node) => node.kind === "image").length,
    textNodeCount: nodes.filter((node) => node.kind === "text").length,
    selectedNodeCount: selectedNodeIds.length,
    hasSelectedImage: nodes.some((node) => selectedNodeIds.includes(node.id) && node.kind === "image"),
    hasFocusedNode: Boolean(context?.focusedNodeId),
  };
}

function summarizeConversation(conversation: AgentMessage[] | undefined) {
  return (conversation ?? []).slice(-6).map((message) => ({
    role: message.role,
    content: message.content.replace(/\s+/g, " ").slice(0, 240),
  }));
}

function looksLikeCapabilityQuestion(message: string) {
  const normalized = message.toLowerCase().replace(/\s+/g, "");
  return (
    normalized.includes("能做什么") ||
    normalized.includes("支持什么") ||
    normalized.includes("支持哪些") ||
    normalized.includes("怎么使用") ||
    normalized.includes("如何使用") ||
    normalized.includes("whatcanyoudo") ||
    normalized.includes("whatisthisfeature")
  );
}

function fallbackNormalChatAnswer(userMessage: string) {
  if (looksLikeCapabilityQuestion(userMessage)) {
    return "我可以帮你做几类事情：普通对话、分析选中的图片、生成新图片、根据参考图生成新图、在当前图基础上做局部修改，以及根据上一轮结果继续调整。";
  }
  return "我可以直接回答你的问题；当你明确要求时，也可以帮你生成图片、参考图片出图、基于当前图做局部修改，或继续修正上一轮结果。";
}

function sanitizeNormalChatAnswer(answer: string, userMessage: string) {
  const normalized = (tryParseJsonAnswer(answer) ?? answer).replace(/\s+/g, " ").trim();
  if (!normalized) return fallbackNormalChatAnswer(userMessage);
  if (INTERNAL_USER_VISIBLE_TERMS.some((term) => normalized.includes(term))) {
    return fallbackNormalChatAnswer(userMessage);
  }
  return normalized;
}

export async function planNormalChatAnswer(input: {
  userMessage: string;
  conversation?: AgentMessage[];
  canvasContext?: AgentCanvasContext;
  model?: string;
}): Promise<NormalChatAnswer> {
  try {
    const result = await runReasoning({
      model: getNormalChatModel(input.model),
      messages: [
        {
          role: "system",
          content: NORMAL_CHAT_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: [
            "User message:",
            input.userMessage,
            "",
            "Safe canvas context summary:",
            JSON.stringify(summarizeCanvasContext(input.canvasContext), null, 2),
            "",
            "Recent conversation summary:",
            JSON.stringify(summarizeConversation(input.conversation), null, 2),
            "",
            "Answer in Chinese. Return only the assistant message text.",
          ].join("\n"),
        },
      ],
    });

    return {
      route: "normal_chat",
      answer: sanitizeNormalChatAnswer(result.content, input.userMessage),
    };
  } catch {
    return {
      route: "normal_chat",
      answer: fallbackNormalChatAnswer(input.userMessage),
    };
  }
}
