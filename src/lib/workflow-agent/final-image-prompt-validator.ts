import type { VisualTaskContextPack } from "./visual-task-context-pack";
import type { VisualTaskPlan } from "./visual-task-plan-schemas";

export type FinalImagePromptValidationResult = {
  ok: boolean;
  issues: string[];
};

const internalPromptPatterns = [
  /visual intent router/i,
  /visualbriefplan/i,
  /run_image_generation/i,
  /executionmode/i,
  /execution mode/i,
  /controlled regenerate/i,
  /in-place edit/i,
  /\bmask\b/i,
  /\bnode\b/i,
  /\bpatch\b/i,
  /toolcall/i,
  /tool call/i,
  /\bschema\b/i,
  /\bzod\b/i,
  /product_reference/i,
  /style_reference/i,
  /edit_target/i,
];

const noTextPatterns = [
  /\bno text\b/i,
  /\bno captions?\b/i,
  /remove all text/i,
  /delete all text/i,
  /不要文字/,
  /不要出现文字/,
  /无文字版/,
  /删除所有文字/,
  /去掉所有文字/,
];

const currentDeltaPosterCopyPermissionPatterns = [
  /clean ecommerce headline/i,
  /subtitle,\s*or\s*selling-?point copy is allowed/i,
  /selling-?point copy is allowed/i,
  /headline,\s*subtitle/i,
  /文案可生成/,
  /允许新增标题/,
  /允许新增卖点/,
  /允许生成文案/,
  /生成标题/,
  /生成文案/,
  /生成卖点文案/,
];

function hasAny(value: string, patterns: RegExp[]) {
  return patterns.some((pattern) => pattern.test(value));
}

function normalize(value: string) {
  return value.replace(/\s+/g, " ").trim().toLowerCase();
}

function messageRequestsKeepRest(value: string) {
  const normalized = normalize(value);
  return [
    "其他保持不变",
    "别动其他",
    "其它保持不变",
    "其他不用改",
    "只新增",
    "只添加",
    "只改",
    "keep everything else",
    "keep the rest",
    "only add",
    "only change",
  ].some((phrase) => normalized.includes(phrase.toLowerCase()));
}

function promptMentionsCurrentImage(prompt: string) {
  const normalized = normalize(prompt);
  return [
    "current image",
    "base image",
    "this image",
    "这张图",
    "当前图",
    "当前画面",
    "以当前",
    "基于当前",
    "基于这张",
    "image 1",
  ].some((phrase) => normalized.includes(phrase.toLowerCase()));
}

function promptMentionsLocalizedDelta(prompt: string) {
  const normalized = normalize(prompt);
  return [
    "only add",
    "only change",
    "only modify",
    "只新增",
    "只添加",
    "只修改",
    "只改",
    "仅新增",
    "仅修改",
  ].some((phrase) => normalized.includes(phrase.toLowerCase()));
}

function promptMentionsKeepRest(prompt: string) {
  const normalized = normalize(prompt);
  return [
    "keep everything else unchanged",
    "keep the rest unchanged",
    "其他保持不变",
    "其它保持不变",
    "别动其他",
    "其他不用改",
  ].some((phrase) => normalized.includes(phrase.toLowerCase()));
}

function promptMentionsTextPreservation(prompt: string) {
  const normalized = normalize(prompt);
  return [
    "existing text",
    "existing title",
    "preserve existing",
    "headline",
    "subtitle",
    "poster copy",
    "text layout",
    "保留已有文字",
    "保留文字内容",
    "保留原有文字",
    "标题",
    "副标题",
    "文案",
    "文字版式",
    "卖点",
  ].some((phrase) => normalized.includes(phrase.toLowerCase()));
}

function promptForbidsTextRewrite(prompt: string) {
  const normalized = normalize(prompt);
  return [
    "do not add, delete, rewrite, or change existing text",
    "do not add, delete, or rewrite existing text",
    "do not delete or rewrite existing text",
    "do not add or rewrite text",
    "not add, delete, rewrite",
    "不新增、不删除、不改写已有文字",
    "不要新增、删除或改写已有文字",
    "不要删除或改写已有文字",
    "不改写已有文字",
  ].some((phrase) => normalized.includes(phrase.toLowerCase()));
}

export function validateFinalImagePromptForImageGeneration(input: {
  prompt: string;
  plan: VisualTaskPlan;
  contextPack: VisualTaskContextPack;
}): FinalImagePromptValidationResult {
  const prompt = input.prompt.trim();
  const issues: string[] = [];

  if (!prompt) {
    issues.push("finalImagePrompt is empty.");
  }
  if (hasAny(prompt, internalPromptPatterns)) {
    issues.push("finalImagePrompt contains internal orchestration terms.");
  }
  if (!input.plan.textPolicy.userRequestedNoText && hasAny(prompt, noTextPatterns)) {
    issues.push("finalImagePrompt forbids text even though the user did not request a no-text image.");
  }

  if (input.plan.taskType === "current_image_delta") {
    if (!input.plan.textPolicy.userRequestedNoText && hasAny(prompt, currentDeltaPosterCopyPermissionPatterns)) {
      issues.push("current_image_delta prompt must not allow new ecommerce headline or selling-point copy.");
    }
    if (!promptMentionsCurrentImage(prompt)) {
      issues.push("current_image_delta prompt must mention the current/base image.");
    }
    if (!promptMentionsLocalizedDelta(prompt)) {
      issues.push("current_image_delta prompt must express only the requested local change.");
    }
    if (!promptMentionsKeepRest(prompt)) {
      issues.push("current_image_delta prompt must preserve everything else.");
    }
    if (!input.plan.textPolicy.userRequestedNoText && (!promptMentionsTextPreservation(prompt) || !promptForbidsTextRewrite(prompt))) {
      issues.push("current_image_delta prompt must preserve existing text content and layout without adding, deleting, or rewriting text.");
    }
  }

  if (
    input.plan.textPolicy.preserveExistingText &&
    messageRequestsKeepRest(input.contextPack.userMessage) &&
    (!promptMentionsTextPreservation(prompt) || !promptForbidsTextRewrite(prompt))
  ) {
    issues.push("Prompt should preserve existing poster text and layout without adding, deleting, or rewriting text.");
  }

  return {
    ok: issues.length === 0,
    issues,
  };
}
