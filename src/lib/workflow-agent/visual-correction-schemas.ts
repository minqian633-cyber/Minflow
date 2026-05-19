import { z } from "zod";
import type { WorkflowVisualBriefMetadata } from "./visual-brief-types";
import type { VisualCorrectionOperation, VisualTaskTextPolicy } from "./visual-task-ir";

const MAX_CORRECTION_ARRAY_ITEMS = 12;
const DEFAULT_CLARIFICATION_QUESTION = "I need to confirm which visual element you want to correct.";

const CORRECTION_TYPES = [
  "localized_delta",
  "global_style_adjustment",
  "regenerate_with_constraints",
  "clarification_needed",
] as const;

const CORRECTION_OPERATIONS = ["fix", "replace", "adjust", "remove", "restore", "refine"] as const;
const PRESERVE_PRIORITIES = ["strict", "normal"] as const;

type VisualCorrectionType = (typeof CORRECTION_TYPES)[number];
type PreservePriority = (typeof PRESERVE_PRIORITIES)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeForMatch(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s"'`.,;:!?，。；：！？、（）()[\]{}<>《》【】_\-\\/]+/g, "");
}

function hasAnyNormalized(value: string, needles: string[]) {
  const normalized = normalizeForMatch(value);
  return needles.some((needle) => normalized.includes(normalizeForMatch(needle)));
}

export function isExplicitNoTextRequest(value: string) {
  return hasAnyNormalized(value, [
    "不要文字",
    "不要任何文字",
    "去掉文字",
    "去掉所有文字",
    "不要文案",
    "去掉文案",
    "去掉所有文案",
    "无文字",
    "无文字版",
    "无文案",
    "no text",
    "without text",
    "remove all text",
    "remove text",
    "no captions",
    "no poster copy",
    "text free",
  ]);
}

export function isReferenceTextCopyRequest(value: string) {
  return hasAnyNormalized(value, [
    "不要复制参考图文字",
    "不复制参考图文字",
    "不要照抄参考图文字",
    "不要复制图中文字",
    "不要照抄图中文字",
    "不要复制图2文字",
    "do not copy reference text",
    "do not copy text from reference",
    "do not copy the reference copy",
  ]);
}

function hasPosterTextSignal(value: string) {
  return hasAnyNormalized(value, [
    "海报",
    "详情页",
    "主图",
    "标题",
    "副标题",
    "卖点",
    "文案",
    "poster",
    "detail page",
    "headline",
    "subtitle",
    "selling point",
    "copy",
  ]);
}

function hasPreserveEverythingElseSignal(value: string) {
  return hasAnyNormalized(value, [
    "其他保持不变",
    "其他不变",
    "其余保持不变",
    "别的不要变",
    "只改",
    "只修",
    "只调整",
    "不要动其他",
    "keep everything else",
    "everything else unchanged",
    "only fix",
    "only change",
    "only adjust",
  ]);
}

function normalizeStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => nonEmptyString(item))
    .filter((item): item is string => Boolean(item))
    .slice(0, MAX_CORRECTION_ARRAY_ITEMS);
}

function normalizeBoolean(value: unknown, fallback: boolean) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = normalizeForMatch(value);
    if (["true", "yes", "1"].includes(normalized)) return true;
    if (["false", "no", "0"].includes(normalized)) return false;
  }
  return fallback;
}

function normalizeConfidence(value: unknown) {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : 0.65;
  if (!Number.isFinite(parsed)) return 0.65;
  return Math.min(1, Math.max(0, parsed));
}

function enumValue<T extends readonly string[]>(value: unknown, values: T, fallback: T[number]): T[number] {
  return typeof value === "string" && values.includes(value) ? value : fallback;
}

function compactBaseVisualBriefText(baseVisualBrief: WorkflowVisualBriefMetadata) {
  return [
    baseVisualBrief.originalUserMessage,
    ...baseVisualBrief.referenceRoles.flatMap((role) => [
      role.roleDescription,
      ...role.mustPreserve,
      ...role.mustNotCopy,
    ]),
    ...baseVisualBrief.mustPreserve,
    ...baseVisualBrief.mustChange,
    ...baseVisualBrief.negativeConstraints,
    baseVisualBrief.finalImagePrompt,
  ]
    .filter(Boolean)
    .join("\n");
}

