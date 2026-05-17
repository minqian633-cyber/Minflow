import { z } from "zod";
import type { VisualIntentDecision } from "./visual-intent-types";

const MAX_VISUAL_INTENT_ARRAY_ITEMS = 12;
const DEFAULT_VISUAL_INTENT_CLARIFICATION_REASON =
  "Visual Intent Router returned an incomplete clarification request.";
const DEFAULT_VISUAL_INTENT_REASON = "Visual Intent Router returned an incomplete decision.";
const NOOP_CLARIFICATION_QUESTIONS = new Set<string>([
  "\u65e0\u9700\u6f84\u6e05",
  "\u4e0d\u9700\u8981\u6f84\u6e05",
  "\u65e0\u9700\u786e\u8ba4",
  "\u4e0d\u9700\u8981\u786e\u8ba4",
  "\u5df2\u6e05\u695a",
  "\u5df2\u660e\u786e",
  "none",
  "na",
  "notneeded",
  "noclarificationneeded",
  "noneedtoclarify",
  "noneedtoclarification",
  "notneedtoclarify",
]);

const VISUAL_INTENT_DOMAINS = ["visual", "canvas", "chat", "project", "ambiguous", "unsupported"] as const;
const VISUAL_INTENT_KINDS = [
  "visual_new",
  "visual_regenerate",
  "visual_controlled_regenerate",
  "visual_element_replace",
  "visual_element_adjustment",
  "visual_style_reference",
  "visual_layout_reference",
  "canvas_node_operation",
  "normal_chat",
  "ask_clarify",
  "unsupported",
] as const;
const VISUAL_INTENT_EXECUTION_MODES = [
  "visual_brief_generate",
  "visual_brief_regenerate",
  "visual_brief_controlled_regenerate",
  "canvas_operation",
  "normal_planner",
  "normal_chat",
  "ask_clarify",
  "unsupported",
] as const;
const VISUAL_INTENT_TARGET_ROLES = [
  "edit_target",
  "product_reference",
  "style_reference",
  "layout_reference",
  "material_reference",
  "previous_result",
  "selected_target",
  "unknown",
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeClarificationText(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s"'`.,;:!?，。；：！？、（）()\[\]{}<>《》【】_\-\\/]+/g, "");
}

export function isNoopClarificationQuestion(question: string) {
  const normalized = normalizeClarificationText(question);
  if (!normalized) return false;
  return NOOP_CLARIFICATION_QUESTIONS.has(normalized);
}

function normalizeStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => nonEmptyString(item))
    .filter((item): item is string => Boolean(item))
    .slice(0, MAX_VISUAL_INTENT_ARRAY_ITEMS);
}

function normalizeConfidence(value: unknown) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : 0;
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(1, Math.max(0, parsed));
}

function enumValue<T extends readonly string[]>(value: unknown, values: T, fallback: T[number]): T[number] {
  return typeof value === "string" && values.includes(value) ? value : fallback;
}

function normalizeTargetRefs(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!isRecord(item)) return null;
      return {
        label: nonEmptyString(item.label),
        nodeId: nonEmptyString(item.nodeId),
        attachmentId: nonEmptyString(item.attachmentId),
        role: enumValue(item.role, VISUAL_INTENT_TARGET_ROLES, "unknown"),
        reason: nonEmptyString(item.reason),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .slice(0, 8);
}

