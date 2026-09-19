import type { WorkflowAgentReasoningRunner } from "./reasoning-runtime";
import type { AgentImageGenerationSettings } from "./agent-types";
import { parseTextToImagePlan, type TextToImagePlan } from "./visual-text-to-image-schemas";
import { runWorkflowAgentReasoning } from "./reasoning-runtime";

const TEXT_TO_IMAGE_PLANNER_SYSTEM_PROMPT = [
  "You are the Minflow Canvas Text-to-Image Planner.",
  "This route is only for pure text-to-image generation.",
  "There are no reference images, no Image 1, no Image 2, no selected image, no current image, and no base image.",
  "Understand the user's natural language and convert it into a clean image-generation prompt.",
  "Return JSON only with this shape: { route, userIntentSummary, finalImagePrompt, negativeConstraints, userVisibleSummary, confidence }.",
  "route must be exactly text_to_image.",
  "finalImagePrompt is the final prompt for the image generation model.",
  "finalImagePrompt must not mention reference images, current images, selected images, base images, Image 1, Image 2, or preserving an existing layout.",
  "finalImagePrompt must not include backend execution notes, route names, schema names, validator details, tool calls, patches, or steps.",
  "Do not ask the user to provide an image. Do not refuse image generation unless the user request itself is unsafe.",
  "Do not output patches, toolCalls, steps, markdown, or explanatory prose outside JSON.",
].join("\n");

function extractJsonObject(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("TextToImagePlanner returned an empty response.");
  const withoutFence = trimmed.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(withoutFence) as unknown;
  } catch {
    const start = withoutFence.indexOf("{");
    const end = withoutFence.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
      throw new Error("TextToImagePlanner did not return valid JSON.");
    }
    return JSON.parse(withoutFence.slice(start, end + 1)) as unknown;
  }
}

function getTextToImagePlannerModel() {
  return undefined;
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

export async function planTextToImage(input: {
  reasoningRunner?: WorkflowAgentReasoningRunner;
  userMessage: string;
  imageGenerationSettings?: AgentImageGenerationSettings;
  model?: string;
}): Promise<TextToImagePlan> {
  const result = await runWorkflowAgentReasoning({
    reasoningRunner: input.reasoningRunner,
    model: input.model || getTextToImagePlannerModel(),
    messages: [
      {
        role: "system",
        content: TEXT_TO_IMAGE_PLANNER_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content: [
          "User text-to-image request:",
          input.userMessage,
          "",
          "Image generation settings JSON:",
          JSON.stringify(summarizeImageGenerationSettings(input.imageGenerationSettings), null, 2),
          "",
          "Important: no images are available in this route. Do not mention Image 1, Image 2, reference images, selected images, current images, or base images.",
        ].join("\n"),
      },
    ],
  });

  return parseTextToImagePlan(extractJsonObject(result.content));
}
