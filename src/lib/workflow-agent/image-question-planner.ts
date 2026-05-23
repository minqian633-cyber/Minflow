import { getComflyConfig, runReasoning } from "@/lib/comfly";
import type { ReasoningMessageContent } from "@/lib/comfly";
import type { VisualBriefReferenceImage } from "./visual-brief-types";
import type { VisualTaskContextImage, VisualTaskContextPack } from "./visual-task-context-pack";

export type ImageQuestionPlan = {
  answer: string;
  imageCount: number;
  imageSources: VisualTaskContextImage["source"][];
  primaryImage?: {
    imageId: string;
    nodeId?: string;
    source: VisualTaskContextImage["source"];
  };
  runReasoningReceivedImageUrl: boolean;
};

const IMAGE_QUESTION_SYSTEM_PROMPT = [
  "You are the Minflow Canvas image question assistant.",
  "Answer the user's question about the provided canvas images in natural Chinese.",
  "This is visual Q&A only. Do not create, edit, regenerate, or request image generation.",
  "Do not output JSON, patches, tool calls, steps, finalImagePrompt, or backend route names.",
  "Do not mention internal terms such as VisualTaskGateway, VisualBrief, VisualIntent, schema, Zod, run_image_generation, node, patch, toolCall, or validator.",
  "If the user asks for improvement suggestions, give concise and actionable visual feedback.",
].join("\n");

const INTERNAL_USER_VISIBLE_TERMS = [
  "VisualTaskGateway",
  "VisualBrief",
  "VisualIntent",
  "VisualTaskIR",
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
];

function getImageQuestionModel() {
  return process.env.COMFLY_IMAGE_QUESTION_MODEL?.trim() || getComflyConfig().reasoningModel;
}

function isReadableReasoningImageUrl(value: string | undefined) {
  const normalized = value?.trim();
  return Boolean(normalized) && !normalized?.toLowerCase().startsWith("blob:");
}

function imageIdentity(image: Pick<VisualTaskContextImage, "imageId" | "nodeId" | "imageUrl">) {
  return image.nodeId || image.imageId || image.imageUrl || "";
}

function contextImageSummary(image: VisualTaskContextImage) {
  return {
    imageId: image.imageId,
    nodeId: image.nodeId,
    label: image.label,
    title: image.title,
    source: image.source,
    isGenerated: image.isGenerated,
    isUserAttached: image.isUserAttached,
    visualBriefTaskId: image.visualBriefTaskId,
    hasImageUrl: Boolean(image.imageUrl),
  };
}

function referenceToContextImage(image: VisualBriefReferenceImage): VisualTaskContextImage {
  return {
    imageId: image.nodeId ? `node:${image.nodeId}` : `reference:${image.order}`,
    nodeId: image.nodeId,
    label: image.label,
    imageUrl: image.imageUrl,
    source: "message_chip",
    isUserAttached: true,
  };
}

export function collectImageQuestionImages(input: {
  visualTaskContextPack?: VisualTaskContextPack;
  referenceImages?: VisualBriefReferenceImage[];
}) {
  const contextPack = input.visualTaskContextPack;
  const candidates: VisualTaskContextImage[] = [
    ...(contextPack?.messageImages ?? []),
    ...(contextPack?.selectedImages ?? []),
    ...(contextPack?.currentImageCandidates ?? []),
    ...(input.referenceImages ?? []).map(referenceToContextImage),
  ];
  const seen = new Set<string>();
  return candidates
    .filter((image) => isReadableReasoningImageUrl(image.imageUrl))
    .filter((image) => {
      const key = imageIdentity(image);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8);
}

function sanitizeImageQuestionAnswer(answer: string) {
  const normalized = answer.replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  if (INTERNAL_USER_VISIBLE_TERMS.some((term) => normalized.includes(term))) {
    return "我已经看过这张图。主要可以从主体突出度、构图层次、光线一致性、产品展示清晰度和文字可读性几个方向优化；建议优先减少背景干扰，让主体和核心卖点更明确。";
  }
  return normalized;
}

export async function planImageQuestion(input: {
  userMessage: string;
  visualTaskContextPack?: VisualTaskContextPack;
  referenceImages?: VisualBriefReferenceImage[];
  model?: string;
}): Promise<ImageQuestionPlan> {
  const images = collectImageQuestionImages({
    visualTaskContextPack: input.visualTaskContextPack,
    referenceImages: input.referenceImages,
  });
  if (images.length === 0) {
    throw new Error("Image question requires at least one readable image.");
  }

  const content: ReasoningMessageContent = [
    {
      type: "text",
      text: [
        "User question:",
        input.userMessage,
        "",
        "Available image summaries without URLs:",
        JSON.stringify(images.map(contextImageSummary), null, 2),
        "",
        "Answer in Chinese. Keep it concise and useful. Do not perform image generation.",
      ].join("\n"),
    },
    ...images.flatMap((image) => [
      {
        type: "text" as const,
        text: `Image: imageId=${image.imageId}; nodeId=${image.nodeId ?? "none"}; label=${image.label ?? ""}; source=${image.source}`,
      },
      {
        type: "image_url" as const,
        image_url: {
          url: image.imageUrl as string,
        },
      },
    ]),
  ];

  const result = await runReasoning({
    model: input.model || getImageQuestionModel(),
    messages: [
      {
        role: "system",
        content: IMAGE_QUESTION_SYSTEM_PROMPT,
      },
      {
        role: "user",
        content,
      },
    ],
  });

  const answer = sanitizeImageQuestionAnswer(result.content);
  if (!answer) {
    throw new Error("Image question planner returned an empty answer.");
  }

  return {
    answer,
    imageCount: images.length,
    imageSources: Array.from(new Set(images.map((image) => image.source))),
    primaryImage: images[0]
      ? {
          imageId: images[0].imageId,
          nodeId: images[0].nodeId,
          source: images[0].source,
        }
      : undefined,
    runReasoningReceivedImageUrl: images.length > 0,
  };
}
