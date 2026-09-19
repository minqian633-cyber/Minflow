import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import type { AgentCanvasContext, AgentImageGenerationSettings, AgentMessage } from "./agent-types";
import type { VisualTaskContextPack } from "./visual-task-context-pack";
import { parseVisualAgentTurnPlan, type VisualAgentTurnPlan } from "./visual-agent-turn-schemas";
import { runWorkflowAgentReasoning } from "./reasoning-runtime";

const VISUAL_AGENT_TURN_PLANNER_SYSTEM_PROMPT = [
  "You are the Minflow chat-first visual agent turn planner.",
  "Your only job is to understand the user's current turn in natural conversation and return a safe JSON plan.",
  "This planner only returns a structured turn plan. Do not execute tools, do not create canvas nodes, do not call image generation, and do not claim that anything has already been generated.",
  "Return JSON only. Do not include markdown or explanations outside JSON.",
  "Allowed replyType values: answer_only, analyze_image, generate_images, edit_current_image, reference_generation, clarification.",
  "For image generation requests, set replyType to generate_images, set requiresCanvasExecution to true, and fill generation with count, mode, variantStrategy when useful, and prompts.",
  "Requests like 出图, 出2张图, 生成2张类似的图, 帮我出2张类似的图, 根据分析出几张, 按刚才分析生成, make two similar images, or generate images from the analysis are execution requests, not answer-only planning.",
  "If the user says things like 根据分析, 按你刚才的建议, 这类型, 类似这种, 照这个方向, 再来几张, use previous image analysis only when the safe context says it exists.",
  "If the user asks for 2张, 两张, 3个方案, 三版, set generation.count accordingly, capped at 4. The count comes only from the user's natural-language intent, never from image-generation settings.",
  "When count is greater than one, each output is an independent image-generation task/node. Do not combine multiple requested outputs into one collage or contact sheet.",
  "If the user asks what the agent can do, choose answer_only.",
  "If the user asks to analyze the current/provided image, choose analyze_image.",
  "If there are selected/message images and the user asks to analyze, evaluate, describe, judge, or give suggestions about this product, this item, this poster, this design, this screen, or this image, choose analyze_image even when the wording does not include the word image.",
  "Chinese examples that should be analyze_image when an image is available: 分析下这款产品, 分析一下这个产品, 看下这个设计, 这款产品哪里不好, 这个画面怎么样, 这张适合做海报吗.",
  "If the user asks to edit this/current image with bounded changes, choose edit_current_image.",
  "If the user explicitly references image labels or image-to-image composition, choose reference_generation.",
  "Do not output toolCalls, patches, steps, run_image_generation, internal route names, schema names, Zod, API keys, raw image URLs, or data URLs.",
  "Do not add knowledge/retrieval/RAG fields. knowledgeEnabled is currently false.",
].join("\n");

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("VisualAgentTurnPlanner returned an empty response.");
  const withoutFence = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(withoutFence) as unknown;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("VisualAgentTurnPlanner did not return valid JSON.");
    }
    return JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  }
}

function getVisualAgentTurnPlannerModel(model?: string) {
  return model?.trim() || undefined;
}

function clampText(value: string | undefined, limit: number) {
  const normalized = (value ?? "").replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.length > limit ? `${normalized.slice(0, limit - 3).trimEnd()}...` : normalized;
}

function summarizeCanvasContext(context?: AgentCanvasContext) {
  const nodes = context?.nodes ?? [];
  const selectedNodeIds = context?.selectedNodeIds ?? [];
  const selectedNodes = nodes.filter((node) => selectedNodeIds.includes(node.id));
  return {
    nodeCount: nodes.length,
    imageNodeCount: nodes.filter((node) => node.kind === "image").length,
    textNodeCount: nodes.filter((node) => node.kind === "text").length,
    selectedNodeCount: selectedNodes.length,
    selectedImageCount: selectedNodes.filter((node) => node.kind === "image").length,
    hasSelectedImage: selectedNodes.some((node) => node.kind === "image"),
    hasFocusedNode: Boolean(context?.focusedNodeId),
    hasFocusedImage: nodes.some((node) => node.id === context?.focusedNodeId && node.kind === "image"),
    readableImageNodeCount: nodes.filter((node) => node.kind === "image" && node.imageSummary?.hasUsableImage).length,
  };
}

