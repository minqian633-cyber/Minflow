import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import type { AgentCanvasContext, AgentMessage } from "./agent-types";
import {
  createAgentSemanticTurnFallbackPlan,
  parseAgentSemanticTurnPlan,
  type AgentSemanticRawShape,
  type AgentSemanticTurnParseResult,
} from "./agent-semantic-turn-schemas";
import type { VisualTaskContextPack } from "./visual-task-context-pack";
import { runWorkflowAgentReasoning } from "./reasoning-runtime";

export type AgentSemanticTurnPlannerResult = AgentSemanticTurnParseResult;

const SEMANTIC_TURN_SYSTEM_PROMPT = [
  "You are the Minflow semantic agent turn brain.",
  "Understand the user's real goal, not explicit tool words.",
  "The user does not need to say “generate on canvas”, “create image node”, or “use tool”.",
  "If the desired result is an image/artifact/edit/crop/outpaint/canvas result, choose the matching execution intent.",
  "If the user only asks for explanation, advice, writing, prompt text, or normal Q&A, choose no canvas execution.",
  "Selected/current images are ambient context and must not be used unless the user's goal semantically requires them.",
  "For new text-to-image requests such as “我需要一张狮子的图片”, set ignoreAmbientImages=true even if selected images exist.",
  "For “帮我写一个狮子图片提示词”, do not execute canvas.",
  "For “分析下这张图”, use image_analysis only if image context exists; otherwise clarification.",
  "For realtime facts/stocks/news/weather, use realtime_answer / web_assisted_chat, but this is only a plan; web failure must not block normal answer.",
  "Never include toolCalls, patches, run_image_generation, imageUrl, dataUrl, apiKey, raw URLs, Zod, Gateway, VisualBrief, VisualTaskIR, schema names, node ids, or backend implementation terms.",
  "assistantReply must be a short user-friendly natural-language reply and must not mention internal execution terms.",
  "Return JSON only.",
  "Do not wrap JSON in markdown fences. Do not return arrays. Do not return nested objects.",
  "userGoalType must be exactly one of: normal_answer, realtime_answer, prompt_text, image_result, image_analysis, image_edit_result, reference_image_result, crop_result, outpaint_result, clarification.",
  "executionIntent must be exactly one of: none, web_assisted_chat, text_to_image, image_question, current_image_delta, reference_image_generation, crop_image, outpaint_image.",
  "requiresCanvasExecution and needsClarification must be booleans, not strings.",
  "confidence must be a number from 0 to 1, not a percentage string.",
  "contextPolicy is required and every contextPolicy flag must be a boolean. Include contextPolicy.reason as a short safe explanation.",
  "JSON shape: { userGoalType, executionIntent, requiresCanvasExecution, contextPolicy, assistantReply, intentSummary, confidence, needsClarification, clarificationQuestion }.",
].join("\n");

function getSemanticTurnModel(model?: string) {
  return model?.trim() || undefined;
}

function rawShapeOf(value: unknown): AgentSemanticRawShape {
  if (value == null) return "empty";
  if (typeof value === "string") return value.trim() ? "text" : "empty";
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") return "object";
  return "primitive";
}

function extractJsonObject(raw: string): { value: unknown; rawShape: AgentSemanticRawShape; schemaIssueCodes: string[] } {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Semantic turn brain returned an empty response.");
  const schemaIssueCodes: string[] = [];
  const hasFence = /^```(?:json)?\s*/i.test(trimmed) || /\s*```$/i.test(trimmed);
  const withoutFence = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  if (hasFence) schemaIssueCodes.push("stripped_markdown_fence");

  try {
    const value = JSON.parse(withoutFence) as unknown;
    return { value, rawShape: rawShapeOf(value), schemaIssueCodes };
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("Semantic turn brain did not return valid JSON.");
    }
    const value = JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
    return {
      value,
      rawShape: rawShapeOf(value),
      schemaIssueCodes: [...schemaIssueCodes, "extracted_json_object"],
    };
  }
}