export function inferVisualCorrectionTextPolicy(input: {
  userFeedback: string;
  baseVisualBrief: WorkflowVisualBriefMetadata;
}): Required<VisualTaskTextPolicy> {
  const baseText = compactBaseVisualBriefText(input.baseVisualBrief);
  const userRequestedNoText = isExplicitNoTextRequest(input.userFeedback);
  const posterTextSignal = hasPosterTextSignal(`${baseText}\n${input.userFeedback}`);
  const doNotCopyReferenceText =
    isReferenceTextCopyRequest(input.userFeedback) ||
    hasAnyNormalized(baseText, [
      "不要复制参考图文字",
      "不复制参考图文字",
      "do not copy reference text",
      "do not copy text from reference",
    ]);

  return {
    allowPosterText: !userRequestedNoText && posterTextSignal,
    preserveExistingPosterTextStyle: !userRequestedNoText && posterTextSignal,
    doNotCopyReferenceText: !userRequestedNoText && doNotCopyReferenceText,
    avoidGarbledText: true,
    avoidArrowsAndAnnotations: true,
    userRequestedNoText,
  };
}

function normalizeTextPolicy(
  value: unknown,
  fallback: Required<VisualTaskTextPolicy>,
  userFeedback: string
): Required<VisualTaskTextPolicy> {
  const raw = isRecord(value) ? value : {};
  const explicitNoText = isExplicitNoTextRequest(userFeedback);
  const referenceTextOnly = isReferenceTextCopyRequest(userFeedback);
  const userRequestedNoText = explicitNoText || fallback.userRequestedNoText;

  return {
    allowPosterText: userRequestedNoText ? false : normalizeBoolean(raw.allowPosterText, fallback.allowPosterText),
    preserveExistingPosterTextStyle: userRequestedNoText
      ? false
      : normalizeBoolean(raw.preserveExistingPosterTextStyle, fallback.preserveExistingPosterTextStyle),
    doNotCopyReferenceText: userRequestedNoText
      ? false
      : referenceTextOnly || normalizeBoolean(raw.doNotCopyReferenceText, fallback.doNotCopyReferenceText),
    avoidGarbledText: normalizeBoolean(raw.avoidGarbledText, fallback.avoidGarbledText),
    avoidArrowsAndAnnotations: normalizeBoolean(raw.avoidArrowsAndAnnotations, fallback.avoidArrowsAndAnnotations),
    userRequestedNoText,
  };
}

export function createFallbackVisualCorrectionIntent(input: {
  userFeedback: string;
  baseVisualBrief: WorkflowVisualBriefMetadata;
  reason?: string;
}) {
  const textPolicy = inferVisualCorrectionTextPolicy({
    userFeedback: input.userFeedback,
    baseVisualBrief: input.baseVisualBrief,
  });
  const trimmedFeedback = input.userFeedback.trim();
  const preserveEverythingElse = hasPreserveEverythingElseSignal(input.userFeedback);

  return {
    correctionType: "localized_delta" as VisualCorrectionType,
    targetElement: undefined,
    operation: "adjust" as VisualCorrectionOperation,
    deltaInstructions: [trimmedFeedback || "Refine the image according to the latest correction feedback."],
    preserveInstructions: preserveEverythingElse
      ? ["Preserve all visual elements that are not explicitly mentioned in the correction feedback."]
      : [],
    materialInstructions: [],
    compositionInstructions: [],
    styleInstructions: [],
    lightingInstructions: [],
    negativeInstructions: [],
    preserveEverythingElse: true,
    preservePriority: preserveEverythingElse ? ("strict" as PreservePriority) : ("normal" as PreservePriority),
    textPolicy,
    confidence: 0.55,
    clarificationQuestion: undefined,
    reason: input.reason ?? "Used deterministic correction fallback.",
  };
}