function summarizeVisualTaskContextPack(contextPack?: VisualTaskContextPack) {
  return {
    messageImageCount: contextPack?.messageImages.length ?? 0,
    selectedImageCount: contextPack?.selectedImages.length ?? 0,
    currentImageCandidateCount: contextPack?.currentImageCandidates.length ?? 0,
    recentVisualBriefTaskCount: contextPack?.recentVisualBriefTasks.length ?? 0,
    recentGeneratedImageCount:
      contextPack?.currentImageCandidates.filter((image) => image.source === "recent_generated").length ?? 0,
  };
}

function summarizeImageGenerationSettings(settings?: AgentImageGenerationSettings) {
  if (!settings) return {};
  return {
    model: settings.model,
    aspectRatio: settings.aspectRatio === "auto" ? undefined : settings.aspectRatio,
    quality: settings.quality,
    resolution: settings.resolution,
  };
}

function getRecentImageQuestionContext(conversation?: AgentMessage[]) {
  for (const message of [...(conversation ?? [])].reverse()) {
    const context = message.imageQuestionContext;
    if (context?.type === "image_question" && context.status === "success" && context.hasReadableImage) {
      return {
        imageSource: context.imageSource,
        hasSourceNodeId: Boolean(context.sourceNodeId),
        hasSourceImageId: Boolean(context.sourceImageId),
        answerSummary: clampText(context.answerSummary, 700),
        createdAt: context.createdAt,
      };
    }
  }
  return null;
}

function summarizeConversation(conversation?: AgentMessage[]) {
  return (conversation ?? []).slice(-8).map((message) => ({
    role: message.role,
    content: clampText(message.content, 260),
    hasVisualBriefTaskRefs: Boolean(message.visualBriefTaskRefs?.length),
    hasImageQuestionContext: message.imageQuestionContext?.status === "success",
  }));
}

function summarizePreviousGeneratedImages(conversation?: AgentMessage[]) {
  const taskRefs = (conversation ?? []).flatMap((message) => message.visualBriefTaskRefs ?? []);
  return {
    recentVisualBriefTaskCount: taskRefs.length,
    recentGeneratedImageCount: taskRefs.reduce((count, task) => count + task.generatedNodeIds.length, 0),
    hasRecentGeneratedImages: taskRefs.some((task) => task.generatedNodeIds.length > 0),
  };
}

export async function planVisualAgentTurn(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userMessage: string;
  conversation?: AgentMessage[];
  canvasContext?: AgentCanvasContext;
  visualTaskContextPack?: VisualTaskContextPack;
  visualBriefReferenceImageCount?: number;
  imageGenerationSettings?: AgentImageGenerationSettings;
  knowledgeEnabled?: false;
  model?: string;
}): Promise<VisualAgentTurnPlan> {
  const safePlannerContext = {
    canvas: summarizeCanvasContext(input.canvasContext),
    visualTaskContext: summarizeVisualTaskContextPack(input.visualTaskContextPack),
    visualBriefReferenceImageCount: input.visualBriefReferenceImageCount ?? 0,
    previousImageAnalysis: getRecentImageQuestionContext(input.conversation),
    previousGeneratedImages: summarizePreviousGeneratedImages(input.conversation),
    recentConversation: summarizeConversation(input.conversation),
    imageGenerationSettings: summarizeImageGenerationSettings(input.imageGenerationSettings),
    knowledgeEnabled: false,
  };

  const result = await runWorkflowAgentReasoning({
    reasoningRunner: input.reasoningRunner,
    model: getVisualAgentTurnPlannerModel(input.model),
    messages: [
      {
        role: "system",
        content: VISUAL_AGENT_TURN_PLANNER_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: [
          "User message:",
          input.userMessage,
          "",
          "Safe turn context JSON:",
          JSON.stringify(safePlannerContext, null, 2),
          "",
          "Return only VisualAgentTurnPlan JSON with this shape:",
          "{ replyType, assistantReply, intentSummary, contextUsage, generation?, confidence, needsClarification, clarificationQuestion?, requiresCanvasExecution }",
          "",
          "Remember: only return the turn plan. The Canvas Executor decides whether and how to execute it.",
        ].join("\n"),
      },
    ],
  });

  return parseVisualAgentTurnPlan(extractJsonObject(result.content));
}
