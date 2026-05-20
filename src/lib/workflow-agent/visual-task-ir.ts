import { clampVisualBriefPrompt } from "./visual-brief-schemas";
import type { VisualBriefReferenceRolePlan } from "./visual-brief-types";

export type VisualTaskMode = "new_generation" | "controlled_regenerate" | "correction" | "continuation";

export type VisualTaskReferenceRole =
  | "edit_target"
  | "product_reference"
  | "style_reference"
  | "layout_reference"
  | "material_reference"
  | "scene_reference"
  | "composition_reference"
  | "unknown";

export type VisualTaskReferencePriority =
  | "primary_visual_anchor"
  | "identity_reference"
  | "style_reference"
  | "layout_reference"
  | "supporting_reference";

export type VisualTaskReference = {
  label: string;
  nodeId?: string;
  role: VisualTaskReferenceRole;
  priority?: VisualTaskReferencePriority;
  description?: string;
};

export type VisualTaskExecutionPolicy = {
  createNewImageNode: true;
  overwriteExistingNode: false;
  useMaskEdit: false;
  useInPlaceEdit: false;
  useOriginalReferenceSet?: boolean;
  disallowFailedOutputAsReference?: boolean;
};

export type VisualCorrectionOperation = "fix" | "replace" | "adjust" | "remove" | "restore" | "refine";

export type VisualCorrectionDelta = {
  targetElement?: string;
  operation?: VisualCorrectionOperation;
  deltaInstructions: string[];
  preserveEverythingElse?: boolean;
  preservePriority?: "strict" | "normal";
};

export type VisualTaskTextPolicy = {
  allowPosterText?: boolean;
  preserveExistingPosterTextStyle?: boolean;
  doNotCopyReferenceText?: boolean;
  avoidGarbledText?: boolean;
  avoidArrowsAndAnnotations?: boolean;
  userRequestedNoText?: boolean;
};

export type VisualTaskIR = {
  taskMode: VisualTaskMode;
  targetRefs: VisualTaskReference[];
  correctionDelta?: VisualCorrectionDelta;
  changeInstructions: string[];
  preserveInstructions: string[];
  materialInstructions: string[];
  compositionInstructions: string[];
  styleInstructions: string[];
  lightingInstructions: string[];
  negativeInstructions: string[];
  textPolicy?: VisualTaskTextPolicy;
  executionPolicy: VisualTaskExecutionPolicy;
  internalExecutionNotes: string[];
  userVisibleSummary?: string;
};

const INTERNAL_PROMPT_PATTERNS = [
  /gpt-5\.5 visual intent router/gi,
  /visual intent router/gi,
  /visualbriefplan/gi,
  /based on the previous visualbrief/gi,
  /visualbrief feedback correction/gi,
  /visualbrief/gi,
  /do not edit the previous failed output/gi,
  /failed output/gi,
  /reference image or edit_target/gi,
  /controlled regenerate/gi,
  /in-place edit/gi,
  /mask editing/gi,
  /mask edit/gi,
  /taskref/gi,
  /taskid/gi,
  /parenttaskid/gi,
  /orchestrator/gi,
  /dispatcher/gi,
  /router/gi,
  /planner/gi,
  /schema/gi,
  /zod/gi,
  /run_image_generation/gi,
  /executionmode/gi,
  /execution mode/gi,
  /\bnode\b/gi,
  /\bpatch\b/gi,
  /toolcall/gi,
  /tool call/gi,
  /这是基于上一轮/gi,
  /反馈修正版/gi,
  /请新建生成/gi,
  /不要编辑上一轮生成失败/gi,
  /不要把上一轮成品图作为 reference image/gi,
  /必须继续使用上一轮保存的原始参考图/gi,
  /执行方式约束/gi,
  /执行模式/gi,
  /后台/gi,
  /系统内部/gi,
  /节点/gi,
];

const PRODUCT_IDENTITY_KEYWORDS = [
  "product",
  "appearance",
  "shape",
  "proportion",
  "material",
  "color",
  "structure",
  "identity",
  "logo",
  "pattern",
  "产品",
  "外观",
  "造型",
  "比例",
  "材质",
  "颜色",
  "结构",
];

const STYLE_REFERENCE_KEYWORDS = [
  "style",
  "composition",
  "layout",
  "lighting",
  "atmosphere",
  "scene",
  "background",
  "poster",
  "风格",
  "构图",
  "摆放",
  "光影",
  "氛围",
  "场景",
  "背景",
  "海报",
];