export function normalizeVisualCorrectionIntentInput(input: {
  value: unknown;
  userFeedback: string;
  baseVisualBrief: WorkflowVisualBriefMetadata;
}) {
  const fallback = createFallbackVisualCorrectionIntent({
    userFeedback: input.userFeedback,
    baseVisualBrief: input.baseVisualBrief,
  });
  if (!isRecord(input.value)) return fallback;

  const preserveEverythingElseSignal = hasPreserveEverythingElseSignal(input.userFeedback);
  const correctionType = enumValue(input.value.correctionType, CORRECTION_TYPES, fallback.correctionType);
  const textPolicy = normalizeTextPolicy(input.value.textPolicy, fallback.textPolicy, input.userFeedback);
  const clarificationQuestion = nonEmptyString(input.value.clarificationQuestion);

  return {
    correctionType,
    targetElement: nonEmptyString(input.value.targetElement),
    operation: enumValue(input.value.operation, CORRECTION_OPERATIONS, fallback.operation),
    deltaInstructions: normalizeStringArray(input.value.deltaInstructions),
    preserveInstructions: normalizeStringArray(input.value.preserveInstructions),
    materialInstructions: normalizeStringArray(input.value.materialInstructions),
    compositionInstructions: normalizeStringArray(input.value.compositionInstructions),
    styleInstructions: normalizeStringArray(input.value.styleInstructions),
    lightingInstructions: normalizeStringArray(input.value.lightingInstructions),
    negativeInstructions: normalizeStringArray(input.value.negativeInstructions),
    preserveEverythingElse:
      preserveEverythingElseSignal || normalizeBoolean(input.value.preserveEverythingElse, fallback.preserveEverythingElse),
    preservePriority: preserveEverythingElseSignal
      ? "strict"
      : enumValue(input.value.preservePriority, PRESERVE_PRIORITIES, fallback.preservePriority),
    textPolicy,
    confidence: normalizeConfidence(input.value.confidence),
    clarificationQuestion:
      correctionType === "clarification_needed"
        ? clarificationQuestion ?? DEFAULT_CLARIFICATION_QUESTION
        : clarificationQuestion,
    reason: nonEmptyString(input.value.reason) ?? fallback.reason,
  };
}

export const visualCorrectionIntentSchema = z.object({
  correctionType: z.enum(CORRECTION_TYPES),
  targetElement: z.string().trim().min(1).max(160).optional(),
  operation: z.enum(CORRECTION_OPERATIONS).optional(),
  deltaInstructions: z.array(z.string().trim().min(1).max(600)).max(MAX_CORRECTION_ARRAY_ITEMS),
  preserveInstructions: z.array(z.string().trim().min(1).max(600)).max(MAX_CORRECTION_ARRAY_ITEMS),
  materialInstructions: z.array(z.string().trim().min(1).max(600)).max(MAX_CORRECTION_ARRAY_ITEMS),
  compositionInstructions: z.array(z.string().trim().min(1).max(600)).max(MAX_CORRECTION_ARRAY_ITEMS),
  styleInstructions: z.array(z.string().trim().min(1).max(600)).max(MAX_CORRECTION_ARRAY_ITEMS),
  lightingInstructions: z.array(z.string().trim().min(1).max(600)).max(MAX_CORRECTION_ARRAY_ITEMS),
  negativeInstructions: z.array(z.string().trim().min(1).max(600)).max(MAX_CORRECTION_ARRAY_ITEMS),
  preserveEverythingElse: z.boolean(),
  preservePriority: z.enum(PRESERVE_PRIORITIES),
  textPolicy: z.object({
    allowPosterText: z.boolean(),
    preserveExistingPosterTextStyle: z.boolean(),
    doNotCopyReferenceText: z.boolean(),
    avoidGarbledText: z.boolean(),
    avoidArrowsAndAnnotations: z.boolean(),
    userRequestedNoText: z.boolean(),
  }),
  confidence: z.number().finite().min(0).max(1),
  clarificationQuestion: z.string().trim().min(1).max(500).optional(),
  reason: z.string().trim().min(1).max(800).optional(),
});

export type VisualCorrectionIntent = z.infer<typeof visualCorrectionIntentSchema>;

export function parseVisualCorrectionIntent(input: {
  value: unknown;
  userFeedback: string;
  baseVisualBrief: WorkflowVisualBriefMetadata;
}): VisualCorrectionIntent {
  const normalized = normalizeVisualCorrectionIntentInput(input);
  const parsed = visualCorrectionIntentSchema.safeParse(normalized);
  if (parsed.success) return parsed.data;
  return visualCorrectionIntentSchema.parse(
    createFallbackVisualCorrectionIntent({
      userFeedback: input.userFeedback,
      baseVisualBrief: input.baseVisualBrief,
      reason: "Visual correction intent failed schema validation and used fallback.",
    })
  );
}
