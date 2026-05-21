import { z } from "zod";

export type TextToImagePlan = {
  route: "text_to_image";
  userIntentSummary: string;
  finalImagePrompt: string;
  negativeConstraints: string[];
  userVisibleSummary: string;
  confidence: number;
};

const forbiddenPlanKeys = new Set([
  "steps",
  "patches",
  "toolCalls",
  "tool_calls",
  "baseImage",
  "base_image",
  "references",
  "referenceImages",
  "reference_images",
  "imageUrls",
  "image_urls",
  "selectedImage",
  "selected_image",
  "currentImage",
  "current_image",
  "sourceReferenceNodeIds",
  "generatedNodeIds",
]);

const forbiddenPromptTerms = [
  "VisualTaskGateway",
  "VisualTaskPlanner",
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
  "Use Image 1",
  "Image 1 as base",
  "Image 2",
  "reference image",
  "selected image",
  "current image",
  "base image",
  "preserve current image",
  "keep current layout",
  "keep existing text/layout",
  "based on the current image",
  "基于当前图",
  "参考图",
  "图1",
  "图2",
  "保留当前图",
  "保持当前版式",
];

const refusalPromptTerms = [
  "I cannot generate images",
  "I can't generate images",
  "cannot generate images",
  "我不能生成图片",
  "无法生成图片",
  "请提供图片",
  "please provide an image",
  "provide a reference image",
];

function normalizePromptSignal(value: string) {
  return value.toLowerCase().replace(/\s+/g, "");
}

function normalizeStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean)
    .slice(0, 12);
}

function normalizeConfidence(value: unknown) {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(Math.max(numeric, 0), 1);
}

function hasForbiddenPlanKeys(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some(hasForbiddenPlanKeys);
  return Object.entries(value as Record<string, unknown>).some(
    ([key, nested]) => forbiddenPlanKeys.has(key) || hasForbiddenPlanKeys(nested)
  );
}

function normalizeTextToImagePlanInput(value: unknown): unknown {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};

  return {
    route: raw.route === "text_to_image" ? raw.route : "text_to_image",
    userIntentSummary:
      typeof raw.userIntentSummary === "string"
        ? raw.userIntentSummary
        : typeof raw.user_intent_summary === "string"
          ? raw.user_intent_summary
          : "Text-to-image request.",
    finalImagePrompt:
      typeof raw.finalImagePrompt === "string"
        ? raw.finalImagePrompt
        : typeof raw.final_image_prompt === "string"
          ? raw.final_image_prompt
          : "",
    negativeConstraints:
      normalizeStringArray(raw.negativeConstraints).length > 0
        ? normalizeStringArray(raw.negativeConstraints)
        : normalizeStringArray(raw.negative_constraints),
    userVisibleSummary:
      typeof raw.userVisibleSummary === "string"
        ? raw.userVisibleSummary
        : typeof raw.user_visible_summary === "string"
          ? raw.user_visible_summary
          : "已整理文生图提示词。",
    confidence: normalizeConfidence(raw.confidence),
  };
}

export function validateTextToImagePlan(plan: TextToImagePlan) {
  const issues: string[] = [];
  const normalizedPrompt = normalizePromptSignal(plan.finalImagePrompt);

  for (const term of forbiddenPromptTerms) {
    if (normalizedPrompt.includes(normalizePromptSignal(term))) {
      issues.push(`finalImagePrompt must not include image-reference or internal term: ${term}`);
    }
  }

  for (const term of refusalPromptTerms) {
    if (normalizedPrompt.includes(normalizePromptSignal(term))) {
      issues.push(`finalImagePrompt must not include refusal or image-request wording: ${term}`);
    }
  }

  if (!plan.finalImagePrompt.trim()) {
    issues.push("finalImagePrompt is required.");
  }

  if (plan.confidence < 0 || plan.confidence > 1) {
    issues.push("confidence must be between 0 and 1.");
  }

  return {
    ok: issues.length === 0,
    issues,
  };
}

export const textToImagePlanSchema = z
  .preprocess((value) => {
    if (hasForbiddenPlanKeys(value)) {
      return {
        route: "text_to_image",
        userIntentSummary: "",
        finalImagePrompt: "",
        negativeConstraints: [],
        userVisibleSummary: "",
        confidence: -1,
      };
    }
    return normalizeTextToImagePlanInput(value);
  }, z
    .object({
      route: z.literal("text_to_image"),
      userIntentSummary: z.string().trim().min(1).max(1200),
      finalImagePrompt: z.string().trim().min(1).max(6000),
      negativeConstraints: z.array(z.string().trim().min(1).max(800)).max(12).default([]),
      userVisibleSummary: z.string().trim().min(1).max(800),
      confidence: z.number().min(0).max(1),
    })
    .strict()
    .superRefine((plan, ctx) => {
      const validation = validateTextToImagePlan(plan);
      for (const issue of validation.issues) {
        ctx.addIssue({
          code: "custom",
          path: ["finalImagePrompt"],
          message: issue,
        });
      }
    }));

export function parseTextToImagePlan(value: unknown): TextToImagePlan {
  return textToImagePlanSchema.parse(value);
}