function sanitizeVisualPromptText(value: string) {
  return INTERNAL_PROMPT_PATTERNS.reduce((current, pattern) => current.replace(pattern, ""), value)
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeInstructionFingerprint(value: string) {
  return sanitizeVisualPromptText(value)
    .toLowerCase()
    .replace(/[\s"'`.,;:!?，。；：！？、（）()[\]{}<>《》【】_\-\\/]+/g, "");
}

function uniqueNonEmpty(items: string[]) {
  const seen = new Set<string>();
  const output: string[] = [];

  for (const rawItem of items) {
    const item = sanitizeVisualPromptText(rawItem).trim();
    if (!item) continue;

    const fingerprint = normalizeInstructionFingerprint(item);
    if (!fingerprint || seen.has(fingerprint)) continue;

    seen.add(fingerprint);
    output.push(item);
  }

  return output;
}

function compactInstructionList(values: string[], limit: number) {
  return uniqueNonEmpty(values).slice(0, limit);
}

function normalizeForPolicyMatch(value: string) {
  return value
    .toLowerCase()
    .replace(/[\s"'`.,;:!?，。；：！？、（）()[\]{}<>《》【】\-\\/]+/g, "");
}

function isGlobalNoTextConstraint(value: string) {
  const normalized = normalizeForPolicyMatch(value);
  return [
    "notext",
    "nocaptions",
    "nopostercopy",
    "removealltext",
    "removeallcopy",
    "withouttext",
    "textfree",
    "不要文字",
    "不要任何文字",
    "去掉文字",
    "去掉所有文字",
    "无文字",
    "无文字版",
    "不要文案",
    "不要任何文案",
    "无额外营销文字",
    "无说明文字",
  ].some((needle) => normalized.includes(needle));
}

function filterNegativeInstructionsForTextPolicy(values: string[], textPolicy?: VisualTaskTextPolicy) {
  const instructions = uniqueNonEmpty(values);
  if (textPolicy?.userRequestedNoText) return instructions;
  return instructions.filter((item) => !isGlobalNoTextConstraint(item));
}

function containsAnyInstructionKeyword(value: string, keywords: string[]) {
  const normalized = normalizeForPolicyMatch(value);
  return keywords.some((keyword) => normalized.includes(normalizeForPolicyMatch(keyword)));
}

function getPrimaryVisualAnchor(task: VisualTaskIR) {
  return (
    task.targetRefs.find((ref) => ref.priority === "primary_visual_anchor") ??
    task.targetRefs.find((ref) => ref.role === "edit_target") ??
    null
  );
}

function getIdentityReference(task: VisualTaskIR) {
  return (
    task.targetRefs.find((ref) => ref.priority === "identity_reference") ??
    task.targetRefs.find((ref) => ref.role === "product_reference") ??
    null
  );
}

function getStyleOrLayoutReferences(task: VisualTaskIR) {
  return task.targetRefs.filter(
    (ref) =>
      ref.priority === "style_reference" ||
      ref.priority === "layout_reference" ||
      ref.role === "style_reference" ||
      ref.role === "layout_reference" ||
      ref.role === "scene_reference" ||
      ref.role === "composition_reference" ||
      ref.role === "material_reference"
  );
}

function formatReferenceLabels(refs: VisualTaskReference[]) {
  return refs.map((ref) => sanitizeVisualPromptText(ref.label)).filter(Boolean).join(" and ");
}

function summarizeReferenceScope(task: VisualTaskIR) {
  const primaryAnchor = getPrimaryVisualAnchor(task);
  const identityRef = getIdentityReference(task);
  const styleRefs = getStyleOrLayoutReferences(task).filter((ref) => ref.nodeId !== primaryAnchor?.nodeId);
  const sentences: string[] = [];

  if (primaryAnchor) {
    sentences.push(
      `Use ${primaryAnchor.label} as the primary visual anchor; keep its composition, people or hands, product placement, background, lighting, poster layout, and overall ecommerce look stable.`
    );
    if (identityRef && identityRef.nodeId !== primaryAnchor.nodeId) {
      sentences.push(
        `Use ${identityRef.label} only as a lightweight product identity guard for shape, proportion, material, color, and key structures.`
      );
    }
    if (styleRefs.length > 0) {
      sentences.push(
        `Keep only the relevant style, lighting, atmosphere, material, or layout cues from ${formatReferenceLabels(
          styleRefs.slice(0, 3)
        )}; do not let them override the primary image.`
      );
    }
    return sentences;
  }

  if (identityRef) {
    sentences.push(
      `Use ${identityRef.label} as the only product appearance reference, preserving product shape, proportion, material, color, and key structures.`
    );
  }
  if (styleRefs.length > 0) {
    sentences.push(
      `Use ${formatReferenceLabels(
        styleRefs.slice(0, 3)
      )} for visual style, composition, lighting, atmosphere, scene mood, and ecommerce poster feeling only.`
    );
  }

  return sentences;
}

function summarizeProductIdentity(task: VisualTaskIR, limit: number) {
  const identityRef = getIdentityReference(task);
  const productInstructions = compactInstructionList(
    task.preserveInstructions.filter((instruction) => containsAnyInstructionKeyword(instruction, PRODUCT_IDENTITY_KEYWORDS)),
    limit
  );

  if (productInstructions.length > 0) {
    return `Keep product identity consistent: ${productInstructions.join("; ")}.`;
  }
  if (identityRef) {
    return `Keep the product appearance from ${identityRef.label} consistent, including shape, material, color, proportion, and key visible structures.`;
  }
  return "";
}

function summarizeStyleAndComposition(task: VisualTaskIR, limit: number) {
  return compactInstructionList(
    [
      ...task.compositionInstructions,
      ...task.styleInstructions,
      ...task.lightingInstructions,
      ...task.preserveInstructions.filter((instruction) => containsAnyInstructionKeyword(instruction, STYLE_REFERENCE_KEYWORDS)),
    ],
    limit
  );
}

function formatCompactTextPolicy(policy?: VisualTaskTextPolicy, mode: "new_or_style" | "current_delta" = "new_or_style") {
  if (!policy) return "";

  if (policy.userRequestedNoText) {
    return "No text, no captions, no labels, no watermarks, and no annotation copy because the user explicitly requested a text-free version.";
  }

  const instructions: string[] = [];
  if (mode === "current_delta" && (policy.preserveExistingPosterTextStyle || policy.allowPosterText)) {
    instructions.push("Preserve existing title, subtitle, selling-point text, and text layout; do not add, delete, rewrite, or change existing text unless explicitly requested.");
  } else if (policy.allowPosterText || policy.preserveExistingPosterTextStyle) {
    instructions.push("Clean ecommerce headline, subtitle, or selling-point copy is allowed when it supports the poster design.");
  }
  if (policy.doNotCopyReferenceText) {
    instructions.push("Do not copy reference-image text verbatim.");
  }
  if (policy.avoidGarbledText && (policy.allowPosterText || policy.preserveExistingPosterTextStyle || policy.doNotCopyReferenceText)) {
    instructions.push("Keep any typography readable and avoid garbled letters, fake brand marks, or unreadable text.");
  }
  if (policy.avoidArrowsAndAnnotations) {
    instructions.push("Do not add arrows, measurement lines, annotation marks, or UI-like labels unless explicitly requested.");
  }

  return compactInstructionList(instructions, 3).join(" ");
}

function formatCompactNegatives(values: string[], textPolicy?: VisualTaskTextPolicy) {
  const negatives = compactInstructionList(filterNegativeInstructionsForTextPolicy(values, textPolicy), 7);
  if (negatives.length === 0) return "";
  return `Avoid: ${negatives.join("; ")}.`;
}

function operationToVerb(operation?: VisualCorrectionOperation) {
  if (operation === "replace") return "replace";
  if (operation === "adjust") return "adjust";
  if (operation === "remove") return "remove";
  if (operation === "restore") return "restore";
  if (operation === "refine") return "refine";
  return "correct";
}

function joinPromptParagraphs(parts: string[]) {
  return uniqueNonEmpty(parts).join("\n\n");
}

function compileCorrectionFinalImagePrompt(task: VisualTaskIR) {
  const delta = task.correctionDelta;
  const primaryAnchor = getPrimaryVisualAnchor(task);
  const verb = operationToVerb(delta?.operation);
  const target = delta?.targetElement ? ` ${sanitizeVisualPromptText(delta.targetElement)}` : " the requested issue";
  const deltaInstructions = compactInstructionList([...(delta?.deltaInstructions ?? []), ...task.changeInstructions], 6);
  const stylePreserve = summarizeStyleAndComposition(task, 3);
  const materialInstructions = compactInstructionList(task.materialInstructions, 3);
  const identityGuard = summarizeProductIdentity(task, primaryAnchor ? 1 : 2);
  const textPolicy = formatCompactTextPolicy(task.textPolicy, primaryAnchor ? "current_delta" : "new_or_style");
  const negatives = formatCompactNegatives(task.negativeInstructions, task.textPolicy);
  const preserveSentence = delta?.preserveEverythingElse
    ? "Everything else should remain unchanged, including the current composition, product placement, lighting, background, people or hands, poster layout, and overall ecommerce visual quality."
    : "";

  const opening = primaryAnchor
    ? `Use ${primaryAnchor.label} as the base image and only ${verb}${target}.`
    : `Generate a corrected version and only ${verb}${target}.`;

  return clampVisualBriefPrompt(
    joinPromptParagraphs([
      opening,
      deltaInstructions.length > 0 ? deltaInstructions.join("; ") + "." : "",
      preserveSentence,
      stylePreserve.length > 0 ? `Preserve the existing visual direction: ${stylePreserve.join("; ")}.` : "",
      identityGuard,
      materialInstructions.length > 0 ? `Material and color: ${materialInstructions.join("; ")}.` : "",
      textPolicy,
      negatives,
    ])
  );
}

export function visualBriefRoleToTaskRole(role: VisualBriefReferenceRolePlan["role"]): VisualTaskReferenceRole {
  if (role === "product_reference") return "product_reference";
  if (role === "layout_reference") return "layout_reference";
  if (role === "scene_reference") return "scene_reference";
  if (role === "style_reference") return "style_reference";
  if (role === "position_marker_reference") return "composition_reference";
  if (role === "edit_target") return "edit_target";
  return "unknown";
}

export function visualTaskRoleToReferencePriority(role: VisualTaskReferenceRole): VisualTaskReferencePriority {
  if (role === "edit_target") return "primary_visual_anchor";
  if (role === "product_reference") return "identity_reference";
  if (role === "style_reference" || role === "scene_reference" || role === "material_reference") return "style_reference";
  if (role === "layout_reference" || role === "composition_reference") return "layout_reference";
  return "supporting_reference";
}

export function visualBriefRolesToTaskRefs(referenceRoles: VisualBriefReferenceRolePlan[]): VisualTaskReference[] {
  return referenceRoles
    .slice()
    .sort((left, right) => left.order - right.order)
    .map((role) => {
      const taskRole = visualBriefRoleToTaskRole(role.role);
      return {
        label: role.imageId || `Image ${role.order}`,
        nodeId: role.nodeId,
        role: taskRole,
        priority: visualTaskRoleToReferencePriority(taskRole),
        description: role.roleDescription,
      };
    });
}

export function compileFinalImagePromptFromVisualTaskIR(task: VisualTaskIR) {
  if (task.taskMode === "correction" && task.correctionDelta) {
    return compileCorrectionFinalImagePrompt(task);
  }

  const primaryAnchor = getPrimaryVisualAnchor(task);
  const referenceScope = summarizeReferenceScope(task);
  const changes = compactInstructionList(task.changeInstructions, primaryAnchor ? 3 : 4);
  const styleAndComposition = summarizeStyleAndComposition(task, primaryAnchor ? 2 : 3);
  const materialInstructions = compactInstructionList(task.materialInstructions, 3);
  const preserveInstructions = compactInstructionList(
    task.preserveInstructions.filter((instruction) => !containsAnyInstructionKeyword(instruction, PRODUCT_IDENTITY_KEYWORDS)),
    primaryAnchor ? 2 : 3
  );
  const identityGuard = summarizeProductIdentity(task, primaryAnchor ? 1 : 2);
  const textPolicy = formatCompactTextPolicy(task.textPolicy, primaryAnchor ? "current_delta" : "new_or_style");
  const negatives = formatCompactNegatives(task.negativeInstructions, task.textPolicy);

  const opening = primaryAnchor
    ? `Use ${primaryAnchor.label} as the base image. Apply only the requested visual change and keep the rest of the image stable.`
    : "Generate a new premium ecommerce visual image.";

  return clampVisualBriefPrompt(
    joinPromptParagraphs([
      opening,
      ...referenceScope,
      changes.length > 0 ? changes.join("; ") + "." : "",
      identityGuard,
      preserveInstructions.length > 0 ? `Keep unchanged: ${preserveInstructions.join("; ")}.` : "",
      styleAndComposition.length > 0 ? `Style and composition: ${styleAndComposition.join("; ")}.` : "",
      materialInstructions.length > 0 ? `Material and color: ${materialInstructions.join("; ")}.` : "",
      textPolicy,
      negatives,
    ])
  );
}
