import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import { runWorkflowAgentReasoning, type ReasoningMessageContent } from "./reasoning-runtime";
import type { VisualTaskContextPack, VisualTaskContextImage } from "./visual-task-context-pack";
import { parseVisualTaskPlan, type VisualTaskPlan } from "./visual-task-plan-schemas";

const VISUAL_TASK_PLANNER_SYSTEM_PROMPT = [
  "You are the Minflow Canvas Visual Task Planner.",
  "Your job is to understand the user's natural-language visual request together with the canvas image context.",
  "You may inspect the provided images and decide which image is the base image, product identity reference, style reference, layout reference, material reference, or ignored.",
  "If the user says this image, current image, based on this, only add, only change, keep everything else unchanged, or similar wording, identify the best current/base image from currentImageCandidates by meaning and visual context.",
  "Do not rely on fixed keywords only. Use semantic understanding of the message, image labels, selected images, recent generated images, and task refs.",
  "The system cannot do real mask edit or in-place edit. Local edits must be planned as controlled regeneration into a new image node.",
  "You may output finalImagePrompt, but only inside the JSON field finalImagePrompt. This prompt is for the image generation model only.",
  "Do not output patches, toolCalls, steps, markdown, or explanatory prose outside JSON.",
  "Do not put internal backend terms in finalImagePrompt. Avoid words like Visual Intent Router, VisualBriefPlan, run_image_generation, executionMode, controlled regenerate, in-place edit, mask, node, patch, toolCall, schema, Zod, product_reference, style_reference, edit_target.",
  "For current_image_delta, finalImagePrompt must say to use the current/base image, only apply the requested change, and keep everything else unchanged.",
  "For current_image_delta with keep-everything-else wording, preserve existing title, subtitle, selling-point text, and text layout. Say not to add, delete, rewrite, or change existing text unless the user explicitly asks to change text.",
  "For current_image_delta, do not use generic first-poster-generation copy permission wording such as clean ecommerce headline, subtitle, or selling-point copy is allowed. That wording is only suitable for new/reference-style poster generation, not local deltas on an existing image.",
  "Do not say no text unless the user explicitly asks for no text.",
  "Return JSON only with this shape: { taskType, baseImage, references, userIntentSummary, changeInstructions, preserveInstructions, textPolicy, finalImagePrompt, userVisibleSummary, confidence, clarificationQuestion }.",
].join("\n");

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("VisualTaskPlanner returned an empty response.");
  const withoutFence = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(withoutFence) as unknown;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("VisualTaskPlanner did not return valid JSON.");
    }
    return JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  }
}

function getVisualTaskPlannerModel() {
  return undefined;
}

function compactImageForPrompt(image: VisualTaskContextImage) {
  return {
    imageId: image.imageId,
    nodeId: image.nodeId,
    label: image.label,
    title: image.title,
    source: image.source,
    isUserAttached: image.isUserAttached,
    isGenerated: image.isGenerated,
    priority: image.priority,
    reason: image.reason,
    visualBriefTaskId: image.visualBriefTaskId,
    hasImageUrl: Boolean(image.imageUrl),
    visualBriefSummary: image.visualBriefSummary,
  };
}

function compactContextPack(contextPack: VisualTaskContextPack) {
  return {
    userMessage: contextPack.userMessage,
    messageImages: contextPack.messageImages.map(compactImageForPrompt),
    selectedImages: contextPack.selectedImages.map(compactImageForPrompt),
    currentImageCandidates: contextPack.currentImageCandidates.map(compactImageForPrompt),
    recentVisualBriefTasks: contextPack.recentVisualBriefTasks.slice(-6),
    capabilities: contextPack.capabilities,
  };
}

function collectImagesForPlanner(contextPack: VisualTaskContextPack) {
  const images: VisualTaskContextImage[] = [
    ...contextPack.currentImageCandidates,
    ...contextPack.messageImages,
    ...contextPack.selectedImages,
  ];
  const seen = new Set<string>();
  return images
    .filter((image) => image.imageUrl)
    .filter((image) => {
      const key = `${image.imageId}:${image.imageUrl}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

export async function planVisualTaskWithGPT(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  contextPack: VisualTaskContextPack;
  model?: string;
}): Promise<VisualTaskPlan> {
  const images = collectImagesForPlanner(input.contextPack);
  const content: ReasoningMessageContent = [
    {
      type: "text",
      text: [
        "User message:",
        input.contextPack.userMessage,
        "",
        "VisualTaskContextPack JSON:",
        JSON.stringify(compactContextPack(input.contextPack), null, 2),
        "",
        "Attached image blocks follow. Match each image by imageId, nodeId, and label.",
      ].join("\n"),
    },
    ...images.flatMap((image) => [
      {
        type: "text" as const,
        text: `Image candidate: imageId=${image.imageId}; nodeId=${image.nodeId ?? "none"}; label=${image.label ?? ""}; source=${image.source}; reason=${image.reason ?? ""}`,
      },
      {
        type: "image_url" as const,
        image_url: {
          url: image.imageUrl as string,
        },
      },
    ]),
  ];

  try {
    const result = await runWorkflowAgentReasoning({
      reasoningRunner: input.reasoningRunner,
      model: input.model || getVisualTaskPlannerModel(),
      messages: [
        {
          role: "system",
          content: VISUAL_TASK_PLANNER_SYSTEM_PROMPT,
        },
        {
          role: "user",
          content,
        },
      ],
    });

    return parseVisualTaskPlan({
      value: extractJsonObject(result.content),
      contextPack: input.contextPack,
      fallbackReason: "VisualTaskPlanner returned an invalid response.",
    });
  } catch {
    return parseVisualTaskPlan({
      value: null,
      contextPack: input.contextPack,
      fallbackReason: "VisualTaskPlanner failed.",
    });
  }
}