function sanitizeSummaryText(value: string | undefined, maxLength: number) {
  return (value ?? "")
    .replace(/data:image\/[^\s"']+/gi, "[image-data]")
    .replace(/https?:\/\/[^\s"']+/gi, "[url]")
    .replace(/blob:[^\s"']+/gi, "[blob-url]")
    .replace(/sk-[a-z0-9_-]{10,}/gi, "[secret]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function summarizeCanvasContext(context: AgentCanvasContext | undefined) {
  const nodes = context?.nodes ?? [];
  const selectedNodeIds = new Set(context?.selectedNodeIds ?? []);
  const selectedNodes = nodes.filter((node) => selectedNodeIds.has(node.id));

  return {
    nodeCount: nodes.length,
    imageNodeCount: nodes.filter((node) => node.kind === "image").length,
    textNodeCount: nodes.filter((node) => node.kind === "text").length,
    selectedNodeCount: selectedNodes.length,
    selectedImageCount: selectedNodes.filter((node) => node.kind === "image").length,
    hasFocusedNode: Boolean(context?.focusedNodeId),
  };
}

function summarizeVisualTaskContextPack(contextPack: VisualTaskContextPack | undefined) {
  return {
    messageImageCount: contextPack?.messageImages.length ?? 0,
    selectedImageCount: contextPack?.selectedImages.length ?? 0,
    currentImageCandidateCount: contextPack?.currentImageCandidates.length ?? 0,
    recentVisualBriefTaskCount: contextPack?.recentVisualBriefTasks.length ?? 0,
  };
}

function hasPreviousImageAnalysis(conversation: AgentMessage[] | undefined) {
  return (conversation ?? []).some(
    (message) => message.imageQuestionContext?.type === "image_question" && message.imageQuestionContext.status === "success"
  );
}

function hasPreviousGeneratedImage(conversation: AgentMessage[] | undefined) {
  return (conversation ?? []).some((message) => {
    if ((message.visualAgentGenerationPlan?.generatedNodeIds.length ?? 0) > 0) return true;
    return (message.visualBriefTaskRefs ?? []).some((taskRef) => taskRef.generatedNodeIds.length > 0 || Boolean(taskRef.primaryGeneratedNodeId));
  });
}

function summarizeConversation(conversation: AgentMessage[] | undefined) {
  return (conversation ?? []).slice(-6).map((message) => ({
    role: message.role,
    content: sanitizeSummaryText(message.content, 240),
    hasSuccessfulImageQuestion: message.imageQuestionContext?.status === "success",
    hasGeneratedImagePlan: (message.visualAgentGenerationPlan?.generatedNodeIds.length ?? 0) > 0,
    visualBriefTaskCount: message.visualBriefTaskRefs?.length ?? 0,
  }));
}

export async function planSemanticTurn(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userMessage: string;
  conversation?: AgentMessage[];
  canvasContext?: AgentCanvasContext;
  visualTaskContextPack?: VisualTaskContextPack;
  model?: string;
}): Promise<AgentSemanticTurnPlannerResult> {
  try {
    const result = await runWorkflowAgentReasoning({
      reasoningRunner: input.reasoningRunner,
      model: getSemanticTurnModel(input.model),
      messages: [
        {
          role: "system",
          content: SEMANTIC_TURN_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: [
            "User message:",
            sanitizeSummaryText(input.userMessage, 12000),
            "",
            "Safe canvas summary:",
            JSON.stringify(summarizeCanvasContext(input.canvasContext), null, 2),
            "",
            "Safe image context summary:",
            JSON.stringify(summarizeVisualTaskContextPack(input.visualTaskContextPack), null, 2),
            "",
            "Conversation memory summary:",
            JSON.stringify(
              {
                hasPreviousImageAnalysis: hasPreviousImageAnalysis(input.conversation),
                hasPreviousGeneratedImage: hasPreviousGeneratedImage(input.conversation),
                recentMessages: summarizeConversation(input.conversation),
              },
              null,
              2
            ),
          ].join("\n"),
        },
      ],
    });

    const extracted = extractJsonObject(result.content);
    return parseAgentSemanticTurnPlan(extracted.value, {
      rawShape: extracted.rawShape,
      schemaIssueCodes: extracted.schemaIssueCodes,
    });
  } catch (error) {
    const failureReason = error instanceof Error ? sanitizeSummaryText(error.message, 160) : "unknown_semantic_turn_failure";
    const schemaIssueCode = failureReason.includes("empty response")
      ? "empty_response"
      : failureReason.includes("valid JSON")
        ? "invalid_json"
        : "planner_exception";
    return {
      plan: createAgentSemanticTurnFallbackPlan(failureReason),
      failureReason,
      schemaIssueCodes: [schemaIssueCode],
      rawShape: schemaIssueCode === "empty_response" ? "empty" : "text",
      recoveredByNormalizer: false,
    };
  }
}