export function normalizeVisualIntentDecisionInput(value: unknown): unknown {
  if (!isRecord(value)) return value;

  const intent = enumValue(value.intent, VISUAL_INTENT_KINDS, "ask_clarify");
  const executionMode = enumValue(value.executionMode, VISUAL_INTENT_EXECUTION_MODES, "ask_clarify");
  const domain = enumValue(value.domain, VISUAL_INTENT_DOMAINS, "ambiguous");
  const shouldClarify = intent === "ask_clarify" || executionMode === "ask_clarify";
  const rawClarification = isRecord(value.requiresClarification) ? value.requiresClarification : undefined;
  const clarificationQuestion = nonEmptyString(rawClarification?.question);
  const clarificationReason = nonEmptyString(rawClarification?.reason);
  const meaningfulClarificationQuestion =
    clarificationQuestion && !isNoopClarificationQuestion(clarificationQuestion) ? clarificationQuestion : undefined;
  const meaningfulClarificationReason =
    clarificationReason && !isNoopClarificationQuestion(clarificationReason) ? clarificationReason : undefined;
  const normalized: Record<string, unknown> = {
    ...value,
    domain,
    intent,
    executionMode,
    targetRefs: normalizeTargetRefs(value.targetRefs),
    changeInstructions: normalizeStringArray(value.changeInstructions),
    preserveInstructions: normalizeStringArray(value.preserveInstructions),
    materialInstructions: normalizeStringArray(value.materialInstructions),
    negativeInstructions: normalizeStringArray(value.negativeInstructions),
    confidence: normalizeConfidence(value.confidence),
    reason: nonEmptyString(value.reason) ?? DEFAULT_VISUAL_INTENT_REASON,
  };

  if (shouldClarify && meaningfulClarificationQuestion) {
    normalized.requiresClarification = {
      question: meaningfulClarificationQuestion,
      reason: meaningfulClarificationReason ?? DEFAULT_VISUAL_INTENT_CLARIFICATION_REASON,
    };
  } else if (shouldClarify) {
    delete normalized.requiresClarification;
  } else if (meaningfulClarificationQuestion && meaningfulClarificationReason) {
    normalized.requiresClarification = {
      question: meaningfulClarificationQuestion,
      reason: meaningfulClarificationReason,
    };
  } else {
    delete normalized.requiresClarification;
  }

  return normalized;
}

const visualIntentTargetRefSchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  nodeId: z.string().trim().min(1).max(200).optional(),
  attachmentId: z.string().trim().min(1).max(200).optional(),
  role: z.enum([
    "edit_target",
    "product_reference",
    "style_reference",
    "layout_reference",
    "material_reference",
    "previous_result",
    "selected_target",
    "unknown",
  ]),
  reason: z.string().trim().min(1).max(500).optional(),
});

const visualIntentStringArraySchema = z.preprocess(
  (value) => (Array.isArray(value) ? value : []),
  z.array(z.string().trim().min(1).max(500)).max(MAX_VISUAL_INTENT_ARRAY_ITEMS)
);

export const visualIntentDecisionSchema = z.object({
  domain: z.enum(["visual", "canvas", "chat", "project", "ambiguous", "unsupported"]),
  intent: z.enum([
    "visual_new",
    "visual_regenerate",
    "visual_controlled_regenerate",
    "visual_element_replace",
    "visual_element_adjustment",
    "visual_style_reference",
    "visual_layout_reference",
    "canvas_node_operation",
    "normal_chat",
    "ask_clarify",
    "unsupported",
  ]),
  executionMode: z.enum([
    "visual_brief_generate",
    "visual_brief_regenerate",
    "visual_brief_controlled_regenerate",
    "canvas_operation",
    "normal_planner",
    "normal_chat",
    "ask_clarify",
    "unsupported",
  ]),
  targetRefs: z.preprocess(
    (value) => (Array.isArray(value) ? value : []),
    z.array(visualIntentTargetRefSchema).max(8)
  ),
  changeInstructions: visualIntentStringArraySchema.default([]),
  preserveInstructions: visualIntentStringArraySchema.default([]),
  materialInstructions: visualIntentStringArraySchema.default([]),
  negativeInstructions: visualIntentStringArraySchema.default([]),
  requiresClarification: z
    .object({
      question: z.string().trim().min(1).max(500),
      reason: z.string().trim().min(1).max(500),
    })
    .optional(),
  confidence: z.number().finite().min(0).max(1).default(0),
  reason: z.string().trim().min(1).max(800),
});

export function parseVisualIntentDecision(value: unknown): VisualIntentDecision {
  return visualIntentDecisionSchema.parse(normalizeVisualIntentDecisionInput(value));
}
